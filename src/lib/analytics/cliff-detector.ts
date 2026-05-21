/**
 * Layer 1 — Per-video diagnosis.
 *
 * Takes a `DeepDetail` record (retention buckets + baseline stats) and an
 * optional matched plan, produces a `VideoDiagnosis` with:
 *   - bucket-level drop attribution (which script layer bled viewers)
 *   - scene alignment (which scene overlapped each bucket)
 *   - ranked root causes with severity + concrete action
 *   - benchmark deltas vs S-tier median
 *
 * Attribution rule is deliberately simple because the API only gives us
 * 6 quintile buckets — complex interpolation would be false precision.
 */
import type {
  BenchmarkDelta,
  CliffLayer,
  RetentionBucket,
  RootCause,
  SceneAlignment,
  Severity,
  VideoDiagnosis,
} from "./types";

export interface RetentionPoint {
  sec: number;
  rate: number;
}

export interface DeepRecord {
  feedId: string;
  title: string;
  publishedAt: string;
  durationSec: number;
  baseline: {
    views?: number;
    completionRate?: number;
    skipRate?: number;
    shares?: number;
    [k: string]: number | undefined;
  };
  retention: {items: RetentionPoint[]; videoLen: number; maxLostRateSec: number} | null;
}

export interface PlanSummary {
  file: string;
  title?: string;
  hook?: string;
  scenes: Array<{
    id?: string;
    title?: string;
    voiceover?: string;
    durationInSeconds?: number;
    actualAudioDurationInSeconds?: number;
  }>;
}

export interface Baselines {
  sTierCompletionRate: number;
  medianShareRate: number;
  /** first-drop target (lower = better); anything above this is "bleeding" */
  firstDropCritical: number;
}

const BUCKET_LAYER: Record<number, CliffLayer> = {
  1: "hook",
  2: "scene_bridge",
  3: "midroll",
  4: "payoff",
  5: "cta",
};

/** Drop thresholds by bucket. Exceeding these flags a root cause. */
const BUCKET_DROP_THRESHOLD: Record<CliffLayer, {critical: number; high: number}> = {
  hook: {critical: 0.85, high: 0.75},
  scene_bridge: {critical: 0.4, high: 0.25},
  midroll: {critical: 0.35, high: 0.2},
  payoff: {critical: 0.3, high: 0.15},
  cta: {critical: 0.5, high: 0.3},
};

export const buildRetentionBuckets = (
  items: RetentionPoint[]
): RetentionBucket[] => {
  return items.map((item, i) => {
    const prev = i === 0 ? null : items[i - 1];
    const dropFromPrev = prev ? prev.rate - item.rate : null;
    const layer = i === 0 ? null : (BUCKET_LAYER[i] ?? null);
    return {
      index: Math.min(i, 5) as 0 | 1 | 2 | 3 | 4 | 5,
      sec: item.sec,
      rate: item.rate,
      dropFromPrev,
      attributedLayer: layer,
    };
  });
};

/**
 * Linear-interpolate retention at an arbitrary second between known buckets.
 * Used for scene-level attribution.
 */
const interpolateRetention = (buckets: RetentionBucket[], sec: number): number => {
  if (buckets.length === 0) return 0;
  if (sec <= buckets[0].sec) return buckets[0].rate;
  if (sec >= buckets[buckets.length - 1].sec) return buckets[buckets.length - 1].rate;
  for (let i = 1; i < buckets.length; i++) {
    const a = buckets[i - 1];
    const b = buckets[i];
    if (sec <= b.sec) {
      const span = b.sec - a.sec || 1;
      const t = (sec - a.sec) / span;
      return a.rate + (b.rate - a.rate) * t;
    }
  }
  return buckets[buckets.length - 1].rate;
};

export const buildSceneAlignment = (
  buckets: RetentionBucket[],
  plan: PlanSummary | null,
  videoLen: number
): SceneAlignment[] | null => {
  if (!plan || !Array.isArray(plan.scenes) || plan.scenes.length === 0) return null;

  // Cumulative timeline from scene durations
  let cursor = 0;
  const timelines = plan.scenes.map((scene, idx) => {
    const dur = scene.actualAudioDurationInSeconds ?? scene.durationInSeconds ?? 0;
    const start = cursor;
    const end = cursor + dur;
    cursor = end;
    return {idx, start, end, voiceover: (scene.voiceover ?? "").trim()};
  });

  // Scale timeline to actual videoLen (plans drift from rendered length by ~5%)
  const planTotal = timelines[timelines.length - 1]?.end ?? videoLen;
  const scale = planTotal > 0 ? videoLen / planTotal : 1;

  return timelines.map((t) => {
    const startSec = t.start * scale;
    const endSec = t.end * scale;
    const retentionStart = interpolateRetention(buckets, startSec);
    const retentionEnd = interpolateRetention(buckets, endSec);
    const coveringBuckets = buckets
      .filter((b) => b.sec >= startSec && b.sec < endSec)
      .map((b) => b.index);
    return {
      sceneIdx: t.idx,
      startSec: Math.round(startSec * 10) / 10,
      endSec: Math.round(endSec * 10) / 10,
      voiceoverPreview: t.voiceover.slice(0, 40),
      coveringBuckets,
      retentionStart: Math.round(retentionStart * 1000) / 1000,
      retentionEnd: Math.round(retentionEnd * 1000) / 1000,
      drop: Math.round((retentionStart - retentionEnd) * 1000) / 1000,
    };
  });
};

const dropToSeverity = (layer: CliffLayer, drop: number): Severity | null => {
  const t = BUCKET_DROP_THRESHOLD[layer];
  if (drop >= t.critical) return "critical";
  if (drop >= t.high) return "high";
  if (drop >= t.high * 0.6) return "medium";
  return null;
};

const actionFor = (layer: CliffLayer, drop: number, scene?: SceneAlignment): string => {
  const pct = Math.round(drop * 100);
  const preview = scene?.voiceoverPreview ? `（场景 ${scene.sceneIdx + 1}："${scene.voiceoverPreview}..."）` : "";
  switch (layer) {
    case "hook":
      return `第一桶流失 ${pct}%：改写 Scene 1 首句为"身体部位+数字+反认知"模板${preview}`;
    case "scene_bridge":
      return `Scene 1→2 过渡流失 ${pct}%：在 Scene 2 开头加气势衔接词（但是/问题来了/关键在这里）${preview}`;
    case "midroll":
      return `中段 ${pct}% 流失：检查第 3 场是否铺垫过长，考虑加入"第二个"连接或悬念埋点${preview}`;
    case "payoff":
      return `高潮段 ${pct}% 流失：结论承诺兑现不够，增强"具体数字/对照式"收尾${preview}`;
    case "cta":
      return `尾段 CTA ${pct}% 流失：把 CTA 前置到 payoff 之前，尾部留一句情感锚（"转给家人"）${preview}`;
  }
};

export const deriveRootCauses = (
  buckets: RetentionBucket[],
  alignment: SceneAlignment[] | null
): RootCause[] => {
  const causes: RootCause[] = [];
  for (const b of buckets) {
    if (!b.attributedLayer || b.dropFromPrev === null) continue;
    const sev = dropToSeverity(b.attributedLayer, b.dropFromPrev);
    if (!sev) continue;
    // Hook failures blame Scene 0 directly (even though the bucket second
    // may land inside Scene 2's window — the drop *started* in the hook).
    // Other layers use scene overlap.
    const sceneMatch =
      b.attributedLayer === "hook"
        ? alignment?.[0]
        : alignment?.find((s) => s.coveringBuckets.includes(b.index));
    causes.push({
      severity: sev,
      layer: b.attributedLayer,
      evidence: `桶 ${b.index}（${Math.round(b.sec)}s）留存从 ${(buckets[b.index - 1]?.rate ?? 1).toFixed(2)} 降到 ${b.rate.toFixed(2)}，单桶流失 ${(b.dropFromPrev * 100).toFixed(0)}%`,
      action: actionFor(b.attributedLayer, b.dropFromPrev, sceneMatch),
    });
  }
  return causes.sort((a, b) => severityRank(b.severity) - severityRank(a.severity));
};

const severityRank = (s: Severity): number => ({critical: 3, high: 2, medium: 1, low: 0}[s]);

export const computeBenchmarkDelta = (
  video: DeepRecord,
  sourceShare: {sharePct: number},
  baselines: Baselines
): BenchmarkDelta => {
  const completion = video.baseline.completionRate ?? 0;
  const buckets = video.retention ? buildRetentionBuckets(video.retention.items) : [];
  const firstDropPct = buckets.length >= 2 ? (1 - buckets[1].rate) * 100 : 0;
  return {
    completionRateDelta: Math.round((completion - baselines.sTierCompletionRate) * 100) / 100,
    firstDropDelta: Math.round((firstDropPct - baselines.firstDropCritical) * 100) / 100,
    shareRateDelta: Math.round((sourceShare.sharePct - baselines.medianShareRate) * 100) / 100,
  };
};

export interface DiagnoseInput {
  video: DeepRecord;
  plan: PlanSummary | null;
  planFile: string | null;
  matchScore: number;
  sourceShare: {sharePct: number};
  baselines: Baselines;
}

export const diagnoseVideo = (input: DiagnoseInput): VideoDiagnosis => {
  const {video, plan, planFile, matchScore, sourceShare, baselines} = input;
  const items = video.retention?.items ?? [];
  const buckets = buildRetentionBuckets(items);
  const alignment = buildSceneAlignment(buckets, plan, video.retention?.videoLen ?? video.durationSec);
  const rootCauses = deriveRootCauses(buckets, alignment);
  const benchmark = computeBenchmarkDelta(video, sourceShare, baselines);

  return {
    feedId: video.feedId,
    title: video.title,
    publishedAt: video.publishedAt,
    durationSec: video.durationSec,
    views: video.baseline.views ?? 0,
    completionRate: video.baseline.completionRate ?? 0,
    shareRate: sourceShare.sharePct,
    skipRate: video.baseline.skipRate ?? 0,
    buckets,
    sceneAlignment: alignment,
    rootCauses,
    benchmark,
    planFile,
    matchScore,
  };
};
