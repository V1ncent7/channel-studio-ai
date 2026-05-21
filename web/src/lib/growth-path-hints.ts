/**
 * BP-12 / M3+ Tier-2 sample-input flow — growth-path hint generator.
 *
 * Tier-2 domains (retirement-life / mobile-tutor / anti-scam) start in
 * `cold-start` tier with 0-9 published samples. To graduate to
 * `warming-up` they need 10+ samples; to `production` 30+. The journey
 * is mostly manual: operator inputs ideas → generates → reviews →
 * publishes → publishedSampleCount auto-increments via the analytics
 * cron.
 *
 * This module produces **stage-appropriate UI copy** so the operator
 * sees a clear next-action regardless of which tier they're in. It is
 * a pure data → string mapping — no DOM, no fetching. Components
 * (Compose, Kanban empty-state, DomainSelector) import the relevant
 * helper and render the string.
 *
 * Why this lives in `web/src/lib/` and not in a component:
 *   The same hint appears in three places (Compose placeholder, Kanban
 *   empty-state banner, DomainSelector chip tooltip). Centralising
 *   keeps the copy consistent — QA can iterate the wording in one file.
 *
 * Why we don't fetch from the backend:
 *   Pure presentation logic. The thresholds (10 / 30) match the
 *   `growthTier` enum in `src/domains/types.ts` and would need a
 *   coordinated backend+frontend update if changed — keeping them in
 *   sync via shared TypeScript const is fine for now.
 */

import type {ClientDomainInfo} from "../types/api";

export type GrowthTier = "cold-start" | "warming-up" | "production";

export const GROWTH_THRESHOLDS = {
  warmingUpAt: 10,
  productionAt: 30
} as const;

export interface GrowthPathHint {
  /** Current tier — drives chip color + content variant. */
  tier: GrowthTier;
  /** Current published sample count. */
  current: number;
  /** Samples remaining until next tier. Null when already at production. */
  remaining: number | null;
  /** Short label (≤ 4 chars) for the chip. */
  shortLabel: string;
  /** Single-sentence Chinese explanation (≤ 30 chars) for tooltip. */
  shortExplain: string;
  /** Multi-line guidance for empty-state / onboarding banner. */
  longGuidance: string;
  /** Whether AI suggest is plausibly usable (frontend gates it). */
  aiSuggestUsable: boolean;
  /** Whether analytics dashboard is meaningful (has data to show). */
  analyticsMeaningful: boolean;
}

/**
 * Derive a complete hint from a backend `ClientDomainInfo`. Falls back
 * to "cold-start / 0 samples" if the domain didn't surface
 * `publishedSampleCount` (i.e. the analytics cron hasn't run for it
 * yet, or it's a brand-new domain).
 */
export const getGrowthHint = (info: ClientDomainInfo | undefined): GrowthPathHint => {
  const current = info?.capabilities?.publishedSampleCount ?? 0;
  const tier: GrowthTier =
    info?.capabilities?.growthTier ??
    (current >= GROWTH_THRESHOLDS.productionAt
      ? "production"
      : current >= GROWTH_THRESHOLDS.warmingUpAt
        ? "warming-up"
        : "cold-start");

  switch (tier) {
    case "cold-start": {
      const remaining = GROWTH_THRESHOLDS.warmingUpAt - current;
      return {
        tier,
        current,
        remaining,
        shortLabel: "冷启动",
        shortExplain: `还需 ${remaining} 条样本开启预热`,
        longGuidance: [
          `本域处于冷启动期（${current}/${GROWTH_THRESHOLDS.warmingUpAt} 样本）。`,
          "样本量不足时 AI 建议会偏机械，建议先手工输入主题。",
          "每发布一条视频，样本计数 +1；累积到 10 条后自动进入预热期，AI 建议会开放使用。"
        ].join("\n"),
        aiSuggestUsable: false,
        analyticsMeaningful: false
      };
    }
    case "warming-up": {
      const remaining = GROWTH_THRESHOLDS.productionAt - current;
      return {
        tier,
        current,
        remaining,
        shortLabel: "预热中",
        shortExplain: `AI 建议可用 · 距生产期还需 ${remaining} 条`,
        longGuidance: [
          `本域已进入预热期（${current}/${GROWTH_THRESHOLDS.productionAt} 样本）。`,
          "AI 建议已开放，但 fallback 规则为主——产出受样本影响较大。",
          "继续累积到 30 条样本后进入生产期，AI 学习闭环完整开启，分析回路开始反哺选题。"
        ].join("\n"),
        aiSuggestUsable: true,
        analyticsMeaningful: false
      };
    }
    case "production": {
      return {
        tier,
        current,
        remaining: null,
        shortLabel: "生产中",
        shortExplain: `${current} 样本 · 全功能`,
        longGuidance: [
          `本域已进入生产期（${current} 样本，已满足 ${GROWTH_THRESHOLDS.productionAt}+ 阈值）。`,
          "AI 建议 + 数据回炉 + 分析看板全开。",
          "继续累积样本会进一步提升 AI 建议精度（基于真实完播率分布微调 prompt）。"
        ].join("\n"),
        aiSuggestUsable: true,
        analyticsMeaningful: true
      };
    }
  }
};

/**
 * Convenience — get the Compose placeholder text variant for a domain.
 * Cold-start domains see explicit "手工累积样本" framing; production
 * domains see the standard "输入主题…" prompt.
 */
export const getComposePlaceholder = (
  info: ClientDomainInfo | undefined,
  defaultPlaceholder: string
): string => {
  if (!info) return defaultPlaceholder;
  const hint = getGrowthHint(info);
  if (hint.tier === "cold-start") {
    return `${defaultPlaceholder}（冷启动期 · ${hint.current}/${GROWTH_THRESHOLDS.warmingUpAt} 样本）`;
  }
  return defaultPlaceholder;
};

/**
 * Convenience — get the empty-state banner for an empty Kanban column.
 * Returns null when no hint is needed (production domain on a quiet day).
 */
export const getKanbanEmptyHint = (
  info: ClientDomainInfo | undefined
): string | null => {
  if (!info) return null;
  const hint = getGrowthHint(info);
  if (hint.tier === "production") return null;
  return hint.longGuidance;
};
