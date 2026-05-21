/**
 * Holdout Ledger — cumulative value of experiment variants over time.
 *
 * Reads tracked video records (performance-tracker) and groups them by
 * variant (keyed by topicTemplateId for now; can extend to any metadata
 * dimension). Produces a time-series of cumulative heart-share rate with
 * a 95% credible interval band derived from a normal approximation.
 *
 * The heart-share rate blends the signals that actually matter for elder
 * WeChat Video Channel content: bookmark rate + completion rate.
 *   heart_share = 0.6 · bookmark_rate + 0.4 · completion_rate
 *
 * This is explicitly a dashboard data source, not a statistical engine.
 * We surface intervals to communicate *uncertainty*, not to drive go/no-go.
 */

import {loadAllTrackedRecords, type TrackedVideoRecord} from "./performance-tracker";

// ── Types ───────────────────────────────────────────────────

export type VariantKey = string; // e.g. topicTemplateId or visualStyle

export type LedgerPoint = {
  /** ISO date (YYYY-MM-DD) */
  date: string;
  /** Cumulative sample size up to and including this date */
  n: number;
  /** Cumulative mean heart-share rate [0,1] */
  mean: number;
  /** 95% credible interval half-width (normal approximation) */
  ciHalfWidth: number;
};

export type LedgerSeries = {
  variant: VariantKey;
  label: string;
  points: LedgerPoint[];
  totalSamples: number;
  finalMean: number;
};

export type HoldoutSnapshot = {
  experimentId: string;
  experimentName: string;
  dimension: string;
  series: LedgerSeries[];
  delta?: {
    a: VariantKey;
    b: VariantKey;
    absolute: number;
    relative: number;
    /** 1 means heavy A-over-B evidence; -1 means opposite; 0 means overlapping CI. */
    evidence: number;
  };
  lastUpdated: string;
};

// ── Heart-share rate ───────────────────────────────────────

const heartShare = (record: TrackedVideoRecord): number => {
  const perf = record.performance;
  const bookmarkRate = perf.views > 0 ? perf.bookmarks / perf.views : 0;
  const completionRate = perf.completionRate / 100;
  // Clamp both factors to avoid outlier records skewing the mean.
  return 0.6 * Math.min(1, bookmarkRate * 50) + 0.4 * Math.max(0, Math.min(1, completionRate));
};

// ── Incremental mean + variance (Welford) ─────────────────

const welford = (values: number[]): {mean: number; variance: number} => {
  let count = 0;
  let mean = 0;
  let m2 = 0;
  for (const v of values) {
    count += 1;
    const delta = v - mean;
    mean += delta / count;
    m2 += delta * (v - mean);
  }
  return {
    mean: count > 0 ? mean : 0,
    variance: count > 1 ? m2 / (count - 1) : 0
  };
};

/** 95% CI half-width via normal approximation: 1.96 · sqrt(var / n). */
const ciHalfWidth = (variance: number, n: number): number => {
  if (n < 2 || variance <= 0) return 0;
  return 1.96 * Math.sqrt(variance / n);
};

// ── Per-variant time series ────────────────────────────────

const buildSeriesForGroup = (
  variant: VariantKey,
  label: string,
  records: TrackedVideoRecord[]
): LedgerSeries => {
  const sortedByDate = [...records].sort((a, b) =>
    (a.performance.date ?? a.createdAt).localeCompare(b.performance.date ?? b.createdAt)
  );

  const points: LedgerPoint[] = [];
  const heartShares: number[] = [];

  // Group by date so we emit one point per day (each point is cumulative).
  const byDate = new Map<string, TrackedVideoRecord[]>();
  for (const record of sortedByDate) {
    const date = (record.performance.date ?? record.createdAt).slice(0, 10);
    const existing = byDate.get(date) ?? [];
    existing.push(record);
    byDate.set(date, existing);
  }

  const dates = [...byDate.keys()].sort();
  for (const date of dates) {
    const todaysRecords = byDate.get(date) ?? [];
    for (const r of todaysRecords) heartShares.push(heartShare(r));
    const stat = welford(heartShares);
    points.push({
      date,
      n: heartShares.length,
      mean: stat.mean,
      ciHalfWidth: ciHalfWidth(stat.variance, heartShares.length)
    });
  }

  const final = points[points.length - 1];
  return {
    variant,
    label,
    points,
    totalSamples: final?.n ?? 0,
    finalMean: final?.mean ?? 0
  };
};

// ── Entry point ────────────────────────────────────────────

const variantResolvers: Record<string, (r: TrackedVideoRecord) => VariantKey | undefined> = {
  topicTemplateId: (r) => r.metadata.topicTemplateId || undefined,
  visualStyle: (r) => r.metadata.visualStyle || undefined,
  voicePresetId: (r) => r.metadata.voicePresetId || undefined,
  hookType: (r) => r.metadata.hookType || undefined
};

const computeDelta = (series: LedgerSeries[]): HoldoutSnapshot["delta"] => {
  if (series.length < 2) return undefined;
  const sorted = [...series].sort((a, b) => b.totalSamples - a.totalSamples);
  const [a, b] = sorted;
  if (a.totalSamples < 3 || b.totalSamples < 3) return undefined;
  const absolute = a.finalMean - b.finalMean;
  const relative = b.finalMean > 0 ? absolute / b.finalMean : 0;

  // Cheap "evidence" signal: does the CI of the lower variant contain the
  // upper variant's mean? If yes, evidence is weak (0). If upper mean is
  // outside lower's CI, evidence trends toward ±1.
  const aTail = a.points[a.points.length - 1];
  const bTail = b.points[b.points.length - 1];
  const overlap =
    Math.abs(absolute) <= (aTail?.ciHalfWidth ?? 0) + (bTail?.ciHalfWidth ?? 0);
  const evidence = overlap ? 0 : absolute > 0 ? 1 : -1;

  return {a: a.variant, b: b.variant, absolute, relative, evidence};
};

const DIMENSION_LABELS: Record<string, string> = {
  topicTemplateId: "选题模板",
  visualStyle: "视觉风格",
  voicePresetId: "声线",
  hookType: "开场钩"
};

export const computeHoldoutSnapshot = (dimension: string = "topicTemplateId"): HoldoutSnapshot => {
  const tracked = loadAllTrackedRecords();
  const resolver = variantResolvers[dimension] ?? variantResolvers.topicTemplateId;

  const byVariant = new Map<VariantKey, TrackedVideoRecord[]>();
  for (const record of tracked) {
    const key = resolver(record);
    if (!key) continue;
    const bucket = byVariant.get(key) ?? [];
    bucket.push(record);
    byVariant.set(key, bucket);
  }

  const series: LedgerSeries[] = [];
  for (const [variant, records] of byVariant) {
    if (records.length < 2) continue; // skip singleton variants — no meaningful series
    series.push(buildSeriesForGroup(variant, variant, records));
  }

  series.sort((a, b) => b.totalSamples - a.totalSamples);

  return {
    experimentId: `holdout-${dimension}`,
    experimentName: `${DIMENSION_LABELS[dimension] ?? dimension} · Heart-share 累积价值`,
    dimension,
    series,
    delta: computeDelta(series),
    lastUpdated: new Date().toISOString()
  };
};

export const listAvailableDimensions = (): string[] => Object.keys(variantResolvers);
