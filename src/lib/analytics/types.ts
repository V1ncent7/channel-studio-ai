/**
 * Shared types for the analytics diagnostic pipeline.
 *
 * The WeChat retention API returns exactly 6 quintile buckets per video
 * (sec = 0, L/5, 2L/5, 3L/5, 4L/5, L). We attribute each bucket drop
 * to a specific script layer:
 *
 *   B0 → B1 (quintile 1): hook (Scene 1 performance)
 *   B1 → B2 (quintile 2): scene_bridge (Scene 1→Scene 2 handoff)
 *   B2 → B3 (quintile 3): midroll (Scene 3 payoff setup)
 *   B3 → B4 (quintile 4): payoff (Scene 4 climax)
 *   B4 → B5 (quintile 5): cta (Scene 5 / closing)
 *
 * Intentionally bucket-based, not second-based — the API doesn't give us
 * finer granularity. Prior designs promising "specific-second cliff detection"
 * were not supported by the actual data shape.
 */

export type CliffLayer = "hook" | "scene_bridge" | "midroll" | "payoff" | "cta";

export interface RetentionBucket {
  index: 0 | 1 | 2 | 3 | 4 | 5;
  sec: number;
  rate: number;
  /** retention drop from previous bucket (rate_prev - rate_curr), null for index=0 */
  dropFromPrev: number | null;
  /** layer this bucket's drop is attributed to, null for index=0 */
  attributedLayer: CliffLayer | null;
}

export interface SceneAlignment {
  sceneIdx: number;
  startSec: number;
  endSec: number;
  voiceoverPreview: string;
  /** bucket indexes whose [sec, next_sec) window overlaps this scene */
  coveringBuckets: number[];
  /** retention at scene start (linear interp between buckets) */
  retentionStart: number;
  retentionEnd: number;
  /** drop magnitude across the scene */
  drop: number;
}

export type Severity = "critical" | "high" | "medium" | "low";

export interface RootCause {
  severity: Severity;
  layer: CliffLayer;
  evidence: string;
  action: string;
}

export interface BenchmarkDelta {
  completionRateDelta: number;
  firstDropDelta: number;
  shareRateDelta: number;
}

export interface VideoDiagnosis {
  feedId: string;
  title: string;
  publishedAt: string;
  durationSec: number;
  views: number;
  completionRate: number;
  shareRate: number;
  skipRate: number;
  buckets: RetentionBucket[];
  sceneAlignment: SceneAlignment[] | null;
  rootCauses: RootCause[];
  benchmark: BenchmarkDelta;
  /** planFile used for scene alignment, null if no match */
  planFile: string | null;
  matchScore: number;
}

export type PatternDimension = "hook" | "cta" | "topic" | "voice" | "visual" | "pacing" | "title";

export interface Pattern {
  id: string;
  dimension: PatternDimension;
  finding: string;
  topFrequency: number;
  bottomFrequency: number;
  /** topFreq / max(bottomFreq, 0.01) — higher means stronger signal */
  multiplier: number;
  supportingFeedIds: {
    top: string[];
    bottom: string[];
  };
  recommendedAction: string;
}

export type OverlayOperation =
  | "upweight-hook-factor"
  | "downweight-hook-factor"
  | "tier-topic-keyword"
  | "pin-cta-strategy"
  | "ban-bridge-phrase"
  | "force-scene1-template";

export interface OverlayAction {
  id: string;
  operation: OverlayOperation;
  parameters: Record<string, string | number | string[]>;
  sourcePatternId: string;
  status: "proposed" | "applied" | "dismissed";
  rationale: string;
  createdAt: string;
}

export interface AnalyticsSnapshot {
  generatedAt: string;
  sampleSize: number;
  dateRange: {start: string; end: string};
  aggregateFunnel: {
    totalViews: number;
    totalShares: number;
    avgCompletionRate: number;
    avgSkipRate: number;
    avgFirstDrop: number;
    avgRecommendedPct: number;
    avgSharePct: number;
  };
  benchmarks: {
    sTierCompletionRate: number;
    medianViews: number;
  };
  diagnoses: VideoDiagnosis[];
  patterns: Pattern[];
  overlayActions: OverlayAction[];
}
