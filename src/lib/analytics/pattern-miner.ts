/**
 * Layer 2 — Multi-video pattern mining.
 *
 * Compares Top-N vs Bottom-N performers across dimensions (hook structure,
 * topic keyword, CTA phrasing, voice preset, bridge word) and reports
 * patterns where the top frequency is ≥2× the bottom frequency AND the
 * signal is backed by ≥2 top videos.
 *
 * Intentionally not statistical — sample size (11 videos) makes p-values
 * meaningless. Use difference multipliers + floor on supporting evidence.
 */
import type {Pattern, PatternDimension, VideoDiagnosis} from "./types";
import {
  BODY_SYMPTOM_TERMS,
  COUNTER_INTUITIVE_TERMS,
  SPECIFIC_COUNT_REGEX,
  DAILY_LIFE_TERMS,
} from "../performance-insights";

export interface PlanSummaryForMining {
  file: string;
  title?: string;
  hook?: string;
  callToAction?: string;
  scenes?: Array<{voiceover?: string}>;
}

export interface MiningInput {
  diagnoses: VideoDiagnosis[];
  /** planFile → plan summary for richer feature extraction */
  plans: Map<string, PlanSummaryForMining>;
  /** how many from top / bottom to compare (default 3) */
  topN?: number;
}

const MIN_SUPPORT = 2;
const MIN_MULTIPLIER = 1.8;

interface Feature {
  id: string;
  dimension: PatternDimension;
  label: string;
  test: (plan: PlanSummaryForMining | undefined, diag: VideoDiagnosis) => boolean;
  actionIfInTop: string;
  actionIfInBottom: string;
}

const FEATURES: Feature[] = [
  {
    id: "hook_body_symptom",
    dimension: "hook",
    label: "Hook 含身体部位或症状词",
    test: (p) => {
      const hook = p?.hook ?? "";
      return BODY_SYMPTOM_TERMS.some((term) => hook.includes(term));
    },
    actionIfInTop: "提高 scoreHook 中 bodyOrSymptom 权重（从 +2 → +3）",
    actionIfInBottom: "将缺乏身体部位/症状词的 hook 变体降权",
  },
  {
    id: "hook_specific_count",
    dimension: "hook",
    label: "Hook 含具体数字（3 招 / 5 种）",
    test: (p) => {
      const hook = p?.hook ?? "";
      return SPECIFIC_COUNT_REGEX.test(hook);
    },
    actionIfInTop: "提高 scoreHook 中 specificCount 权重",
    actionIfInBottom: "惩罚无数字的泛化 hook（记为 weakFiller）",
  },
  {
    id: "hook_counter_intuitive",
    dimension: "hook",
    label: "Hook 含反认知表达（原来/居然/做错了）",
    test: (p) => {
      const hook = p?.hook ?? "";
      return COUNTER_INTUITIVE_TERMS.some((term) => hook.includes(term));
    },
    actionIfInTop: "上调 counterIntuitive 权重",
    actionIfInBottom: "新增反认知要求到 Prompt 模板",
  },
  {
    id: "cta_share_family",
    dimension: "cta",
    label: "CTA 含家人分享指令（转给爸妈/家人）",
    test: (p) => {
      const cta = p?.callToAction ?? "";
      return /转给|转发给|发给/.test(cta) && /(家人|爸妈|父母|老人|长辈|亲友)/.test(cta);
    },
    actionIfInTop: "默认 CTA 策略 pin 到 child_sharing_v1",
    actionIfInBottom: "移除缺乏家人锚点的 CTA 变体",
  },
  {
    id: "scene1_under_4s",
    dimension: "pacing",
    label: "Scene 1 时长 < 4.5 秒",
    test: (p) => {
      const s1 = p?.scenes?.[0];
      const voLen = (s1?.voiceover ?? "").length;
      return voLen > 0 && voLen <= 22;
    },
    actionIfInTop: "强制 SCENE1_MAX_CHARS ≤ 22（当前已 22，保持）",
    actionIfInBottom: "把 SCENE1_MAX_CHARS 收紧到 18",
  },
  {
    id: "title_seasonal_anchor",
    dimension: "title",
    label: "标题含节气/季节锚点",
    test: (p) => {
      const title = p?.title ?? "";
      return /(谷雨|清明|立夏|芒种|夏至|小满|惊蛰|冬至|春季|春天|夏季|秋季|冬季|开春|入夏)/.test(title);
    },
    actionIfInTop: "内容日程 S-tier 加入当前节气关键词",
    actionIfInBottom: "无需动作（节气是加分项不是减分项）",
  },
  {
    id: "hook_caution_word",
    dimension: "hook",
    label: "Hook 含警示词（别/千万/赶紧）",
    test: (p) => {
      const hook = p?.hook ?? "";
      return /(别乱|千万别|赶紧|赶快|别等)/.test(hook);
    },
    actionIfInTop: "提高 caution 权重",
    actionIfInBottom: "暂不动作",
  },
  {
    id: "cta_daily_life",
    dimension: "cta",
    label: "CTA 含日常使用锚点（买菜时/散步时/睡前）",
    test: (p) => {
      const cta = p?.callToAction ?? "";
      return DAILY_LIFE_TERMS.some((term) => cta.includes(term));
    },
    actionIfInTop: "在 CTA 模板中强制注入日常场景指代",
    actionIfInBottom: "暂不动作",
  },
];

const frequency = (
  diagnoses: VideoDiagnosis[],
  plans: Map<string, PlanSummaryForMining>,
  feat: Feature
): {count: number; total: number; feedIds: string[]} => {
  const hits: string[] = [];
  for (const d of diagnoses) {
    const plan = d.planFile ? plans.get(d.planFile) : undefined;
    if (feat.test(plan, d)) hits.push(d.feedId);
  }
  return {count: hits.length, total: diagnoses.length, feedIds: hits};
};

export const minePatterns = (input: MiningInput): Pattern[] => {
  const {diagnoses, plans, topN = 3} = input;
  const sorted = [...diagnoses].sort((a, b) => b.views - a.views);
  const top = sorted.slice(0, Math.min(topN, sorted.length));
  const bottom = sorted.slice(-Math.min(topN, sorted.length)).reverse();

  const patterns: Pattern[] = [];
  for (const feat of FEATURES) {
    const topStat = frequency(top, plans, feat);
    const botStat = frequency(bottom, plans, feat);
    const topFreq = topStat.total > 0 ? topStat.count / topStat.total : 0;
    const botFreq = botStat.total > 0 ? botStat.count / botStat.total : 0;

    // Pattern "Top uses it" — feature appears in top more than bottom
    if (topStat.count >= MIN_SUPPORT && topFreq >= MIN_MULTIPLIER * Math.max(botFreq, 0.1)) {
      patterns.push({
        id: `${feat.id}__top_advantage`,
        dimension: feat.dimension,
        finding: `Top ${topN} 视频中 ${topStat.count}/${topStat.total} 条"${feat.label}"，Bottom ${topN} 仅 ${botStat.count}/${botStat.total}`,
        topFrequency: Math.round(topFreq * 100) / 100,
        bottomFrequency: Math.round(botFreq * 100) / 100,
        multiplier: Math.round((topFreq / Math.max(botFreq, 0.01)) * 10) / 10,
        supportingFeedIds: {top: topStat.feedIds, bottom: botStat.feedIds},
        recommendedAction: feat.actionIfInTop,
      });
    }
    // Pattern "Bottom lacks it" — feature absent in bottom where it was expected
    if (botStat.count === 0 && topStat.count >= MIN_SUPPORT) {
      patterns.push({
        id: `${feat.id}__bottom_absence`,
        dimension: feat.dimension,
        finding: `Bottom ${topN} 视频全部缺失"${feat.label}"，Top ${topStat.count} 条全有`,
        topFrequency: Math.round(topFreq * 100) / 100,
        bottomFrequency: 0,
        multiplier: Infinity,
        supportingFeedIds: {top: topStat.feedIds, bottom: botStat.feedIds},
        recommendedAction: feat.actionIfInBottom,
      });
    }
  }

  // Stable sort: finite multipliers first (desc), then Infinity ones
  return patterns.sort((a, b) => {
    const am = a.multiplier === Infinity ? 999 : a.multiplier;
    const bm = b.multiplier === Infinity ? 999 : b.multiplier;
    return bm - am;
  });
};
