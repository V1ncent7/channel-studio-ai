/**
 * Layer 3 — Translate mined patterns into pipeline-consumable overlay actions.
 *
 * An overlay is a JSON artifact that the generation pipeline reads at
 * startup to adjust scoring weights, topic tiers, CTA defaults, and bridge
 * phrase rules WITHOUT code changes. This keeps the feedback loop tight
 * while preserving human review (default status: "proposed").
 */
import type {OverlayAction, OverlayOperation, Pattern} from "./types";

const now = (): string => new Date().toISOString();

interface FeatureToAction {
  match: (p: Pattern) => boolean;
  build: (p: Pattern) => {operation: OverlayOperation; parameters: Record<string, string | number | string[]>; rationale: string};
}

const FEATURE_MAPPINGS: FeatureToAction[] = [
  {
    match: (p) => p.id.startsWith("hook_body_symptom"),
    build: (p) => ({
      operation: "upweight-hook-factor",
      parameters: {factor: "bodyOrSymptom", delta: p.multiplier >= 3 ? 2 : 1},
      rationale: `Top 视频 ${Math.round(p.topFrequency * 100)}% 使用身体部位词，Bottom 仅 ${Math.round(p.bottomFrequency * 100)}%`,
    }),
  },
  {
    match: (p) => p.id.startsWith("hook_specific_count"),
    build: (p) => ({
      operation: "upweight-hook-factor",
      parameters: {factor: "specificCount", delta: 1},
      rationale: `Top 视频 hook 含具体数字频率 ${p.multiplier}× 于 Bottom`,
    }),
  },
  {
    match: (p) => p.id.startsWith("hook_counter_intuitive"),
    build: (p) => ({
      operation: "upweight-hook-factor",
      parameters: {factor: "counterIntuitive", delta: 1},
      rationale: `反认知表达在 Top 视频中强相关（${p.supportingFeedIds.top.length} 条）`,
    }),
  },
  {
    match: (p) => p.id.startsWith("hook_caution_word"),
    build: (p) => ({
      operation: "upweight-hook-factor",
      parameters: {factor: "caution", delta: 1},
      rationale: "警示词在 Top 视频中有显著加成",
    }),
  },
  {
    match: (p) => p.id.startsWith("cta_share_family"),
    build: (p) => ({
      operation: "pin-cta-strategy",
      parameters: {strategyId: "child_sharing_v1", audience: "child"},
      rationale: `Top 视频 CTA 全部含"转给家人"句式（${p.supportingFeedIds.top.length} 条证据）`,
    }),
  },
  {
    match: (p) => p.id.startsWith("cta_daily_life"),
    build: (p) => ({
      operation: "pin-cta-strategy",
      parameters: {strategyId: "daily_anchor_hint"},
      rationale: "日常生活锚点在 Top CTA 中高频出现",
    }),
  },
  {
    match: (p) => p.id.startsWith("scene1_under_4s"),
    build: () => ({
      operation: "force-scene1-template",
      parameters: {maxChars: 22},
      rationale: "Scene 1 ≤ 22 字在 Top 视频中100%成立",
    }),
  },
  {
    match: (p) => p.id.startsWith("title_seasonal_anchor"),
    build: (p) => ({
      operation: "tier-topic-keyword",
      parameters: {
        tier: "S",
        keywords: ["谷雨", "清明", "立夏", "春季", "春天"].filter(() =>
          p.supportingFeedIds.top.length > 0
        ),
      },
      rationale: "节气锚点标题普遍进入 Top",
    }),
  },
];

export const generateOverlayActions = (patterns: Pattern[]): OverlayAction[] => {
  const actions: OverlayAction[] = [];
  let seq = 0;
  for (const p of patterns) {
    const mapping = FEATURE_MAPPINGS.find((m) => m.match(p));
    if (!mapping) continue;
    const built = mapping.build(p);
    actions.push({
      id: `action_${++seq}_${p.id}`,
      operation: built.operation,
      parameters: built.parameters,
      sourcePatternId: p.id,
      status: "proposed",
      rationale: built.rationale,
      createdAt: now(),
    });
  }
  // Dedupe by (operation, parameters.factor || strategyId) — keep first (highest multiplier)
  const seen = new Set<string>();
  return actions.filter((a) => {
    const key = `${a.operation}|${a.parameters.factor ?? a.parameters.strategyId ?? a.parameters.tier ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};
