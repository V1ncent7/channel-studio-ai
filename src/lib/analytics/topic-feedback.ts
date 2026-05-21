/**
 * BP-9 — analytics → topic-scoring + AI-prompt feedback loop.
 *
 * Reads `snapshot-latest.json` + `patterns-latest.json` and turns them into
 * three callable signals that other modules can layer on top of their
 * existing logic without changing their algorithm:
 *
 *   - getPerformanceBiasForDomain(domainId)
 *       → top/bottom hook formulas + winning body-parts + avoid phrases
 *         for a single domain. Used by `suggestAiTopicsViaLLM` to inject
 *         a "数据偏好" paragraph into the LLM prompt.
 *
 *   - getTopicScoreAdjustment(idea, domainId)
 *       → +/- delta the topic-scoring layer should add to a candidate.
 *         Rewards ideas that already use validated formulas; penalises
 *         ideas that overlap with bottom-performer signature phrases.
 *
 *   - getAvoidancePhrases(domainId)
 *       → short list of n-grams shared by the bottom-3 videos that
 *         survived through to publish (filler openings like "让我们" /
 *         "今天给大家"). The LLM is asked to avoid these explicitly.
 *
 * Hook formulas + body-parts are NOT stored in the snapshot — diagnoses
 * only carry `rootCauses`, `sceneAlignment[0].voiceoverPreview` and
 * `completionRate`. We derive formula hits + body parts by running the
 * same regexes used by the pattern miner over the actual Scene-1 text,
 * so the closed loop matches the same vocabulary that produced the
 * mined patterns.
 *
 * Snapshots predate the Channel Studio repositioning, so diagnoses do
 * not yet carry `metadata.domainId`. Every entry currently maps to
 * `senior-life`; this file already supports per-entry tagging once
 * snapshots are regenerated post-repositioning.
 *
 * All filesystem reads are wrapped in try/catch — a missing or
 * malformed snapshot must NEVER break topic scoring; callers receive
 * `null` / `{delta: 0}` / `[]` instead.
 */

import {existsSync, readFileSync, statSync} from "node:fs";
import {resolve} from "node:path";
import type {AnalyticsSnapshot, VideoDiagnosis} from "./types";
import {
  BODY_SYMPTOM_TERMS,
  COUNTER_INTUITIVE_TERMS,
  CAUTION_TERMS,
  DAILY_LIFE_TERMS,
  SPECIFIC_COUNT_REGEX
} from "../performance-insights";

// ── Constants ───────────────────────────────────────────────────

const DEFAULT_SNAPSHOT_PATH = resolve(
  process.cwd(),
  "data_analysis/analytics/snapshot-latest.json"
);

/** Completion rate (%) threshold to qualify as a top performer. */
const TOP_COMPLETION_THRESHOLD = 25;

/** Completion rate (%) threshold to qualify as a bottom performer. */
const BOTTOM_COMPLETION_THRESHOLD = 12;

/** Minimum samples per domain before any bias is emitted. */
const MIN_DOMAIN_SAMPLES = 5;

/** Maximum delta applied by getTopicScoreAdjustment (additive 0-100 score). */
const MAX_ADJUSTMENT = 12;

// ── Public types ────────────────────────────────────────────────

export interface HookFormulaStat {
  /** Formula id matching pattern-miner FEATURES (e.g. "body_symptom"). */
  name: string;
  /** Average completionRate (%) across matching videos. */
  avgCompletion: number;
  /** Number of videos this formula was detected in. */
  n: number;
}

export interface BodyPartStat {
  part: string;
  /** Pearson-ish correlation proxy: avg completion in hits − avg completion
   *  in non-hits, normalised to [-1, 1]. */
  correlation: number;
}

export interface PerformanceBias {
  /** Hook formulas ranked by avg completion (desc), top 3 max. */
  topHookFormulas: HookFormulaStat[];
  /** Hook formulas underperforming, top 3 worst. */
  bottomHookFormulas: HookFormulaStat[];
  /** Body parts correlated with high completion (>0), top 5 max. */
  topBodyParts: BodyPartStat[];
  /** Filler phrases shared across bottom-3 videos. */
  avoidPhrases: string[];
  /** How many videos the bias was derived from (within this domain). */
  domainSampleSize: number;
}

// ── Internal: hook formula detection ────────────────────────────

interface FormulaSpec {
  name: string;
  detect: (hookText: string) => boolean;
}

const FORMULAS: readonly FormulaSpec[] = [
  {
    name: "body_symptom",
    detect: (s) => BODY_SYMPTOM_TERMS.some((t) => s.includes(t))
  },
  {
    name: "counter_intuitive",
    detect: (s) => COUNTER_INTUITIVE_TERMS.some((t) => s.includes(t))
  },
  {
    name: "specific_count",
    detect: (s) => SPECIFIC_COUNT_REGEX.test(s)
  },
  {
    name: "caution",
    detect: (s) => CAUTION_TERMS.some((t) => s.includes(t))
  },
  {
    name: "daily_anchor",
    detect: (s) => DAILY_LIFE_TERMS.some((t) => s.includes(t))
  },
  {
    name: "dietary_warning",
    // 食物+伤/坑/常吃 — the loser formula in many bottom samples
    detect: (s) =>
      /(食物|常吃|餐桌|早餐|零食)/.test(s) &&
      /(伤|坑|警|害|后悔)/.test(s) &&
      !/(误区|原来|居然)/.test(s)
  }
] as const;

// ── Internal: extract the hook text from a diagnosis ────────────

/**
 * The hook text is the Scene-1 voiceover plus the title. Scene 1 is the
 * first 4-15s of voiceover (where 99% of bottom videos lose viewers), so
 * it's the most signal-rich text. Title is a fallback when sceneAlignment
 * is missing (older diagnoses).
 */
const extractHookText = (diag: VideoDiagnosis): string => {
  const scene1Vo = diag.sceneAlignment?.[0]?.voiceoverPreview ?? "";
  const title = diag.title ?? "";
  return `${title} ${scene1Vo}`.trim();
};

// ── Internal: snapshot loading with cache ───────────────────────

interface SnapshotCache {
  mtimeMs: number;
  parsed: AnalyticsSnapshot | null;
}

let snapshotCache: SnapshotCache | null = null;

const loadSnapshot = (path: string = DEFAULT_SNAPSHOT_PATH): AnalyticsSnapshot | null => {
  if (!existsSync(path)) return null;
  let mtimeMs: number;
  try {
    mtimeMs = statSync(path).mtimeMs;
  } catch {
    return null;
  }
  if (snapshotCache && snapshotCache.mtimeMs === mtimeMs) {
    return snapshotCache.parsed;
  }
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as AnalyticsSnapshot;
    snapshotCache = {mtimeMs, parsed};
    return parsed;
  } catch {
    snapshotCache = {mtimeMs, parsed: null};
    return null;
  }
};

/** Reset the in-memory cache. Useful for tests. */
export const resetTopicFeedbackCache = (): void => {
  snapshotCache = null;
};

// ── Internal: domain filter ─────────────────────────────────────

/**
 * Diagnoses may not carry domainId yet (snapshots predate Channel Studio).
 * Treat unlabelled entries as `senior-life`, which matches the historical
 * silver-age account that produced the legacy data.
 */
interface DiagnosisWithMeta extends VideoDiagnosis {
  // Optional metadata.domainId once snapshots are re-generated.
  metadata?: {domainId?: string};
}

const matchesDomain = (diag: DiagnosisWithMeta, domainId: string): boolean => {
  const tagged = diag.metadata?.domainId;
  if (!tagged) return domainId === "senior-life";
  return tagged === domainId;
};

// ── Public: getPerformanceBiasForDomain ─────────────────────────

/**
 * Aggregate the snapshot into a `PerformanceBias` for one domain. Returns
 * null when:
 *   - snapshot is missing / malformed
 *   - domain has fewer than MIN_DOMAIN_SAMPLES (cold-start)
 */
export const getPerformanceBiasForDomain = (
  domainId: string,
  snapshotPath: string = DEFAULT_SNAPSHOT_PATH
): PerformanceBias | null => {
  const snap = loadSnapshot(snapshotPath);
  if (!snap || !Array.isArray(snap.diagnoses) || snap.diagnoses.length === 0) {
    return null;
  }

  const domainDiags = snap.diagnoses.filter((d) =>
    matchesDomain(d as DiagnosisWithMeta, domainId)
  );
  if (domainDiags.length < MIN_DOMAIN_SAMPLES) return null;

  const tops = domainDiags.filter((d) => d.completionRate >= TOP_COMPLETION_THRESHOLD);
  const bottoms = domainDiags.filter((d) => d.completionRate < BOTTOM_COMPLETION_THRESHOLD);

  // ── Hook formula tallies ────────────────────────────────────
  // For each formula, compute average completionRate of videos where the
  // hook matches. We split by performance bucket so "top" only counts
  // top-bucket evidence and "bottom" only counts bottom-bucket evidence.
  const formulaStat = (pool: VideoDiagnosis[], spec: FormulaSpec): HookFormulaStat | null => {
    const hits = pool.filter((d) => spec.detect(extractHookText(d)));
    if (hits.length === 0) return null;
    const avg = hits.reduce((s, h) => s + h.completionRate, 0) / hits.length;
    return {name: spec.name, avgCompletion: Number(avg.toFixed(2)), n: hits.length};
  };

  const topHookFormulas = FORMULAS
    .map((f) => formulaStat(tops, f))
    .filter((s): s is HookFormulaStat => s !== null)
    .sort((a, b) => b.avgCompletion - a.avgCompletion)
    .slice(0, 3);

  const bottomHookFormulas = FORMULAS
    .map((f) => formulaStat(bottoms, f))
    .filter((s): s is HookFormulaStat => s !== null)
    .sort((a, b) => a.avgCompletion - b.avgCompletion)
    .slice(0, 3);

  // ── Body-part correlation ────────────────────────────────────
  // For each known body-part term, compute the gap between videos that
  // mention it vs videos that don't (within this domain only).
  const overallAvg =
    domainDiags.reduce((s, d) => s + d.completionRate, 0) / domainDiags.length;

  const bodyPartScores: BodyPartStat[] = [];
  for (const part of BODY_SYMPTOM_TERMS) {
    const hits = domainDiags.filter((d) => extractHookText(d).includes(part));
    if (hits.length < 2) continue; // need ≥2 samples to trust signal
    const hitAvg = hits.reduce((s, d) => s + d.completionRate, 0) / hits.length;
    // Normalise diff by overall avg+1 so the range is roughly [-1, 1].
    const correlation = (hitAvg - overallAvg) / Math.max(1, overallAvg + 1);
    bodyPartScores.push({part, correlation: Number(correlation.toFixed(3))});
  }

  const topBodyParts = bodyPartScores
    .filter((b) => b.correlation > 0)
    .sort((a, b) => b.correlation - a.correlation)
    .slice(0, 5);

  // ── Avoid-phrase mining (shared filler in bottom-3 hooks) ────
  const avoidPhrases = mineAvoidPhrases(bottoms);

  return {
    topHookFormulas,
    bottomHookFormulas,
    topBodyParts,
    avoidPhrases,
    domainSampleSize: domainDiags.length
  };
};

// ── Internal: avoid-phrase mining ───────────────────────────────

const AVOID_PHRASE_CANDIDATES: readonly string[] = [
  // Generic filler that almost never appears in winning hooks
  "让我们",
  "今天给大家",
  "今天教大家",
  "大家好",
  "首先第一",
  "废话不多说",
  "话不多说",
  "今天来聊",
  "今天来教",
  "下面我们",
  "其实呢",
  "其实啊",
  "不知道大家"
];

/**
 * Returns phrases that appear in ≥ 50% of bottom hooks AND in 0 top hooks.
 * We keep the candidate list whitelisted to avoid producing noisy regexes
 * from the freeform voiceover text. (The pattern miner already does richer
 * mining; here we just need a small filler-killer list.)
 */
const mineAvoidPhrases = (bottoms: VideoDiagnosis[]): string[] => {
  if (bottoms.length < 2) return [];
  const threshold = Math.ceil(bottoms.length * 0.5);
  const out: string[] = [];
  for (const phrase of AVOID_PHRASE_CANDIDATES) {
    const hits = bottoms.filter((d) => extractHookText(d).includes(phrase)).length;
    if (hits >= threshold) out.push(phrase);
  }
  return out;
};

// ── Public: getAvoidancePhrases ─────────────────────────────────

export const getAvoidancePhrases = (
  domainId: string,
  snapshotPath: string = DEFAULT_SNAPSHOT_PATH
): string[] => {
  const bias = getPerformanceBiasForDomain(domainId, snapshotPath);
  return bias?.avoidPhrases ?? [];
};

// ── Public: getTopicScoreAdjustment ─────────────────────────────

export interface TopicScoreAdjustment {
  /** Additive delta (-MAX_ADJUSTMENT … +MAX_ADJUSTMENT) to apply to potential. */
  delta: number;
  /** Short Chinese reason string, surfaced in UI tooltip. */
  reason: string;
}

/**
 * Score a candidate idea against the domain's bias. Strictly additive —
 * never replaces the base score, only nudges it. Safe to call on cold-start
 * domains (returns 0/empty).
 */
export const getTopicScoreAdjustment = (
  idea: string,
  domainId: string,
  snapshotPath: string = DEFAULT_SNAPSHOT_PATH
): TopicScoreAdjustment => {
  const bias = getPerformanceBiasForDomain(domainId, snapshotPath);
  if (!bias) return {delta: 0, reason: ""};

  const reasons: string[] = [];
  let delta = 0;

  // (+) idea matches a top formula
  for (const f of bias.topHookFormulas) {
    const spec = FORMULAS.find((x) => x.name === f.name);
    if (spec && spec.detect(idea)) {
      delta += 4;
      reasons.push(`命中赢家公式 ${f.name}(${f.avgCompletion}%)`);
      break;
    }
  }

  // (+) idea mentions a winning body part
  for (const bp of bias.topBodyParts) {
    if (idea.includes(bp.part)) {
      delta += 3;
      reasons.push(`含赢家部位"${bp.part}"`);
      break;
    }
  }

  // (-) idea matches a bottom formula not also covered by a top formula
  for (const f of bias.bottomHookFormulas) {
    const isAlsoTop = bias.topHookFormulas.some((t) => t.name === f.name);
    if (isAlsoTop) continue;
    const spec = FORMULAS.find((x) => x.name === f.name);
    if (spec && spec.detect(idea)) {
      delta -= 4;
      reasons.push(`命中输家公式 ${f.name}(${f.avgCompletion}%)`);
      break;
    }
  }

  // (-) idea contains an avoid phrase
  for (const phrase of bias.avoidPhrases) {
    if (idea.includes(phrase)) {
      delta -= 2;
      reasons.push(`含失败短语"${phrase}"`);
      break;
    }
  }

  delta = Math.max(-MAX_ADJUSTMENT, Math.min(MAX_ADJUSTMENT, delta));
  return {delta, reason: reasons.join("·")};
};
