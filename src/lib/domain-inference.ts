/**
 * Domain inference — given a user idea, score each installed domain on how
 * well it matches the topic's vocabulary, then return the best match.
 *
 * Signals used (in order of weight):
 *   1. Topic-template `seedKeywords` — hand-curated per-domain vocabulary
 *   2. Domain `hookDictionary.dailyLifeTerms` — daily-life scenario nouns
 *   3. Domain `hookDictionary.objectAnchors` — domain-specific objects
 *   4. Domain `tagPalette` — the hashtag vocabulary
 *   5. Domain `label` literal match in the idea (e.g. "退休" → retirement-life)
 *
 * Purpose: prevent "人到老年：不生气不计较不将就" from being forced into
 * `senior-life` just because the UI filter happens to be there — the idea
 * clearly belongs to `retirement-life`.
 */

import type {DomainProfile} from "../domains/types";

export type DomainInferenceResult = {
  /** Best-guess domain id. Never empty — falls back to the registry's
   *  default domain when nothing matches. */
  domainId: string;
  /** Confidence 0..1. 0 = nothing matched, 1 = extremely high match. */
  confidence: number;
  /** Per-domain raw score, keyed by domain id. Debug aid. */
  scores: Record<string, number>;
  /** Ranked list of (id, score) sorted high → low — caller can surface
   *  alternatives in a "maybe you meant" UI. */
  ranking: Array<{domainId: string; score: number}>;
  /** Source of the winner's signal, for trace/telemetry. */
  topReason: string;
};

const SEED_WEIGHT = 4; // topic-template seed keywords — strongest signal
const OBJECT_WEIGHT = 2; // hookDictionary object anchors
const DAILY_WEIGHT = 1.5; // hookDictionary daily life terms
const TAG_WEIGHT = 3; // tagPalette tags (sans #)
const LABEL_WEIGHT = 5; // domain.label exact substring — very explicit

const normalize = (s: string): string => s.toLowerCase().replace(/\s+/g, "");

/**
 * Expand needle to its 2-char bigrams so "带孙子" in a keyword list matches
 * an idea that contains "带孙" or "孙子". Chinese morphemes aren't stable,
 * so exact-substring matching misses too many obvious hits.
 */
const expandNeedle = (needle: string): string[] => {
  const n = needle.toLowerCase();
  if (n.length <= 2) return [n];
  const bigrams: string[] = [n];
  for (let i = 0; i < n.length - 1; i++) {
    bigrams.push(n.slice(i, i + 2));
  }
  return bigrams;
};

const countHits = (haystack: string, needles: ReadonlyArray<string>): number => {
  let hits = 0;
  for (const n of needles) {
    if (!n) continue;
    const variants = expandNeedle(n);
    if (variants.some((v) => haystack.includes(v))) hits += 1;
  }
  return hits;
};

export const scoreDomainForIdea = (
  idea: string,
  domain: DomainProfile
): {score: number; reason: string} => {
  const hay = normalize(idea);
  if (!hay) return {score: 0, reason: "empty-idea"};

  let score = 0;
  let topReason = "none";
  let topContribution = 0;

  // Domain label literal match (e.g. "退休" in idea → retirement-life bonus).
  // Label is something like "退休生活 · 代际温情" — check each 2-char chunk.
  const labelChunks = domain.label
    .split(/[\s·,，/]+/)
    .filter((c) => c.length >= 2);
  const labelHits = countHits(hay, labelChunks);
  if (labelHits > 0) {
    const c = labelHits * LABEL_WEIGHT;
    score += c;
    if (c > topContribution) { topContribution = c; topReason = `label(${labelChunks.join("/")})`; }
  }

  // Topic-template seed keywords (strongest signal).
  const allSeeds: string[] = [];
  for (const t of domain.topicTemplates) {
    for (const kw of t.seedKeywords) allSeeds.push(kw);
  }
  const seedHits = countHits(hay, allSeeds);
  if (seedHits > 0) {
    const c = seedHits * SEED_WEIGHT;
    score += c;
    if (c > topContribution) { topContribution = c; topReason = `seedKeywords(${seedHits})`; }
  }

  // Object anchors from hook dictionary.
  const objectHits = countHits(hay, domain.hookDictionary.objectAnchors);
  if (objectHits > 0) {
    const c = objectHits * OBJECT_WEIGHT;
    score += c;
    if (c > topContribution) { topContribution = c; topReason = `objectAnchors(${objectHits})`; }
  }

  // Daily-life terms.
  const dailyHits = countHits(hay, domain.hookDictionary.dailyLifeTerms);
  if (dailyHits > 0) {
    const c = dailyHits * DAILY_WEIGHT;
    score += c;
    if (c > topContribution) { topContribution = c; topReason = `dailyLifeTerms(${dailyHits})`; }
  }

  // Tag palette (strip leading #).
  const tagTerms = domain.tagPalette.map((t) => t.replace(/^#/, ""));
  const tagHits = countHits(hay, tagTerms);
  if (tagHits > 0) {
    const c = tagHits * TAG_WEIGHT;
    score += c;
    if (c > topContribution) { topContribution = c; topReason = `tagPalette(${tagHits})`; }
  }

  return {score, reason: topReason};
};

/**
 * Infer the best-fit domain for a free-text idea. Always returns a concrete
 * domain id; when no domain has any signal we fall back to `defaultDomainId`.
 *
 * Confidence is a normalized score 0..1:
 *   - 0 = no domain had any keyword hit
 *   - < 0.2 = weak match (single keyword), caller should not rely on it
 *   - 0.2 — 0.6 = mid-confidence — surface as a suggestion, don't auto-route
 *   - > 0.6 = strong match — safe to auto-route or warn on mismatch
 */
export const inferDomainFromIdea = (
  idea: string,
  domains: ReadonlyArray<DomainProfile>,
  defaultDomainId: string
): DomainInferenceResult => {
  const scores: Record<string, number> = {};
  const reasons: Record<string, string> = {};

  for (const d of domains) {
    const {score, reason} = scoreDomainForIdea(idea, d);
    scores[d.id] = score;
    reasons[d.id] = reason;
  }

  const ranking = Object.entries(scores)
    .map(([domainId, score]) => ({domainId, score}))
    .sort((a, b) => b.score - a.score);

  const winner = ranking[0];
  if (!winner || winner.score === 0) {
    return {
      domainId: defaultDomainId,
      confidence: 0,
      scores,
      ranking,
      topReason: "no-signal"
    };
  }

  // Confidence = winner score normalized against the sum of all scores.
  // A single-domain landslide approaches 1.0; a tie between two is ~0.5.
  const totalScore = ranking.reduce((sum, r) => sum + r.score, 0);
  const confidence = totalScore > 0 ? winner.score / totalScore : 0;

  return {
    domainId: winner.domainId,
    confidence,
    scores,
    ranking,
    topReason: reasons[winner.domainId] ?? "unknown"
  };
};
