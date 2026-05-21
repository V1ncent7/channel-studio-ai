/**
 * Phase 1 归因报告生成器
 *
 * 输入：
 *   - data_analysis/detail-deep/merged.json          11 条视频的深度数据
 *   - out/*-plan.json / out/*-plan-with-assets.json  创意侧血缘
 *   - data_analysis/analysis-data.json                聚合统计（参考）
 *
 * 输出：
 *   - data_analysis/phase1/lineage.json               feedId → plan 文件映射
 *   - data_analysis/phase1/per-video.json             归一化扁平结构
 *   - data_analysis/phase1/per-video.csv              扁平 CSV
 *   - data_analysis/phase1/report.md                  归因 + 策略建议
 */
import "../lib/env.js";
import fs from "node:fs";
import path from "node:path";

const DEEP_FILE = "data_analysis/detail-deep/merged.json";
const OUT_DIR = "out";
const REPORT_DIR = "data_analysis/phase1";

// ── Types ──────────────────────────────────────────────────────────

interface DeepRecord {
  feedId: string;
  title: string;
  publishedAt: string;
  durationSec: number;
  baseline: Record<string, number>;
  retention: { items: Array<{ sec: number; rate: number }>; videoLen: number; maxLostRateSec: number } | null;
  bySource: {
    startTs: number;
    endTs: number;
    tabTypes: Array<{
      tabType: number;
      tabTypeName: string;
      totals: Record<string, number>;
    }>;
  } | null;
}

interface Plan {
  title?: string;
  hook?: string;
  callToAction?: string;
  commentHookQuestion?: string;
  visualStyle?: string;
  persistentTitle?: string;
  scenes?: Array<{
    id?: string;
    title?: string;
    voiceover?: string;
    durationInSeconds?: number;
    actualAudioDurationInSeconds?: number;
  }>;
}

interface PlanFile {
  file: string;
  mtime: string;
  publishTs: number;
  plan: Plan;
}

interface LineageEntry {
  feedId: string;
  wechatTitle: string;
  publishedAt: string;
  planFile: string | null;
  matchScore: number;
  matchMethod: string;
  planTitle: string | null;
  hook: string | null;
  cta: string | null;
  commentHook: string | null;
  visualStyle: string | null;
  sceneCount: number;
  firstSceneVoiceover: string | null;
}

// ── Load data ──────────────────────────────────────────────────────

function loadDeep(): DeepRecord[] {
  const raw = JSON.parse(fs.readFileSync(DEEP_FILE, "utf8")) as { results: DeepRecord[] };
  return raw.results;
}

function loadAllPlans(): PlanFile[] {
  const files = fs
    .readdirSync(OUT_DIR)
    .filter((f) => f.endsWith(".json") && !f.includes("draft") && !f.includes("assets.json") && f !== "portrait-assets.json");
  const plans: PlanFile[] = [];
  for (const f of files) {
    try {
      const full = path.join(OUT_DIR, f);
      const plan = JSON.parse(fs.readFileSync(full, "utf8")) as Plan;
      if (typeof plan.title !== "string" || plan.title.length < 3) continue;
      if (!Array.isArray(plan.scenes) || plan.scenes.length === 0) continue;
      plans.push({
        file: f,
        mtime: fs.statSync(full).mtime.toISOString().slice(0, 10),
        publishTs: fs.statSync(full).mtimeMs,
        plan,
      });
    } catch {
      /* skip */
    }
  }
  return plans;
}

// ── Matching ───────────────────────────────────────────────────────

// Extract topic keywords from Chinese title. Simple bigram + known keywords.
const TOPIC_KEYWORDS = [
  "钙", "补钙", "膝盖", "护膝", "散步", "养肝", "养肝三", "睡眠", "春睡", "越睡越累",
  "花粉", "过敏", "打喷嚏", "谷雨", "清明", "晨起", "喝水", "第一杯", "记性", "痴呆", "护脑",
  "餐桌", "伤肾", "伤胃", "春季", "养生", "情绪", "降火", "补药", "设为铃声",
  "钙片", "钙吸收", "乏力", "嘴发苦",
];

function keywordsIn(text: string): Set<string> {
  const hits = new Set<string>();
  for (const k of TOPIC_KEYWORDS) {
    if (text.includes(k)) hits.add(k);
  }
  return hits;
}

function scoreMatch(wechatTitle: string, plan: PlanFile, publishedAtTs: number): { score: number; method: string } {
  const wxKeys = keywordsIn(wechatTitle);
  const planKeys = keywordsIn(plan.plan.title ?? "");
  const hookKeys = keywordsIn(plan.plan.hook ?? "");
  const scene1Kw = keywordsIn(plan.plan.scenes?.[0]?.voiceover ?? "");
  const allPlanKeys = new Set<string>([...planKeys, ...hookKeys, ...scene1Kw]);

  let overlap = 0;
  for (const k of wxKeys) if (allPlanKeys.has(k)) overlap++;

  // Prefer plans whose mtime is close to and before publish date
  const ageDaysBefore = (publishedAtTs - plan.publishTs) / 86400000;
  let recencyBonus = 0;
  if (ageDaysBefore >= 0 && ageDaysBefore < 3) recencyBonus = 1.5;
  else if (ageDaysBefore >= -1 && ageDaysBefore < 7) recencyBonus = 0.8;
  else if (ageDaysBefore >= -3 && ageDaysBefore < 14) recencyBonus = 0.3;

  // Prefer *-plan-with-assets over *-plan
  const assetsBonus = plan.file.includes("plan-with-assets") ? 0.5 : 0;

  const total = overlap * 2 + recencyBonus + assetsBonus;
  return { score: total, method: `kw=${overlap} recency=${recencyBonus.toFixed(1)} assets=${assetsBonus}` };
}

function buildLineage(deep: DeepRecord[], plans: PlanFile[]): LineageEntry[] {
  const out: LineageEntry[] = [];
  for (const d of deep) {
    const publishTs = new Date(d.publishedAt).getTime();
    let best: { plan: PlanFile; score: number; method: string } | null = null;
    for (const p of plans) {
      const { score, method } = scoreMatch(d.title, p, publishTs);
      if (!best || score > best.score) best = { plan: p, score, method };
    }
    const matched = best && best.score >= 2 ? best : null;
    out.push({
      feedId: d.feedId,
      wechatTitle: d.title,
      publishedAt: d.publishedAt,
      planFile: matched?.plan.file ?? null,
      matchScore: matched?.score ?? 0,
      matchMethod: matched?.method ?? "no-match",
      planTitle: matched?.plan.plan.title ?? null,
      hook: matched?.plan.plan.hook ?? null,
      cta: matched?.plan.plan.callToAction ?? null,
      commentHook: matched?.plan.plan.commentHookQuestion ?? null,
      visualStyle: matched?.plan.plan.visualStyle ?? null,
      sceneCount: matched?.plan.plan.scenes?.length ?? 0,
      firstSceneVoiceover: matched?.plan.plan.scenes?.[0]?.voiceover ?? null,
    });
  }
  return out;
}

// ── Retention analysis ─────────────────────────────────────────────

function retentionCliff(r: DeepRecord["retention"]): {
  firstDropPct: number; // percent lost between sec=0 and first bucket
  firstDropSec: number;
  retentionAt10s: number | null;
  retentionAtHalf: number | null; // at videoLen/2
  tailRetention: number | null; // last bucket
} {
  if (!r || r.items.length < 2) {
    return { firstDropPct: 0, firstDropSec: 0, retentionAt10s: null, retentionAtHalf: null, tailRetention: null };
  }
  const items = r.items;
  const second = items[1];
  const firstDropPct = (1 - second.rate) * 100;
  const firstDropSec = second.sec;
  const retentionAt10s = items.find((i) => i.sec >= 10)?.rate ?? null;
  const mid = r.videoLen / 2;
  const retentionAtHalf = items.find((i) => i.sec >= mid)?.rate ?? null;
  const tailRetention = items[items.length - 1].rate;
  return { firstDropPct, firstDropSec, retentionAt10s, retentionAtHalf, tailRetention };
}

// ── Source analysis ────────────────────────────────────────────────

function sourceBreakdown(r: DeepRecord): {
  totalBrowse: number;
  recommendedPct: number;
  followerPct: number;
  sharePct: number;
  homepagePct: number;
  otherPct: number;
} {
  const totals: Record<string, number> = {};
  let totalBrowse = 0;
  for (const t of r.bySource?.tabTypes ?? []) {
    const v = Number(t.totals.browse ?? 0);
    totals[t.tabTypeName] = v;
    totalBrowse += v;
  }
  const pct = (v: number): number => (totalBrowse > 0 ? (v * 100) / totalBrowse : 0);
  return {
    totalBrowse,
    recommendedPct: pct(totals["推荐"] ?? 0),
    followerPct: pct(totals["关注"] ?? 0),
    sharePct: pct((totals["朋友♡"] ?? 0) + (totals["分享"] ?? 0)),
    homepagePct: pct(totals["主页"] ?? 0),
    otherPct: pct(
      Object.entries(totals)
        .filter(([k]) => !["推荐", "关注", "朋友♡", "分享", "主页"].includes(k))
        .reduce((s, [, v]) => s + v, 0)
    ),
  };
}

// ── Normalize flat per-video ───────────────────────────────────────

interface FlatRow {
  feedId: string;
  title: string;
  publishedAt: string;
  durationSec: number;
  views: number;
  completionRate: number;
  avgWatchSec: number;
  skipRate: number;
  likes: number;
  shares: number;
  bookmarks: number;
  newFollowers: number;
  firstDropPct: number;
  firstDropSec: number;
  retentionAt10s: number | null;
  retentionAtHalf: number | null;
  tailRetention: number | null;
  recommendedPct: number;
  followerPct: number;
  sharePct: number;
  homepagePct: number;
  hook: string | null;
  cta: string | null;
  planFile: string | null;
  matchScore: number;
}

function buildFlat(deep: DeepRecord[], lineage: LineageEntry[]): FlatRow[] {
  const byId = new Map(lineage.map((l) => [l.feedId, l]));
  return deep.map((d) => {
    const cliff = retentionCliff(d.retention);
    const src = sourceBreakdown(d);
    const l = byId.get(d.feedId);
    return {
      feedId: d.feedId,
      title: d.title,
      publishedAt: d.publishedAt,
      durationSec: d.durationSec,
      views: d.baseline.views ?? 0,
      completionRate: d.baseline.completionRate ?? 0,
      avgWatchSec: d.baseline.avgWatchSec ?? 0,
      skipRate: d.baseline.skipRate ?? 0,
      likes: d.baseline.likes ?? 0,
      shares: d.baseline.shares ?? 0,
      bookmarks: d.baseline.bookmarks ?? 0,
      newFollowers: d.baseline.newFollowers ?? 0,
      firstDropPct: cliff.firstDropPct,
      firstDropSec: cliff.firstDropSec,
      retentionAt10s: cliff.retentionAt10s,
      retentionAtHalf: cliff.retentionAtHalf,
      tailRetention: cliff.tailRetention,
      recommendedPct: src.recommendedPct,
      followerPct: src.followerPct,
      sharePct: src.sharePct,
      homepagePct: src.homepagePct,
      hook: l?.hook ?? null,
      cta: l?.cta ?? null,
      planFile: l?.planFile ?? null,
      matchScore: l?.matchScore ?? 0,
    };
  });
}

function toCsv(rows: FlatRow[]): string {
  const cols: Array<keyof FlatRow> = [
    "feedId", "title", "publishedAt", "durationSec", "views", "completionRate",
    "avgWatchSec", "skipRate", "likes", "shares", "bookmarks", "newFollowers",
    "firstDropPct", "firstDropSec", "retentionAt10s", "retentionAtHalf", "tailRetention",
    "recommendedPct", "followerPct", "sharePct", "homepagePct",
    "hook", "cta", "planFile", "matchScore",
  ];
  const header = cols.join(",");
  const body = rows.map((r) =>
    cols.map((c) => {
      const v = r[c];
      if (v === null || v === undefined) return "";
      const s = String(v);
      if (s.includes(",") || s.includes("\n") || s.includes('"')) {
        return '"' + s.replace(/"/g, '""') + '"';
      }
      return s;
    }).join(",")
  );
  return [header, ...body].join("\n");
}

// ── Report generation ──────────────────────────────────────────────

function generateReport(rows: FlatRow[], deep: DeepRecord[]): string {
  const sorted = [...rows].sort((a, b) => b.views - a.views);
  const top3 = sorted.slice(0, 3);
  const bottom3 = sorted.slice(-3).reverse();

  const avgFirstDrop = rows.reduce((s, r) => s + r.firstDropPct, 0) / rows.length;
  const avgRecommend = rows.reduce((s, r) => s + r.recommendedPct, 0) / rows.length;
  const totalViews = rows.reduce((s, r) => s + r.views, 0);
  const totalShares = rows.reduce((s, r) => s + r.shares, 0);
  const totalFollows = rows.reduce((s, r) => s + r.newFollowers, 0);
  const lineageCoverage = rows.filter((r) => r.planFile).length;

  const lines: string[] = [];
  lines.push("# Phase 1 数据归因报告");
  lines.push(`\n**生成时间**：${new Date().toLocaleString("zh-CN")}`);
  lines.push(`**样本**：${rows.length} 条视频（${rows[rows.length - 1]?.publishedAt ?? "?"} ~ ${rows[0]?.publishedAt ?? "?"}）`);
  lines.push(`**血缘映射覆盖**：${lineageCoverage}/${rows.length} (${((lineageCoverage / rows.length) * 100).toFixed(0)}%)`);
  lines.push("");

  lines.push("## 一、总体漏斗");
  lines.push("");
  lines.push("| 指标 | 数值 |");
  lines.push("|------|------|");
  lines.push(`| 总播放 | ${totalViews} |`);
  lines.push(`| 总分享 | ${totalShares} |`);
  lines.push(`| 新增关注 | ${totalFollows} |`);
  lines.push(`| 平均完播率 | ${(rows.reduce((s, r) => s + r.completionRate, 0) / rows.length).toFixed(2)}% |`);
  lines.push(`| 平均跳过率 | ${(rows.reduce((s, r) => s + r.skipRate, 0) / rows.length).toFixed(2)}% |`);
  lines.push(`| **平均首段流失**（0s→首个留存点） | **${avgFirstDrop.toFixed(1)}%** |`);
  lines.push(`| 平均推荐流占比 | ${avgRecommend.toFixed(1)}% |`);
  lines.push("");

  lines.push("## 二、留存曲线 — 爆款与翻车的差别");
  lines.push("");
  lines.push("| 排名 | 标题 | 播放 | 完播% | 首跌% | 10s留存 | 末段 | 分享 |");
  lines.push("|------|------|:----:|:-----:|:-----:|:-------:|:----:|:----:|");
  sorted.forEach((r, i) => {
    const rank = i + 1;
    const title = r.title.slice(0, 22);
    const ret10 = r.retentionAt10s !== null ? (r.retentionAt10s * 100).toFixed(0) + "%" : "?";
    const tail = r.tailRetention !== null ? (r.tailRetention * 100).toFixed(0) + "%" : "?";
    lines.push(`| ${rank} | ${title} | **${r.views}** | ${r.completionRate.toFixed(1)} | ${r.firstDropPct.toFixed(0)} | ${ret10} | ${tail} | ${r.shares} |`);
  });
  lines.push("");

  lines.push("## 三、爆款归因：Top3 vs Bottom3");
  lines.push("");
  lines.push("### 🟢 Top 3（按播放）");
  lines.push("");
  top3.forEach((r) => {
    lines.push(`- **${r.title.slice(0, 30)}** — 播放 ${r.views}, 完播 ${r.completionRate.toFixed(1)}%, 首跌 ${r.firstDropPct.toFixed(0)}%`);
    if (r.hook) lines.push(`  - Hook: \`${r.hook.slice(0, 80)}\``);
    if (r.cta) lines.push(`  - CTA: \`${r.cta.slice(0, 80)}\``);
  });
  lines.push("");
  lines.push("### 🔴 Bottom 3（按播放）");
  lines.push("");
  bottom3.forEach((r) => {
    lines.push(`- **${r.title.slice(0, 30)}** — 播放 ${r.views}, 完播 ${r.completionRate.toFixed(1)}%, 首跌 ${r.firstDropPct.toFixed(0)}%`);
    if (r.hook) lines.push(`  - Hook: \`${r.hook.slice(0, 80)}\``);
    if (r.cta) lines.push(`  - CTA: \`${r.cta.slice(0, 80)}\``);
  });
  lines.push("");

  lines.push("## 四、流量来源漏斗");
  lines.push("");
  lines.push("| 标题 | 播放 | 推荐% | 关注% | 分享% | 主页% |");
  lines.push("|------|:----:|:-----:|:-----:|:-----:|:-----:|");
  sorted.forEach((r) => {
    lines.push(`| ${r.title.slice(0, 22)} | ${r.views} | ${r.recommendedPct.toFixed(1)} | ${r.followerPct.toFixed(1)} | ${r.sharePct.toFixed(1)} | ${r.homepagePct.toFixed(1)} |`);
  });
  lines.push("");

  lines.push("## 五、瓶颈诊断（数据驱动）");
  lines.push("");
  const worstFirstDrop = [...rows].sort((a, b) => b.firstDropPct - a.firstDropPct).slice(0, 3);
  const bestFirstDrop = [...rows].sort((a, b) => a.firstDropPct - b.firstDropPct).slice(0, 3);
  lines.push("### 🔻 首段流失率最高的 3 条（钩子失败）");
  worstFirstDrop.forEach((r) => {
    lines.push(`- **${r.title.slice(0, 26)}** 0s→${r.firstDropSec}s 掉了 **${r.firstDropPct.toFixed(0)}%**`);
    if (r.hook) lines.push(`  - 当前 Hook：\`${r.hook.slice(0, 80)}\``);
  });
  lines.push("");
  lines.push("### 🟢 首段流失率最低的 3 条（钩子成功）");
  bestFirstDrop.forEach((r) => {
    lines.push(`- **${r.title.slice(0, 26)}** 0s→${r.firstDropSec}s 仅掉 **${r.firstDropPct.toFixed(0)}%**`);
    if (r.hook) lines.push(`  - 有效 Hook：\`${r.hook.slice(0, 80)}\``);
  });
  lines.push("");

  // Retention mid-cliff pattern
  const midDropSecs = deep
    .filter((d) => d.retention?.maxLostRateSec && d.retention.maxLostRateSec > 0)
    .map((d) => d.retention!.maxLostRateSec);
  if (midDropSecs.length > 0) {
    const avgMid = midDropSecs.reduce((s, v) => s + v, 0) / midDropSecs.length;
    lines.push(`### 🌊 最大流失秒位置（来自 WeChat \`maxLostRateSec\`）`);
    lines.push("");
    lines.push(`11 条视频的最大流失位置集中在 **${Math.min(...midDropSecs)}s ~ ${Math.max(...midDropSecs)}s**，平均 **${avgMid.toFixed(1)}s**。这通常对应"场景一 → 场景二"过渡点，说明：`);
    lines.push(`- 第一段内容承诺与第二段开篇之间存在"气势断裂"`);
    lines.push(`- Scene 1 voiceover 过短 或 Scene 2 开篇节奏太缓`);
    lines.push("");
  }

  // Source funnel insight
  lines.push("## 六、流量结构健康度");
  lines.push("");
  lines.push(`- **${avgRecommend.toFixed(0)}% 的流量来自算法推荐流** — 意味着前 3 秒钩子是决定生死的唯一杠杆`);
  const avgSharePct = rows.reduce((s, r) => s + r.sharePct, 0) / rows.length;
  const avgFollowerPct = rows.reduce((s, r) => s + r.followerPct, 0) / rows.length;
  lines.push(`- **分享流量仅占 ${avgSharePct.toFixed(1)}%** — 社交杠杆没启动，缺少"转发价值"设计`);
  lines.push(`- **关注流量仅占 ${avgFollowerPct.toFixed(1)}%** — 粉丝池极小（7粉），涨粉是 Phase 1.5 硬任务`);
  lines.push("");

  lines.push("## 七、下一步行动优先级");
  lines.push("");
  lines.push("### 🔴 立即执行（Phase 2.1 — 钩子工程化）");
  lines.push(`1. **所有新视频 Scene 1 voiceover 缩短到 <4 秒**，留存曲线显示 ${rows[0]?.firstDropSec ?? 15}s 左右是生死线`);
  lines.push(`2. **Scene 1 开头第一句必须是数字痛点或反问**，避免平铺直叙式引入`);
  lines.push(`3. **Scene 1→Scene 2 过渡必须有气势衔接词**（"但是/问题来了/关键在这里"），避免平行铺陈`);
  lines.push("");
  lines.push("### 🟡 本周（Phase 2.2 — 分享价值工程）");
  lines.push(`4. **片尾 CTA 明确指向家人分享**（"转给爸妈"），当前分享率 ${avgSharePct.toFixed(1)}% 需要翻 3 倍以上`);
  lines.push(`5. **标题增加"省钱/避坑"关键词**，这类价值被验证分享率最高`);
  lines.push("");
  lines.push("### 🟢 本月（Phase 2.3 — Harness 基建）");
  lines.push(`6. **Plan 元数据 schema 升级** — 为每个新视频落盘 \`topicTemplateId\` / \`hookVariantId\` / \`voicePresetId\` / \`coverStrategy\`。当前血缘映射靠关键词模糊匹配（覆盖 ${((lineageCoverage/rows.length)*100).toFixed(0)}%），脆弱且无法支持精细 A/B 归因`);
  lines.push(`7. **建立 Prompt 评测 Harness**，支持同选题多 hook 变体并行生成，未来 A/B 有据可查`);
  lines.push("");

  lines.push("## 附录：原始数据文件");
  lines.push("");
  lines.push(`- 深度数据：[merged.json](../detail-deep/merged.json) · [_summary.json](../detail-deep/_summary-2026-04-17T17-00-42.json)`);
  lines.push(`- 扁平归一化：[per-video.csv](./per-video.csv) · [per-video.json](./per-video.json)`);
  lines.push(`- 血缘映射：[lineage.json](./lineage.json)`);
  lines.push(`- 已有诊断：[analysis-report.md](../analysis-report.md)`);

  return lines.join("\n");
}

// ── Main ────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  console.log("加载深度数据...");
  const deep = loadDeep();
  console.log(`  ${deep.length} 条视频`);

  console.log("加载全部 plan 文件...");
  const plans = loadAllPlans();
  console.log(`  ${plans.length} 个 plan 文件`);

  console.log("构建血缘映射...");
  const lineage = buildLineage(deep, plans);
  const matched = lineage.filter((l) => l.planFile).length;
  console.log(`  匹配 ${matched}/${deep.length}`);
  lineage.forEach((l) => {
    const mark = l.planFile ? "✓" : "✗";
    console.log(`  ${mark} ${l.wechatTitle.slice(0, 26).padEnd(26)} → ${l.planFile ?? "(no match)"}  score=${l.matchScore.toFixed(1)}`);
  });

  fs.writeFileSync(path.join(REPORT_DIR, "lineage.json"), JSON.stringify(lineage, null, 2));

  console.log("构建扁平归一化...");
  const flat = buildFlat(deep, lineage);
  fs.writeFileSync(path.join(REPORT_DIR, "per-video.json"), JSON.stringify(flat, null, 2));
  fs.writeFileSync(path.join(REPORT_DIR, "per-video.csv"), toCsv(flat));

  console.log("生成 Phase 1 归因报告...");
  const report = generateReport(flat, deep);
  fs.writeFileSync(path.join(REPORT_DIR, "report.md"), report);

  console.log(`\n✅ 输出:`);
  console.log(`   ${REPORT_DIR}/lineage.json`);
  console.log(`   ${REPORT_DIR}/per-video.json`);
  console.log(`   ${REPORT_DIR}/per-video.csv`);
  console.log(`   ${REPORT_DIR}/report.md`);

  // Post-hook: push the freshly-normalized data into the analytics pipeline
  // so Holdout Ledger + topic-scoring's historical factor see it immediately.
  try {
    const {syncPerformanceFromPhase1} = await import("../lib/performance-sync");
    const summary = syncPerformanceFromPhase1();
    if (summary.ok) {
      console.log(`\n🔄 已同步到 analytics：${summary.totalRecords} 条（匹配 ${summary.matchedRecords} / 未匹配 ${summary.unmatchedRecords}）`);
      for (const w of summary.warnings) console.log(`   ⚠ ${w}`);
    } else {
      console.log(`\n⚠ 同步未执行：${summary.warnings.join("; ")}`);
    }
  } catch (err) {
    console.warn("performance-sync 失败：", err);
  }
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
