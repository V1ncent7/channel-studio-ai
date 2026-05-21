/**
 * Topic Potential Scoring — rank trend candidates by predicted conversion.
 *
 * Score = 0.35 · pain-point intensity
 *       + 0.25 · seasonal fit (solar-term calendar match)
 *       + 0.20 · historical similar-topic performance (from performance-tracker)
 *       + 0.15 · novelty (how different from recently produced jobs)
 *       + 0.05 · compliance (keyword-level scan)
 *
 * All factors are normalized to [0, 1] before weighting. Output `potential`
 * is 0-100. Every trend also carries a `factors` breakdown and a short
 * Chinese `reasoning` string so the operator sees WHY a topic ranked high.
 */

import {existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync} from "node:fs";
import path from "node:path";
import {getUpcomingEvents} from "./solar-term-calendar";
import {loadAllTrackedRecords} from "./performance-tracker";
import type {TrendEntry} from "./trending-monitor";
import {getTopicScoreAdjustment} from "./analytics/topic-feedback";

// ── Types ───────────────────────────────────────────────────

export type TopicFactors = {
  painPoint: number;
  seasonal: number;
  historical: number;
  novelty: number;
  compliance: number;
};

export type ScoredTopic = TrendEntry & {
  potential: number;
  factors: TopicFactors;
  reasoning: string;
  /** Additive bonus/penalty from BP-9 analytics feedback (only when
   *  domain has ≥10 published samples). Already baked into `potential`;
   *  exposed separately so the UI can show "+5 from analytics" tooltips. */
  analyticsAdjustment?: {delta: number; reason: string};
};

export type TopicDecision = {
  id: string;
  trendId: string;
  title: string;
  decision: "adopt" | "reject" | "edit";
  editedIdea?: string;
  decidedAt: string;
  potential: number;
};

// ── Pain-point keyword bank (weighted) ──────────────────────

const PAIN_KEYWORDS: Array<{kw: RegExp; weight: number}> = [
  {kw: /失眠|睡不着|睡眠|早醒/, weight: 0.9},
  {kw: /疼|痛|酸|麻/, weight: 0.9},
  {kw: /血压|心脏|心血管|脑梗/, weight: 0.95},
  {kw: /血糖|糖尿病|胰岛素/, weight: 0.85},
  {kw: /关节|腰|膝|骨/, weight: 0.8},
  {kw: /便秘|腹泻|肠胃|脾胃/, weight: 0.75},
  {kw: /过敏|皮肤|瘙痒/, weight: 0.7},
  {kw: /防摔|跌倒|防滑/, weight: 0.9},
  {kw: /防诈|骗|受骗/, weight: 0.8},
  {kw: /情绪|抑郁|孤独/, weight: 0.75},
  {kw: /记忆|健忘|认知/, weight: 0.85}
];

const computePainPointScore = (trend: TrendEntry): number => {
  const text = `${trend.title} ${trend.suggestedVideoIdea} ${trend.keywords.join(" ")}`;
  let maxHit = 0;
  for (const {kw, weight} of PAIN_KEYWORDS) {
    if (kw.test(text)) maxHit = Math.max(maxHit, weight);
  }
  return maxHit;
};

// ── Seasonal fit (via solar-term calendar) ─────────────────

const computeSeasonalScore = (trend: TrendEntry): number => {
  const upcoming = getUpcomingEvents(4); // next ~40 days of events
  if (upcoming.length === 0) return 0.3;
  const text = `${trend.title} ${trend.suggestedVideoIdea} ${trend.keywords.join(" ")}`;

  let best = 0;
  for (const event of upcoming) {
    const keywordHits = event.healthKeywords.filter((k) => text.includes(k)).length;
    if (keywordHits === 0) continue;
    // Closer events score higher. Within 7 days → 1.0; within 30 days → 0.7; beyond → 0.4.
    const proximity =
      event.daysUntil <= 7 ? 1 : event.daysUntil <= 30 ? 0.7 : 0.4;
    const coverage = Math.min(1, keywordHits / 2);
    best = Math.max(best, proximity * coverage);
  }
  return best;
};

// ── Historical performance (from performance-tracker) ──────

const computeHistoricalScore = (trend: TrendEntry): number => {
  const tracked = loadAllTrackedRecords();
  if (tracked.length < 3) return 0.5; // neutral when we have no signal

  const text = `${trend.title} ${trend.keywords.join(" ")}`;
  const similar = tracked.filter((r) => {
    return r.metadata.topic && (
      text.includes(r.metadata.topic) ||
      r.performance.title.split("").some((ch) => text.includes(ch) && ch.length > 0)
    );
  });

  if (similar.length === 0) return 0.5;

  // Bookmark + completion rate are the elder-audience conversion signals.
  const bookmarkRates = similar
    .map((r) => (r.performance.views > 0 ? r.performance.bookmarks / r.performance.views : 0))
    .filter((r) => r > 0);
  const completionRates = similar
    .map((r) => r.performance.completionRate / 100)
    .filter((r) => r > 0);

  if (bookmarkRates.length === 0 && completionRates.length === 0) return 0.5;

  const avgBookmark = bookmarkRates.length === 0
    ? 0
    : bookmarkRates.reduce((a, b) => a + b, 0) / bookmarkRates.length;
  const avgCompletion = completionRates.length === 0
    ? 0.5
    : completionRates.reduce((a, b) => a + b, 0) / completionRates.length;

  // Bookmark rate ~2% is strong for elder content; rescale so 3% → 1.0.
  const bookmarkNorm = Math.min(1, avgBookmark / 0.03);
  return Math.min(1, 0.6 * bookmarkNorm + 0.4 * avgCompletion);
};

// ── Novelty (inverse of recent-production overlap) ─────────

const JOBS_INDEX = path.resolve("out", "jobs");

const collectRecentJobTopics = (limit = 30): string[] => {
  if (!existsSync(JOBS_INDEX)) return [];
  try {
    const entries: Array<{createdAt: string; topic: string}> = [];
    const dirs = readFileSync(path.resolve("out", "ui-jobs-cache.json"), "utf-8");
    const parsed = JSON.parse(dirs) as Array<{createdAt: string; request?: {idea?: string}}>;
    for (const job of parsed) {
      if (job.request?.idea) entries.push({createdAt: job.createdAt, topic: job.request.idea});
    }
    return entries
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((e) => e.topic);
  } catch {
    return [];
  }
};

const jaccardTokens = (a: string, b: string): number => {
  const tokenize = (s: string): Set<string> => {
    const set = new Set<string>();
    // Chinese bigrams + latin word tokens
    const clean = s.replace(/[\s，。！？、,.!?'"（）()]/g, "");
    for (let i = 0; i < clean.length - 1; i += 1) {
      set.add(clean.slice(i, i + 2));
    }
    return set;
  };
  const sa = tokenize(a);
  const sb = tokenize(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let intersect = 0;
  for (const t of sa) if (sb.has(t)) intersect += 1;
  return intersect / (sa.size + sb.size - intersect);
};

const computeNoveltyScore = (trend: TrendEntry): number => {
  const recent = collectRecentJobTopics();
  if (recent.length === 0) return 0.9; // treat empty history as high novelty
  const text = `${trend.title} ${trend.suggestedVideoIdea}`;
  let maxOverlap = 0;
  for (const prior of recent) {
    maxOverlap = Math.max(maxOverlap, jaccardTokens(text, prior));
  }
  return Math.max(0, 1 - maxOverlap);
};

// ── Compliance (keyword-level scan; lighter than full plan check) ──

const HARD_VIOLATION_PATTERNS = [
  /根治|痊愈|100%|完全治愈/,
  /神医|秘方|偏方/,
  /代替药物|无需吃药|停药/,
  /某某医院|某某医生 推荐/
];

const computeComplianceScore = (trend: TrendEntry): number => {
  const text = `${trend.title} ${trend.suggestedVideoIdea} ${trend.keywords.join(" ")}`;
  for (const pattern of HARD_VIOLATION_PATTERNS) {
    if (pattern.test(text)) return 0.1;
  }
  return 1.0;
};

// ── Scoring ─────────────────────────────────────────────────

const WEIGHTS = {
  painPoint: 0.35,
  seasonal: 0.25,
  historical: 0.20,
  novelty: 0.15,
  compliance: 0.05
} as const;

const buildReasoning = (factors: TopicFactors): string => {
  const bits: string[] = [];
  if (factors.painPoint >= 0.8) bits.push("强痛点");
  else if (factors.painPoint >= 0.5) bits.push("中等痛点");
  if (factors.seasonal >= 0.7) bits.push("时令贴合");
  else if (factors.seasonal <= 0.3) bits.push("非时令");
  if (factors.historical >= 0.7) bits.push("同类转化优");
  else if (factors.historical <= 0.3) bits.push("同类表现弱");
  if (factors.novelty >= 0.8) bits.push("新颖");
  else if (factors.novelty <= 0.3) bits.push("与近期重复");
  if (factors.compliance < 0.5) bits.push("合规风险");
  return bits.join("·") || "常规候选";
};

// ── BP-9: analytics-driven score adjustment ──────────────────────
//
// Only layered on top of the existing weighted score (never replaces
// it). Gated on `capabilities.publishedSampleCount >= 10` per domain —
// cold-start domains don't have enough data for the bias to be trusted.
// Lookup is best-effort: any error or missing capability silently
// disables the bonus.

const isAnalyticsBiasEligible = (domainId: string | undefined): domainId is string => {
  if (!domainId) return false;
  try {
    // Lazy require — avoids a circular import at module boot. The
    // domain registry is small; subsequent calls hit Node's module
    // cache.
    /* eslint-disable @typescript-eslint/no-require-imports */
    require("../domains/bootstrap");
    const {hasDomain, resolveDomainProfile} = require("../domains") as typeof import("../domains");
    if (!hasDomain(domainId)) return false;
    const profile = resolveDomainProfile(domainId);
    const samples = profile.capabilities?.publishedSampleCount ?? 0;
    return samples >= 10;
  } catch {
    return false;
  }
};

const applyAnalyticsAdjustment = (scored: ScoredTopic, domainId?: string): ScoredTopic => {
  if (!isAnalyticsBiasEligible(domainId)) return scored;
  let adjustment: {delta: number; reason: string};
  try {
    const text = `${scored.title} ${scored.suggestedVideoIdea}`;
    adjustment = getTopicScoreAdjustment(text, domainId);
  } catch {
    return scored;
  }
  if (adjustment.delta === 0) return scored;
  return {
    ...scored,
    potential: Math.max(0, Math.min(100, scored.potential + adjustment.delta)),
    reasoning: adjustment.reason
      ? `${scored.reasoning}·数据偏好(${adjustment.delta > 0 ? "+" : ""}${adjustment.delta})`
      : scored.reasoning,
    analyticsAdjustment: adjustment
  };
};

export const scoreTopic = (trend: TrendEntry, domainId?: string): ScoredTopic => {
  const factors: TopicFactors = {
    painPoint: computePainPointScore(trend),
    seasonal: computeSeasonalScore(trend),
    historical: computeHistoricalScore(trend),
    novelty: computeNoveltyScore(trend),
    compliance: computeComplianceScore(trend)
  };

  const weighted =
    factors.painPoint * WEIGHTS.painPoint +
    factors.seasonal * WEIGHTS.seasonal +
    factors.historical * WEIGHTS.historical +
    factors.novelty * WEIGHTS.novelty +
    factors.compliance * WEIGHTS.compliance;

  const base: ScoredTopic = {
    ...trend,
    potential: Math.round(weighted * 100),
    factors,
    reasoning: buildReasoning(factors)
  };

  return applyAnalyticsAdjustment(base, domainId);
};

export const scoreTopics = (trends: TrendEntry[], domainId?: string): ScoredTopic[] => {
  return trends
    .map((t) => scoreTopic(t, domainId))
    .sort((a, b) => b.potential - a.potential);
};

// ── Decision log (append-only JSONL) ──────────────────────

const DECISIONS_FILE = path.resolve("out", "topic-decisions.jsonl");

const ensureOut = (): void => {
  const dir = path.dirname(DECISIONS_FILE);
  if (!existsSync(dir)) mkdirSync(dir, {recursive: true});
};

export const recordTopicDecision = (decision: Omit<TopicDecision, "id" | "decidedAt">): TopicDecision => {
  ensureOut();
  const full: TopicDecision = {
    ...decision,
    id: `td-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    decidedAt: new Date().toISOString()
  };
  appendFileSync(DECISIONS_FILE, `${JSON.stringify(full)}\n`, "utf-8");
  return full;
};

export const loadTopicDecisions = (limit = 200): TopicDecision[] => {
  if (!existsSync(DECISIONS_FILE)) return [];
  try {
    const raw = readFileSync(DECISIONS_FILE, "utf-8");
    const lines = raw.split("\n").filter((l) => l.trim().length > 0);
    const parsed = lines
      .map((line) => {
        try {
          return JSON.parse(line) as TopicDecision;
        } catch {
          return null;
        }
      })
      .filter((d): d is TopicDecision => d !== null);
    return parsed.slice(-limit).reverse();
  } catch {
    return [];
  }
};

/** Set of trendIds that have been rejected — keeps the funnel clean. */
export const loadRejectedTrendIds = (): Set<string> => {
  const decisions = loadTopicDecisions(500);
  return new Set(decisions.filter((d) => d.decision === "reject").map((d) => d.trendId));
};
