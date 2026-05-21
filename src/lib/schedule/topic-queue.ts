/**
 * Topic queue — manual, AI-suggested, and retro-driven topic ingestion.
 *
 * Responsibilities:
 *   - accept manual ideas → Topic { source: "manual" }
 *   - derive AI suggestions from the latest analytics patterns
 *     (data_analysis/analytics/patterns-latest.json) → "ai-suggested"
 *   - identify "redo-from-data" candidates: bottom videos whose root
 *     causes suggest a better angle is possible
 *
 * Priority heuristic: S-tier topics + high-confidence patterns rank highest.
 */
import {readFileSync, existsSync} from "node:fs";
import type {ScheduleRepo} from "./schedule-repo";
import type {CreateTopicInput, Topic} from "./types";
import {requestJson, type ScriptProvider} from "../openai";
import {getUpcomingEvents} from "../solar-term-calendar";
import {hasDomain as csHasDomain, resolveDomainProfile as csResolveDomain} from "../../domains";
import {getPerformanceBiasForDomain, type PerformanceBias} from "../analytics/topic-feedback";

const PATTERNS_FILE = "data_analysis/analytics/patterns-latest.json";
const SNAPSHOT_FILE = "data_analysis/analytics/snapshot-latest.json";

// ── Manual ────────────────────────────────────────────────────

export const addManualTopic = (
  repo: ScheduleRepo,
  idea: string,
  extras: Omit<CreateTopicInput, "idea" | "source"> & {domainId?: string} = {}
): Topic => {
  // Channel Studio: every topic record now carries metadata.domainId so
  // the schedule view can scope the hotspot pool per vertical. Caller may
  // pass an explicit id; otherwise we mark as senior-life (backward compat
  // with legacy flows that predated the repositioning).
  const baseMeta = (extras.metadata ?? {}) as Record<string, unknown>;
  const domainId = extras.domainId ?? (baseMeta.domainId as string | undefined) ?? "senior-life";
  return repo.createTopic({
    idea,
    source: "manual",
    tier: extras.tier ?? null,
    priority: extras.priority ?? 5,
    metadata: {...baseMeta, domainId}
  });
};

// ── AI-suggested ──────────────────────────────────────────────

interface Pattern {
  id: string;
  dimension: string;
  finding: string;
  multiplier: number;
  recommendedAction: string;
}

// Keyword pools used to compose topic templates.
// MUSCULOSKELETAL 适合 "<部位><症状>？<数字>…" 模板（膝盖/腰椎/肩颈/手脚）
// ORGAN 适合 "伤/养/护<器官>" 模板（肾/胃/肝/心血管/血糖/血压）
// 最近账号高完播视频基本是 ORGAN 类（伤肾又伤胃、心血管警报）—— 扩大检测池
// 才能让 winnerParts 真的捕捉到信号；否则永远落回 "常规探索"。
const BODY_PARTS = [
  // musculoskeletal
  "膝盖", "腰椎", "肩颈", "手脚", "颈椎", "腰", "肩",
  // organs (winner-heavy in this account)
  "心血管", "心脏", "肾", "胃", "肝", "肠胃", "胰腺",
  // senses / systems
  "视力", "听力", "牙齿",
  // conditions (read as "part" for the template)
  "血压", "血糖", "血脂", "睡眠", "胃口"
] as const;

const NUMBERS = ["3个", "5件", "2招", "1个", "4条"];

// Symptom pool is musculoskeletal-flavored; organ templates use a different
// sentence shape (see composeIdeaFor below) so we don't end up with nonsense
// like "中老年人肾发麻".
const SYMPTOMS = ["酸胀", "发麻", "乏力", "硬朗不起来", "夜里醒", "总犯困", "晨起僵"];

const ORGAN_SET: ReadonlySet<string> = new Set([
  "心血管", "心脏", "肾", "胃", "肝", "肠胃", "胰腺", "血压", "血糖", "血脂"
]);

/** 按部位类型挑合适的模板，避免 "中老年人肾酸胀" 这种不通顺的产物 */
const composeIdeaFor = (part: string, num: string, sym: string): string => {
  if (ORGAN_SET.has(part)) {
    // Organ / condition → 养护式
    return `中老年人${part}不好？${num}日常习惯帮你稳稳养回来`;
  }
  // Musculoskeletal → 症状式
  return `中老年人${part}${sym}？${num}日常小方法帮你少遭罪`;
};

/** Extract the first body-part keyword found in a title (或 null). */
const detectBodyPart = (title: string): string | null => {
  for (const b of BODY_PARTS) {
    if (title.includes(b)) return b;
  }
  return null;
};

interface PerfBias {
  winnerParts: string[];   // 最近高完播选题中出现的身体部位 —— 复用信号强
  loserParts: string[];    // 最近低完播选题中出现的部位 —— 避开或改角度
  hookCriticalCount: number; // Bottom 视频里 hook=critical 的数量 —— 决定要不要补 redo 选题
  sampleSize: number;
}

/**
 * 解析最近 N 条样本，提炼 top-3 / bottom-3 的部位分布，
 * 让 suggestion 生成能参考真实表现。
 */
const extractPerformanceBias = (): PerfBias | null => {
  if (!existsSync(SNAPSHOT_FILE)) return null;
  try {
    const snap = JSON.parse(readFileSync(SNAPSHOT_FILE, "utf8")) as Snapshot;
    const diagnoses = (snap.diagnoses ?? []).slice();
    if (diagnoses.length === 0) return null;

    const sortedByCompletion = diagnoses
      .slice()
      .sort((a, b) => (b.completionRate ?? 0) - (a.completionRate ?? 0));
    const topK = Math.min(3, Math.ceil(diagnoses.length / 3));
    const top = sortedByCompletion.slice(0, topK);
    const bottom = sortedByCompletion.slice(-topK);

    const winnerParts = top
      .map((d) => detectBodyPart(d.title ?? ""))
      .filter((x): x is string => Boolean(x));
    const loserParts = bottom
      .map((d) => detectBodyPart(d.title ?? ""))
      .filter((x): x is string => Boolean(x));
    const hookCriticalCount = bottom.filter((d) =>
      (d.rootCauses ?? []).some((c) => c.severity === "critical" && c.layer === "hook")
    ).length;

    return {
      winnerParts,
      loserParts,
      hookCriticalCount,
      sampleSize: diagnoses.length
    };
  } catch {
    return null;
  }
};

/**
 * Generate AI-suggested topics. Rule-based, zero LLM cost, but
 * **performance-aware**：
 *   1. 如果 snapshot-latest.json 存在，根据 top-3 / bottom-3 的部位分布
 *      重新排序 BODY_PARTS：赢家部位优先、输家部位降权
 *   2. 如果 Bottom 里有 hook=critical，追加 1-2 条 "重做选题"（从真实数据里借主题）
 *   3. 剩余 slot 用 pattern-biased 模板补齐，保持对未验证部位的探索
 * 整体保持 rule-based，但输出会跟着账号表现自动偏移。
 */
export const suggestAiTopics = (repo: ScheduleRepo, limit = 5, domainId?: string): Topic[] => {
  // Channel Studio: non-senior-life domains seed from their topic-template
  // catalog directly instead of the senior-life body-part × number scheme.
  if (domainId && domainId !== "senior-life") {
    const domainTopics = suggestDomainTopicsRuleBased(repo, limit, domainId);
    if (domainTopics.length > 0) return domainTopics;
    // Fall through to legacy logic only if domain registry couldn't be
    // resolved (defensive — shouldn't happen once bootstrap has run).
  }

  const patterns: Pattern[] = existsSync(PATTERNS_FILE)
    ? (JSON.parse(readFileSync(PATTERNS_FILE, "utf8")) as Pattern[])
    : [];
  const topFactors = patterns.slice(0, 3).map((p) => p.dimension);
  const perf = extractPerformanceBias();

  // 按表现重排序身体部位：赢家优先，输家降权但不完全剔除（避免把池子锁死）
  const winnerSet = new Set(perf?.winnerParts ?? []);
  const loserSet = new Set(perf?.loserParts ?? []);
  const rankedParts = [...BODY_PARTS].sort((a, b) => {
    const aScore = (winnerSet.has(a) ? 2 : 0) - (loserSet.has(a) ? 1 : 0);
    const bScore = (winnerSet.has(b) ? 2 : 0) - (loserSet.has(b) ? 1 : 0);
    return bScore - aScore;
  });

  const created: Topic[] = [];

  // 1. Redo-from-data 优先 —— 从真实 bottom 视频借主题但改 hook 角度。
  //    proposeRedoFromData 已经写库并返回，最多吃掉 ceil(limit * 0.3) 个 slot
  //    (少数派，保证 exploration 仍占主体)，剩下的 slot 由下面 winner-biased
  //    模板补齐。
  if (perf && perf.hookCriticalCount > 0) {
    const redoBudget = Math.max(1, Math.min(2, Math.ceil(limit * 0.3)));
    const redoCreated = proposeRedoFromData(repo, redoBudget);
    created.push(...redoCreated);
  }

  const ideas: Array<{idea: string; priority: number; tier: "S" | "A" | "B"; reason: string}> = [];
  const remaining = Math.max(0, limit - created.length);

  // 2. Winner-biased 模板：用表现好的部位组新角度
  let seq = 0;
  for (const body of rankedParts) {
    if (ideas.length >= remaining) break;
    const sym = SYMPTOMS[seq % SYMPTOMS.length];
    const num = NUMBERS[seq % NUMBERS.length];
    const idea = composeIdeaFor(body, num, sym);

    // 赢家部位 → S 级 + 高 priority（复用成功信号）
    // 输家部位 → B 级 + 低 priority（但仍保留，换角度再试一次）
    // 其他     → 按 hook pattern 是否命中给 A/B
    let tier: "S" | "A" | "B";
    let priority: number;
    let reason: string;
    if (winnerSet.has(body)) {
      tier = "S"; priority = 9;
      reason = `最近 ${perf!.sampleSize} 条中 "${body}" 相关视频完播率领先`;
    } else if (loserSet.has(body)) {
      tier = "B"; priority = 3;
      reason = `"${body}" 近期表现偏弱，换症状+数字组合再试`;
    } else if (topFactors.includes("hook")) {
      tier = "A"; priority = 6;
      reason = "hook 模式命中，未验证部位探索";
    } else {
      tier = "B"; priority = 4;
      reason = "常规探索";
    }

    ideas.push({idea, priority, tier, reason});
    seq++;
  }

  for (const {idea, priority, tier, reason} of ideas) {
    try {
      const topic = repo.createTopic({
        idea,
        source: "ai-suggested",
        tier,
        priority,
        metadata: {
          basedOnPatterns: topFactors,
          performanceBias: perf
            ? {
                winnerParts: perf.winnerParts,
                loserParts: perf.loserParts,
                sampleSize: perf.sampleSize
              }
            : null,
          reason,
          // Rule-path reaches here only for senior-life (non-senior-life
          // was early-returned above). Stamp so the schedule-view filter
          // can scope by vertical.
          domainId: "senior-life"
        },
      });
      created.push(topic);
    } catch {
      /* skip duplicates quietly */
    }
  }
  return created;
};

// ── Redo-from-data ────────────────────────────────────────────

interface SnapshotDiagnosis {
  feedId: string;
  title: string;
  views: number;
  completionRate: number;
  rootCauses: Array<{severity: string; layer: string; action: string}>;
}

interface Snapshot {
  diagnoses?: SnapshotDiagnosis[];
}

// ── LLM-backed suggester ─────────────────────────────────────

interface LlmTopicProposal {
  idea: string;
  tier: "S" | "A" | "B";
  hook_angle: string;
  why_now: string;
  estimated_priority: number;
}

interface LlmTopicBatch {
  topics: LlmTopicProposal[];
}

const LLM_TOPIC_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["topics"],
  properties: {
    topics: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["idea", "tier", "hook_angle", "why_now", "estimated_priority"],
        properties: {
          idea: {type: "string", description: "完整选题标题（30字以内），≤12字不行,必须是爆款风格：数字+身体部位+反认知/承诺"},
          tier: {type: "string", enum: ["S", "A", "B"]},
          hook_angle: {type: "string", description: "Scene 1 开头预期如何抓人（1-2句）"},
          why_now: {type: "string", description: "为什么此刻发合适（节气/节日/winner模式匹配）"},
          estimated_priority: {type: "integer", minimum: 1, maximum: 10}
        }
      }
    }
  }
} as const;

/**
 * LLM-backed topic suggestion. Replaces the hand-rolled template string
 * interpolation with a rich-context prompt：今天的节气 + 账号最近表现 +
 * winner/loser 部位 + 你账号的 hook 爆款模板 → 产出 N 条爆款候选。
 *
 * Falls back to the rule-based `suggestAiTopics` if LLM fails (network,
 * quota, schema mismatch). This keeps the "✨ AI 建议" button always
 * functional even in bad conditions.
 */
export const suggestAiTopicsViaLLM = async (
  repo: ScheduleRepo,
  limit = 10,
  provider: ScriptProvider = "ark",
  domainId?: string
): Promise<Topic[]> => {
  // Channel Studio: domain-aware prompt. When a non-senior-life domain is
  // active, swap the "银龄养生" vocabulary for that domain's own language so
  // the LLM produces on-topic candidates (e.g. family-cooking pool must not
  // return 养生 ideas).
  let activeDomain: import("../../domains/types").DomainProfile | undefined;
  if (domainId && domainId !== "senior-life") {
    try {
      await import("../../domains/bootstrap");
      const {resolveDomainProfile, hasDomain} = await import("../../domains");
      if (hasDomain(domainId)) {
        activeDomain = resolveDomainProfile(domainId);
      }
    } catch {
      /* domain load failure falls through to legacy senior-life prompt */
    }
  }

  const perf = extractPerformanceBias();
  const patterns: Pattern[] = existsSync(PATTERNS_FILE)
    ? (JSON.parse(readFileSync(PATTERNS_FILE, "utf8")) as Pattern[])
    : [];

  // Seasonal context — pick the 3 nearest calendar events so the prompt
  // knows which solar term / health day is imminent.
  const upcoming = getUpcomingEvents(5).slice(0, 3);

  // Build top-3 / bottom-3 summaries for LLM reference
  let topVideosClause = "";
  let bottomVideosClause = "";
  if (existsSync(SNAPSHOT_FILE)) {
    try {
      const snap = JSON.parse(readFileSync(SNAPSHOT_FILE, "utf8")) as Snapshot;
      const diag = (snap.diagnoses ?? []).slice().sort((a, b) => (b.completionRate ?? 0) - (a.completionRate ?? 0));
      const top = diag.slice(0, 3);
      const bottom = diag.slice(-3);
      topVideosClause = top.length
        ? `【表现最好的 3 条】\n${top.map((d, i) => `${i + 1}. "${d.title}"（完播率 ${d.completionRate.toFixed(1)}%）`).join("\n")}`
        : "";
      bottomVideosClause = bottom.length
        ? `【表现最差的 3 条】\n${bottom.map((d, i) => `${i + 1}. "${d.title}"（完播率 ${d.completionRate.toFixed(1)}%，失败层：${(d.rootCauses?.[0]?.layer) ?? "未知"}）`).join("\n")}`
        : "";
    } catch {
      /* ignore */
    }
  }

  const biasClause = perf
    ? `【近期账号表现偏置】
- 高完播身体部位（复用这些词）: ${perf.winnerParts.length ? perf.winnerParts.join("、") : "(暂无明显赢家)"}
- 低完播身体部位（换角度再试）: ${perf.loserParts.length ? perf.loserParts.join("、") : "(暂无明显输家)"}
- 样本量: ${perf.sampleSize} 条近期视频`
    : "【近期账号表现偏置】暂无快照，按经验推荐。";

  const seasonalClause = upcoming.length
    ? `【当前节气窗口】今天是 ${new Date().toISOString().slice(0, 10)}，接下来 30 天内的关键节点：
${upcoming.map((e) => `- ${e.name}（${e.dateLabel}，距今 ${e.daysUntil} 天，关键词：${e.healthKeywords.join("/")}）`).join("\n")}`
    : "";

  const patternClause = patterns.length
    ? `【近期 pattern 信号】Top-3 维度：${patterns.slice(0, 3).map((p) => `${p.dimension}（${p.finding}）`).join(" / ")}`
    : "";

  // Build prompt. Branch by active domain: senior-life keeps the original
  // elderly-health tuned prompt (backward compat). Other domains build a
  // prompt from their DomainProfile fields.
  let userPrompt: string;
  if (!activeDomain) {
    userPrompt = [
      "你是一位面向中老年人微信视频号的内容策划专家。用户正在运营一个银龄账号，需要你产出下一批爆款候选选题。",
      "",
      seasonalClause,
      biasClause,
      topVideosClause,
      bottomVideosClause,
      patternClause,
      "",
      `请产出 ${limit} 条选题，要求：`,
      "1. 必须参考以上【表现最好/最差】的具体视频，复用赢家模板（数字+身体部位+反认知/警告），避开输家的失败 hook 方式。",
      "2. 充分利用【当前节气窗口】—— 谷雨/立夏这类近在眼前的节气对应的选题权重要高。",
      "3. 每条选题都要是爆款风格：完整句子，20-30 字，必须包含具体数字 + 身体部位/器官 + 反认知或警告/惊讶元素。",
      "4. tier S 给强信号重合（节气+赢家部位+强 hook）；tier A 给节气或赢家部位命中其一；tier B 给探索性试水。",
      "5. 覆盖多个品类：饮食陷阱、器官养护、节气养生、行业内幕、日常误区 —— 避免全是同一种角度。",
      "6. 禁止医学虚假承诺（如\"三天根治\"）。"
    ]
      .filter(Boolean)
      .join("\n");
  } else {
    const d = activeDomain;
    const cohortLabel = d.audienceSignal.primaryCohorts.map((c) => c.label).join(" / ");
    const topicLabels = d.topicTemplates.map((t) => t.label).join("、");
    const hookExamples = d.hookSkeletons
      .slice(0, 3)
      .map((s, i) => `  ${i + 1}. [${s.label}] ${s.example}`)
      .join("\n");
    const avoidList = [
      ...d.hookDictionary.avoidTemplates,
      ...d.audienceSignal.avoidVocabulary
    ]
      .slice(0, 8)
      .join("、");
    const complianceBans = d.complianceProfile.rules
      .filter((r) => r.severity === "block")
      .slice(0, 8)
      .map((r) => `"${r.pattern}"（${r.reason}）`)
      .join("、");
    const hashtags = d.hashtagExamples.join(" ");

    userPrompt = [
      `你是 Channel Studio 内容策划专家。当前内容垂类：**${d.label}**（${d.englishLabel}）。`,
      `目标受众：${cohortLabel}。`,
      `频道定位：${d.description}`,
      "",
      `**严格锁定在 ${d.label} 垂类**，禁止产出任何不属于本垂类的话题（例如不要把"养生/健康科普"塞进家常菜频道）。`,
      "",
      seasonalClause,
      topVideosClause,
      bottomVideosClause,
      patternClause,
      "",
      `【本垂类可覆盖的选题类型】${topicLabels}`,
      "",
      `【本垂类的爆款 hook 示例】`,
      hookExamples,
      "",
      `请产出 ${limit} 条选题，要求：`,
      `1. 每条选题完整句子，20-30 字，hook 风格匹配【本垂类的爆款 hook 示例】 —— 不要套用其他垂类的句式。`,
      `2. 充分利用【当前节气窗口】—— 该垂类下节气相关选题权重要高。`,
      `3. 覆盖多种选题类型（从【本垂类可覆盖的选题类型】里轮换）—— 避免 ${limit} 条全是同一个角度。`,
      `4. tier S 给强信号重合（节气 + 当前垂类核心角度 + 强 hook）；tier A 命中其一；tier B 探索性试水。`,
      avoidList ? `5. 避开失败模板：${avoidList}。` : "",
      complianceBans ? `6. 禁止使用的违禁词：${complianceBans}。` : "",
      hashtags ? `7. 该频道常用 tag 参考：${hashtags}。` : ""
    ]
      .filter(Boolean)
      .join("\n");
  }

  const batch = await requestJson<LlmTopicBatch>({
    provider,
    schemaName: "topic_suggestions_v1",
    schema: LLM_TOPIC_SCHEMA as unknown as Record<string, unknown>,
    userPrompt,
    temperature: 0.85
  });

  const proposals = Array.isArray(batch.topics) ? batch.topics.slice(0, limit) : [];
  const created: Topic[] = [];
  for (const p of proposals) {
    try {
      const topic = repo.createTopic({
        idea: p.idea,
        source: "ai-suggested",
        tier: p.tier,
        priority: Math.max(1, Math.min(10, p.estimated_priority)),
        metadata: {
          hookAngle: p.hook_angle,
          whyNow: p.why_now,
          generator: "llm",
          performanceBias: perf
            ? {winnerParts: perf.winnerParts, loserParts: perf.loserParts, sampleSize: perf.sampleSize}
            : null,
          seasonalWindow: upcoming.map((e) => ({name: e.name, dateLabel: e.dateLabel, daysUntil: e.daysUntil})),
          // Channel Studio: stamp so hotspot pool can filter by vertical.
          // Falls back to senior-life when caller didn't specify.
          domainId: activeDomain?.id ?? (domainId ?? "senior-life")
        }
      });
      created.push(topic);
    } catch {
      /* duplicate — skip */
    }
  }
  return created;
};

/**
 * For each Bottom-3 video with a `critical` hook flow, propose a
 * reworked topic targeting the same subject with a stronger hook.
 */
export const proposeRedoFromData = (repo: ScheduleRepo, maxCount = 3): Topic[] => {
  if (!existsSync(SNAPSHOT_FILE)) return [];
  const snap = JSON.parse(readFileSync(SNAPSHOT_FILE, "utf8")) as Snapshot;
  const diagnoses = snap.diagnoses ?? [];
  const candidates = diagnoses
    .filter((d) => d.rootCauses.some((c) => c.severity === "critical" && c.layer === "hook"))
    .sort((a, b) => a.views - b.views)
    .slice(0, maxCount);

  const created: Topic[] = [];
  for (const d of candidates) {
    const shortened = d.title.slice(0, 16);
    const idea = `重做选题：${shortened} — 重新开头强化身体部位+数字承诺`;
    try {
      const topic = repo.createTopic({
        idea,
        source: "redo-from-data",
        tier: "A",
        priority: 7,
        metadata: {
          sourceFeedId: d.feedId,
          originalViews: d.views,
          originalCompletion: d.completionRate,
          // redo-from-data only fires for senior-life (the analytics-
          // capable domain), so stamp accordingly.
          domainId: "senior-life"
        },
      });
      created.push(topic);
    } catch {
      /* skip */
    }
  }
  return created;
};

// ── Channel Studio: domain-aware rule fallback ──────────────────────
//
// Seeds the topic pool from a DomainProfile's topic templates + seed
// keywords. Used by suggestAiTopics when a non-senior-life domain is
// active and the LLM call also failed. Produces domain-appropriate
// candidate ideas without invoking any LLM.

const suggestDomainTopicsRuleBased = (
  repo: ScheduleRepo,
  limit: number,
  domainId: string
): Topic[] => {
  // Synchronous path — callers are expected to have imported
  // "src/domains/bootstrap" once at process start so the registry is
  // populated before this function runs. See ui-server.ts topic route.
  if (!csHasDomain(domainId)) return [];
  const d = csResolveDomain(domainId);

  // Drop blocked topics entirely — they should never enter the pool.
  const candidates = d.topicTemplates.filter((t) => t.riskLevel !== "blocked");
  if (candidates.length === 0) return [];

  // Simple round-robin: for each template, compose an idea from its label
  // + 1 seed keyword. Stop at `limit` or when we've exhausted 2 passes
  // (one idea per template × 2 keywords max).
  const created: Topic[] = [];
  const upcoming = getUpcomingEvents(5).slice(0, 1);
  const seasonalPrefix = upcoming[0]?.name;

  let passes = 0;
  while (created.length < limit && passes < 2) {
    for (const tpl of candidates) {
      if (created.length >= limit) break;
      const keyword = tpl.seedKeywords[passes % Math.max(1, tpl.seedKeywords.length)] ?? "";
      const idea = seasonalPrefix && passes === 0
        ? `${seasonalPrefix}，${tpl.label}：${keyword || tpl.headline.slice(0, 12)}`
        : `${tpl.label}：${keyword || tpl.headline.slice(0, 14)}`;
      try {
        const topic = repo.createTopic({
          idea: idea.slice(0, 60),
          source: "ai-suggested",
          tier: tpl.riskLevel === "safe" ? "A" : "B",
          priority: tpl.riskLevel === "safe" ? 6 : 4,
          metadata: {
            domainId,
            topicTemplateId: tpl.id,
            reason: `${d.label} · ${tpl.label}`
          }
        });
        created.push(topic);
      } catch {
        /* duplicate; skip */
      }
    }
    passes++;
  }
  return created;
};
