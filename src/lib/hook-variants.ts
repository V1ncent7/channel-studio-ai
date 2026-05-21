/**
 * Hook A/B Variants — generates alternate hooks and selects the best one
 * using keyword heuristics (no additional LLM calls for scoring).
 *
 * In pro mode, after the initial plan is generated, this module:
 * 1. Generates 2 alternate hook variants via a single lightweight LLM call
 * 2. Scores all 3 hooks (original + 2 alternatives) using keyword heuristics
 * 3. Selects the highest-scoring hook and swaps it into the plan
 *
 * Toggle: HOOK_AB_ENABLED env var (default "true"). Disabled in fast mode.
 *
 * ── Hook Strategy Variants (Phase 1 data-grounded) ───────────────
 *
 * Based on the Phase 1 attribution report (data_analysis/phase1/report.md)
 * over 11 production videos:
 *
 *   Winners (9-14% completion): first-person concrete scenes,
 *     counter-intuitive warnings with direct address, seasonal urgency.
 *   Losers (0-3.5% completion): abstract "question → 3 solutions" openers
 *     like "春天总越睡越累？3招一觉到天亮".
 *
 * The HOOK_VARIANTS catalog below encodes the winning patterns as stable
 * IDs that the Observability pipeline records in scene lineage metadata.
 * The catalog is consumed by `pickHookVariant` + `renderHookPrompt` to
 * structurally steer the LLM toward the winning patterns.
 */

import type {ScriptProvider} from "./openai";
import type {TraceWriter} from "./trace";
import type {VideoPlan} from "../types";
import {loadHookBiasFromOverlay} from "./analytics/overlay-reader";

// ── Types ───────────────────────────────────────────────────

export type HookVariant = {
  text: string;
  style: string;
  score: number;
};

export type HookSelectionResult = {
  selectedHook: string;
  selectedIndex: number;
  variants: HookVariant[];
};

// ── Scoring heuristics (zero LLM cost) ─────────────────────

const DAILY_LIFE_TERMS = [
  "手机", "家人", "客厅", "厨房", "提醒", "视频通话", "来电", "挂号",
  "药盒", "社区", "公园", "踏青", "散步", "喝茶", "早起", "晚饭",
  "菊花", "艾草", "买菜", "做饭", "吃饭", "喝水", "走路", "睡觉"
];

const BENEFIT_TERMS = [
  "省心", "省事", "放心", "安心", "少跑", "更快", "更方便",
  "少记", "少点", "一步", "舒服", "健康", "养生", "调理",
  "简单", "有效", "轻松", "改善"
];

const countTermHits = (text: string, terms: string[], cap: number): number => {
  let count = 0;
  for (const term of terms) {
    if (text.includes(term)) {
      count++;
      if (count >= cap) break;
    }
  }
  return count;
};

// Data-driven hook scoring grounded in Phase 1 attribution (data_analysis/phase1/report.md).
// Factor weights calibrated so that top-3 real videos (钙片/散步护膝/谷雨) score >70 and
// bottom-3 templated hooks score <50. All factors returned individually in `breakdown`
// so upstream callers (quality-gate.ts, iterative-plan-agent.ts) can reason about why
// a hook is strong/weak.

const BODY_SYMPTOM_PARTS = ["膝盖", "腰", "肝", "胃", "肾", "眼", "耳", "心", "头", "脚", "骨", "血", "肠", "颈", "背", "腿"];
const BODY_SYMPTOM_STATES = ["酸", "麻", "疼", "痛", "胀", "发炎", "发酸", "发麻", "发凉", "发烫", "酸痛", "胀痛"];
const COUNTER_INTUITIVE_MARKERS = ["原来", "居然", "没想到", "意外", "竟然", "其实是"];
const CAUTION_MARKERS = ["别乱", "别再", "小心", "千万别", "千万不能", "注意", "警告", "避开"];
const AGE_MARKERS = ["60岁后", "50岁后", "70岁后", "中老年", "老年人"];
const WEAK_FILLER_PHRASES = ["让我们", "给大家", "介绍一些", "聊聊", "大家都知道", "一起来看", "今天给", "今天来"];

const specificCountRegex = /\d+\s*[个件种步天次回招条样招妙]/;
const bareNumberRegex = /\d+/;
const benefitStrongRegex = /(舒服|硬朗|少遭罪|舒心|省事|放心|安心|更健康|少跑|精神好)/;

export interface HookScoreBreakdown {
  length: number;
  dailyLife: number;
  benefit: number;
  question: number;
  specificCount: number;
  bareNumber: number;
  bodyOrSymptom: number;
  counterIntuitive: number;
  caution: number;
  ageMarker: number;
  weakFiller: number;
  excessBang: number;
  noSpecificity: number;
}

export interface HookScoreResult {
  score: number;
  breakdown: HookScoreBreakdown;
}

// Factor-wise multipliers applied to breakdown contributions before summing.
// Keys must match HookScoreBreakdown fields. delta is expressed as a multiplier
// (e.g. 1.5 = +50%). Populated from Task 1 overlay actions via loadHookBiasFromOverlay().
export type HookScoreBias = Partial<Record<keyof HookScoreBreakdown, number>>;

/**
 * Injectable vocabulary for domain-aware scoring. When omitted, the
 * built-in (senior-life) arrays are used, preserving legacy behaviour.
 * Channel Studio domains pass their own dictionary via `scoreHookForDomain`.
 */
export interface HookScoringDictionary {
  dailyLifeTerms?: readonly string[];
  benefitTerms?: readonly string[];
  subjectParts?: readonly string[];
  subjectStates?: readonly string[];
  counterIntuitiveMarkers?: readonly string[];
  cautionMarkers?: readonly string[];
  ageMarkers?: readonly string[];
  weakFillerPhrases?: readonly string[];
}

export interface ScoreHookOptions {
  bias?: HookScoreBias;
  dictionary?: HookScoringDictionary;
}

export const scoreHook = (hook: string, opts: ScoreHookOptions = {}): HookScoreResult => {
  const dict = opts.dictionary ?? {};
  const dailyLifeTerms = dict.dailyLifeTerms ?? DAILY_LIFE_TERMS;
  const benefitTerms = dict.benefitTerms ?? BENEFIT_TERMS;
  const parts = dict.subjectParts ?? BODY_SYMPTOM_PARTS;
  const states = dict.subjectStates ?? BODY_SYMPTOM_STATES;
  const counterMarkers = dict.counterIntuitiveMarkers ?? COUNTER_INTUITIVE_MARKERS;
  const cautionMarkers = dict.cautionMarkers ?? CAUTION_MARKERS;
  const ageMarkers = dict.ageMarkers ?? AGE_MARKERS;
  const weakFillers = dict.weakFillerPhrases ?? WEAK_FILLER_PHRASES;
  const breakdown: HookScoreBreakdown = {
    length: 0,
    dailyLife: 0,
    benefit: 0,
    question: 0,
    specificCount: 0,
    bareNumber: 0,
    bodyOrSymptom: 0,
    counterIntuitive: 0,
    caution: 0,
    ageMarker: 0,
    weakFiller: 0,
    excessBang: 0,
    noSpecificity: 0
  };

  // Length — ultra-concise hooks (<=22 chars) perform best for elderly viewers
  const len = hook.length;
  if (len === 0) {
    return {score: 0, breakdown};
  }
  if (len <= 22) breakdown.length = 10;
  else if (len <= 28) breakdown.length = 5;
  else if (len > 40) breakdown.length = -10;
  else if (len > 35) breakdown.length = -5;

  // Daily-life + benefit vocabulary
  breakdown.dailyLife = countTermHits(hook, [...dailyLifeTerms], 2) * 10;
  breakdown.benefit = countTermHits(hook, [...benefitTerms], 2) * 6;
  if (benefitStrongRegex.test(hook)) breakdown.benefit += 5;

  if (hook.includes("？") || hook.includes("?")) breakdown.question = 5;

  // Specificity — "3件事"/"5种菜" is far stronger than a bare "60后"
  if (specificCountRegex.test(hook)) {
    breakdown.specificCount = 10;
  } else if (bareNumberRegex.test(hook)) {
    breakdown.bareNumber = 3;
  }

  // Body parts + symptoms — data shows these hooks retain 2-4x longer
  const hasPart = parts.some((t) => hook.includes(t));
  const hasState = states.some((t) => hook.includes(t));
  if (hasPart && hasState) breakdown.bodyOrSymptom = 15;
  else if (hasPart || hasState) breakdown.bodyOrSymptom = 8;

  // Counter-intuitive openers ("原来/居然/没想到") — used by top performers
  if (counterMarkers.some((t) => hook.includes(t))) breakdown.counterIntuitive = 10;

  // Caution framing — unlocks seasonal/safety content
  if (cautionMarkers.some((t) => hook.includes(t))) breakdown.caution = 10;

  // Age marker — directly addresses elderly audience
  if (ageMarkers.some((t) => hook.includes(t))) breakdown.ageMarker = 8;

  // Weak LLM filler — the bottom-3 Phase 1 hooks used these phrases
  let fillerHits = 0;
  for (const phrase of weakFillers) {
    if (hook.includes(phrase)) fillerHits++;
  }
  if (fillerHits > 0) breakdown.weakFiller = -Math.min(15, fillerHits * 5);

  // Excess exclamation — aggressive tone repels elderly viewers
  const bangCount = (hook.match(/[！!]/g) ?? []).length;
  if (bangCount >= 3) breakdown.excessBang = -5;

  // No specificity penalty — pure abstract hooks like "春天到了要好好养生哦"
  if (breakdown.bodyOrSymptom === 0 && breakdown.counterIntuitive === 0 && breakdown.ageMarker === 0) {
    breakdown.noSpecificity = -5;
  }

  const bias = opts.bias;
  let biasedSum = 0;
  for (const [k, v] of Object.entries(breakdown) as Array<[keyof HookScoreBreakdown, number]>) {
    const mult = bias?.[k];
    biasedSum += typeof mult === "number" ? v * mult : v;
  }
  const raw = 50 + biasedSum;
  const score = Math.max(0, Math.min(100, raw));
  return {score, breakdown};
};

// ── Structured Hook Variant Catalog ─────────────────────────
//
// Each entry encodes an elder-engagement pattern with:
//   - id:            stable kebab/snake identifier (recorded in lineage)
//   - label:         Chinese human-readable name
//   - description:   what the hook does emotionally
//   - template:      slot-based sentence shape the LLM must follow
//   - example:       a concrete, verified winning example
//   - avoidPatterns: phrase fragments that correspond to low-retention templates
//
// Consumed by:
//   - pickHookVariant(topic, preset)   → deterministic rule-based selector
//   - renderHookPrompt(variantId, ...) → LLM prompt fragment injection

export type HookVariantSpec = {
  id: string;
  label: string;
  description: string;
  template: string;
  example: string;
  avoidPatterns: string[];
};

export const HOOK_VARIANTS = {
  first_person_concrete_v1: {
    id: "first_person_concrete_v1",
    label: "第一人称具象反差",
    description: "用具体生活瞬间引发共鸣，然后给出反差/痛点",
    template: "[具体时间/场景]+[熟悉行为]+[意外后果？]",
    example: "早上吃完钙片去买菜，走两步就膝盖发酸？",
    avoidPatterns: ["春天...？3招...", "总...？...轻松解决"]
  },
  counterintuitive_warning_v1: {
    id: "counterintuitive_warning_v1",
    label: "反直觉警告 + 直接质询",
    description: "指向一个看似正常实则有害的行为，直接质问观众",
    template: "[反直觉判断]+[快看你有没有做]",
    example: "这5种菜老人要少吃，伤肾又伤胃！快看看你家有吗？",
    avoidPatterns: ["一般来说", "很多人以为"]
  },
  seasonal_urgency_v1: {
    id: "seasonal_urgency_v1",
    label: "节气/时令紧迫感 + 具象承诺",
    description: "结合当前节气，给出做/不做某几件事的明确对比",
    template: "[节气]+[别乱做]+[做这几件事就会]+[具象结果]",
    example: "谷雨时节别乱养，做好三件事整个春天都舒服",
    avoidPatterns: ["季节性养生很重要"]
  },
  number_shock_v1: {
    id: "number_shock_v1",
    label: "数字震撼 + 身份定向",
    description: "用一个具体数字点出风险规模或群体，迅速锁定注意力",
    template: "[具体数字]+[群体/人群]+[正在经历/忽视的事]+[请注意]",
    example: "60岁后每3个人里就有1个缺这种维生素，你家老人可能也在其中",
    avoidPatterns: ["很多人", "大家都", "据说", "大概"]
  },
  regret_reversal_v1: {
    id: "regret_reversal_v1",
    label: "后悔反转 + 过来人口吻",
    description: "以过来人的悔悟视角开场，制造情感代入感",
    template: "[早知道]+[就不会]+[具体错误行为]+[现在...]",
    example: "早知道血糖看这一项，我就不会让我爸多吃两年药了",
    avoidPatterns: ["首先", "其次", "然后"]
  },
  insider_reveal_v1: {
    id: "insider_reveal_v1",
    label: "行业内部人揭秘",
    description: "以从业者或家属身份揭露一条外人不知道的实操信息差",
    template: "[从业/身份]+[一句揭露]+[具体建议钩子]",
    example: "做了10年大健康HR，我从不让我妈买这类保健品",
    avoidPatterns: ["一般来说", "理论上", "大家都知道"]
  }
} as const satisfies Record<string, HookVariantSpec>;

export type HookVariantId = keyof typeof HOOK_VARIANTS;

const HOOK_VARIANT_IDS = Object.keys(HOOK_VARIANTS) as HookVariantId[];

// ── Deterministic variant picker ────────────────────────────

const SEASONAL_TERMS = [
  "春", "夏", "秋", "冬", "立春", "立夏", "立秋", "立冬",
  "惊蛰", "雨水", "清明", "谷雨", "小满", "芒种", "夏至",
  "小暑", "大暑", "处暑", "白露", "秋分", "寒露", "霜降",
  "小雪", "大雪", "冬至", "小寒", "大寒", "节气", "时令",
  "季节", "换季"
];

const CAUTION_TERMS = [
  "别", "少吃", "少喝", "伤", "危险", "错", "误区", "千万",
  "避免", "禁忌", "不要", "忌"
];

const INSIDER_TERMS = [
  "内部", "行业", "从业", "医生", "药师", "HR", "护士",
  "揭秘", "真相", "信息差", "不会告诉", "内行"
];

const REGRET_TERMS = [
  "早知道", "后悔", "过来人", "悔", "要是", "当初"
];

const NUMBER_HINT_PATTERN = /\d|三|五|百分|成|半|一半/;

/**
 * Deterministically map a topic + content preset to a recommended hook
 * variant. Pure function — same inputs always produce the same output
 * (important for lineage reproducibility and A/B analysis).
 */
export const pickHookVariant = (
  topic: string,
  contentPreset: string
): HookVariantId => {
  const t = topic || "";

  // Priority 1: explicit seasonal / solar-term cues
  if (SEASONAL_TERMS.some((term) => t.includes(term))) {
    return "seasonal_urgency_v1";
  }

  // Priority 2: content preset signals
  const preset = (contentPreset || "").toLowerCase();
  if (preset.includes("insider") || preset.includes("industry")) {
    return "insider_reveal_v1";
  }
  if (preset.includes("chronic") && NUMBER_HINT_PATTERN.test(t)) {
    return "number_shock_v1";
  }

  // Priority 3: topic keyword heuristics
  if (REGRET_TERMS.some((term) => t.includes(term))) {
    return "regret_reversal_v1";
  }
  if (INSIDER_TERMS.some((term) => t.includes(term))) {
    return "insider_reveal_v1";
  }
  if (CAUTION_TERMS.some((term) => t.includes(term))) {
    return "counterintuitive_warning_v1";
  }
  if (NUMBER_HINT_PATTERN.test(t)) {
    return "number_shock_v1";
  }

  // Default: first-person concrete — consistently the highest-retention
  // shape in the Phase 1 attribution study.
  return "first_person_concrete_v1";
};

// ── Prompt fragment renderer ────────────────────────────────

export type RenderHookPromptContext = {
  contentPreset?: string;
  presenterPreset?: string;
  season?: string;
};

/**
 * Returns a Prompt fragment (Chinese) instructing the LLM to generate
 * Scene 1's voiceover in the structural shape of the chosen variant.
 * Designed to be injected into `enrichedIdea` / the user prompt.
 *
 * When a non-senior-life domain is active, `variantId` may refer to a
 * domain-specific hook skeleton that is not in the legacy HOOK_VARIANTS
 * enum. Pass the active `DomainProfile` so the spec lookup can fall back
 * to `domain.hookSkeletons`.
 */
export const renderHookPrompt = (
  variantId: string,
  topic: string,
  context: RenderHookPromptContext = {},
  domain: import("../domains/types").DomainProfile
): string => {
  const spec =
    domain.hookSkeletons.find((s) => s.id === variantId) ??
    (HOOK_VARIANTS as Record<string, HookVariantSpec>)[variantId];
  if (!spec) {
    throw new Error(
      `[hook-variants] Unknown hook variant id "${variantId}" (not in ` +
        `domain "${domain.id}" skeletons or legacy HOOK_VARIANTS).`
    );
  }
  const lines: string[] = [
    `HOOK STRATEGY (variant: ${spec.id} — ${spec.label}):`,
    `- 目标：${spec.description}`,
    `- 句式模板：${spec.template}`,
    `- 参考示例：${spec.example}`,
    `- 本期主题：${topic}`
  ];

  if (context.contentPreset) {
    lines.push(`- 内容类型：${context.contentPreset}`);
  }
  if (context.presenterPreset) {
    lines.push(`- 主讲人设：${context.presenterPreset}`);
  }
  if (context.season) {
    lines.push(`- 当前节气：${context.season}`);
  }

  if (spec.avoidPatterns.length > 0) {
    lines.push(
      `- 严格避免以下失败句式（Phase 1 数据显示完播率<4%）：${spec.avoidPatterns
        .map((p) => `"${p}"`)
        .join("、")}`
    );
  }

  lines.push(
    "- Scene 1 的 voiceover 必须遵循上面的句式模板，且不超过 22 个汉字（约 4 秒）。",
    "- 绝对禁止以'春天...？3招...''总...？...轻松解决'这类抽象问答模板开场。"
  );

  return lines.join("\n");
};

/**
 * Returns every variant spec as an array — useful for lineage dashboards
 * and the hook A/B LLM prompt.
 */
export const listHookVariants = (): readonly HookVariantSpec[] =>
  HOOK_VARIANT_IDS.map((id) => HOOK_VARIANTS[id]);

// ── Domain-aware convenience wrappers ───────────────────────
//
// These are the entry points Channel Studio domain callers should use.
// They accept a DomainProfile and thread its hookDictionary / hookSkeletons
// / audienceSignal through the generic scorer and picker, so new
// verticals don't touch the hardcoded arrays in this file.

/**
 * Score a hook against a specific domain's vocabulary. Equivalent to
 * `scoreHook(hook, {bias, dictionary: domain.hookDictionary...})`.
 */
export const scoreHookForDomain = (
  hook: string,
  domain: import("../domains/types").DomainProfile,
  opts: {bias?: HookScoreBias} = {}
): HookScoreResult => {
  return scoreHook(hook, {
    bias: opts.bias,
    dictionary: {
      dailyLifeTerms: domain.hookDictionary.dailyLifeTerms,
      benefitTerms: domain.hookDictionary.benefitTerms,
      subjectParts: domain.hookDictionary.subjectParts,
      subjectStates: domain.hookDictionary.subjectStates,
      counterIntuitiveMarkers: domain.hookDictionary.reversalMarkers,
      cautionMarkers: domain.hookDictionary.cautionMarkers,
      ageMarkers: domain.audienceSignal.ageMarkers,
      weakFillerPhrases: domain.audienceSignal.avoidVocabulary
    }
  });
};

/**
 * Domain-aware hook skeleton picker. Falls back to the topic-keyword
 * heuristics in `pickHookVariant` when the domain's skeleton registry
 * doesn't contain a specialised match.
 */
export const pickHookVariantForDomain = (
  topic: string,
  contentPreset: string,
  domain: import("../domains/types").DomainProfile
): string => {
  const keywordPicked = pickHookVariant(topic, contentPreset);
  const skeletonIds = new Set(domain.hookSkeletons.map((s) => s.id));
  if (skeletonIds.has(keywordPicked)) {
    return keywordPicked;
  }
  return domain.defaultHookSkeletonId;
};

// ── Hook generation schema ──────────────────────────────────

const HOOK_VARIANTS_SCHEMA = {
  type: "object",
  properties: {
    hooks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          text: {type: "string", description: "The hook text (under 30 Chinese characters)"},
          style: {type: "string", enum: ["question", "surprise", "scenario"], description: "Hook approach style"}
        },
        required: ["text", "style"],
        additionalProperties: false
      },
      minItems: 2,
      maxItems: 2
    }
  },
  required: ["hooks"],
  additionalProperties: false
} as const;

// ── Main selection function ─────────────────────────────────

export const selectBestHook = async ({
  plan,
  provider,
  trace,
  domain
}: {
  plan: VideoPlan;
  provider: ScriptProvider;
  trace?: TraceWriter;
  /** Channel Studio domain profile (required). Scoring dictionary + LLM
   *  prompt both pull from this domain. */
  domain: import("../domains/types").DomainProfile;
}): Promise<HookSelectionResult> => {
  const originalHook = plan.hook;
  const bias = loadHookBiasFromOverlay();
  const hasBias = Object.keys(bias).length > 0;
  if (hasBias) {
    await trace?.log("hook-variants.overlay-bias", "Applying analytics overlay bias to hook scoring.", {bias});
  }
  const dictionary: HookScoringDictionary = {
    dailyLifeTerms: domain.hookDictionary.dailyLifeTerms,
    benefitTerms: domain.hookDictionary.benefitTerms,
    subjectParts: domain.hookDictionary.subjectParts,
    subjectStates: domain.hookDictionary.subjectStates,
    counterIntuitiveMarkers: domain.hookDictionary.reversalMarkers,
    cautionMarkers: domain.hookDictionary.cautionMarkers,
    ageMarkers: domain.audienceSignal.ageMarkers,
    weakFillerPhrases: domain.audienceSignal.avoidVocabulary
  };

  const scoreOpts = {bias, dictionary};
  const originalScore = scoreHook(originalHook, scoreOpts).score;

  const variants: HookVariant[] = [
    {text: originalHook, style: "original", score: originalScore}
  ];

  const audienceClause = `for a ${domain.englishLabel} short video (target audience: ${domain.audienceSignal.primaryCohorts.map((c) => c.label).join(" + ")})`;
  const vocabularyClause = `Use familiar ${domain.label} daily-life language appropriate for ${domain.audienceSignal.primaryCohorts[0]?.label ?? "the target audience"}.`;

  try {
    // Dynamic import to avoid circular dependency with openai.ts
    const {requestJson} = await import("./openai");

    const result = await requestJson<{hooks: Array<{text: string; style: string}>}>({
      provider,
      schemaName: "hook_variants",
      schema: HOOK_VARIANTS_SCHEMA,
      userPrompt: [
        `Generate 2 alternate hook variants ${audienceClause}.`,
        `Original hook: "${originalHook}"`,
        `Video title: "${plan.title}"`,
        `Video topic: ${plan.scenes[0]?.summary ?? plan.title}`,
        "",
        "Create 2 hooks with DIFFERENT approaches:",
        "1. One using a question approach (提问式) — ask a relatable question the target audience identifies with",
        "2. One using a scenario approach (场景式) — paint a familiar daily-life scene",
        "",
        "RULES:",
        "- Under 28 Chinese characters each",
        `- ${vocabularyClause}`,
        "- No internet slang, no English, no technical jargon",
        "- Include specific numbers or concrete details when possible",
        "- Each hook must be a complete sentence"
      ].join("\n"),
      trace,
      temperature: 0.8
    });

    for (const hook of result.hooks) {
      if (hook.text && hook.text.length > 5) {
        variants.push({
          text: hook.text,
          style: hook.style,
          score: scoreHook(hook.text, scoreOpts).score
        });
      }
    }
  } catch (error) {
    await trace?.log("hook-variants.error", "Failed to generate hook variants, keeping original.", {
      error: error instanceof Error ? error.message : String(error)
    });
  }

  // Select the highest-scoring hook
  let bestIndex = 0;
  let bestScore = variants[0].score;
  for (let i = 1; i < variants.length; i++) {
    if (variants[i].score > bestScore) {
      bestScore = variants[i].score;
      bestIndex = i;
    }
  }

  await trace?.log("hook-variants.selected", `Selected hook variant ${bestIndex} (score ${bestScore}).`, {
    variants: variants.map((v) => ({text: v.text.slice(0, 40), style: v.style, score: v.score})),
    selectedIndex: bestIndex
  });

  return {
    selectedHook: variants[bestIndex].text,
    selectedIndex: bestIndex,
    variants
  };
};
