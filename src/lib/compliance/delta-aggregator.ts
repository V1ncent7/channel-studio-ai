/**
 * Compliance delta aggregator.
 *
 * Merges the structured output of two distinct scanners:
 *   1. validatePlan()   → ComplianceReport (block / soften / warn flags)
 *   2. scanDomainDrift() → DomainDriftReport (foreign-vocabulary warnings)
 *
 * …into a single ComplianceDelta[] that the UI audit drawer and the SSE
 * `job.compliance` event consume directly.
 *
 * Why does this live separately from engine.ts?
 * The engine owns flag detection; this module owns *presentation assembly*.
 * Keeping them separate ensures engine.ts stays domain-agnostic and the
 * delta shape can evolve (e.g. gain new fields) without touching the
 * engine's internal logic.
 *
 * See docs/COMPLIANCE-DELTA-FINAL.md §3 for the authoritative spec.
 */

import type {VideoPlan} from "../../types";
import type {ComplianceReport, ComplianceFlag, ComplianceFieldKind} from "./engine";
import type {DomainDriftReport} from "./domain-drift";
import type {ComplianceDelta, MatchedSpan} from "./compliance-delta";

/**
 * Read the string value at a dot/bracket field path within a VideoPlan.
 *
 * Mirrors the write logic of `applyPath` in engine.ts (lines 287-329)
 * but is read-only — never mutates the plan. Supports the same path
 * grammar:
 *   "title" | "subtitle" | "hook" | "callToAction" | "commentHookQuestion"
 *   "scenes[<i>].title" | "scenes[<i>].summary" | "scenes[<i>].voiceover"
 *   "scenes[<i>].imagePrompt" | "scenes[<i>].bullets[<j>]"
 *
 * Returns undefined when the path is malformed or the index is out of
 * bounds — callers must treat undefined as "skip this delta".
 */
const readFieldByPath = (plan: VideoPlan, path: string): string | undefined => {
  // Top-level scalar fields
  if (path === "title") return plan.title;
  if (path === "subtitle") return plan.subtitle;
  if (path === "hook") return plan.hook;
  if (path === "callToAction") return plan.callToAction;
  if (path === "commentHookQuestion") return plan.commentHookQuestion;

  // scenes[i].<field> or scenes[i].bullets[j]
  const sceneMatch = path.match(/^scenes\[(\d+)\]\.(.+)$/);
  if (!sceneMatch) return undefined;

  const sceneIndex = Number(sceneMatch[1]);
  const remainder = sceneMatch[2];
  const scene = plan.scenes[sceneIndex];
  if (!scene) return undefined;

  const bulletMatch = remainder.match(/^bullets\[(\d+)\]$/);
  if (bulletMatch) {
    const bi = Number(bulletMatch[1]);
    return scene.bullets[bi];
  }

  if (remainder === "title") return scene.title;
  if (remainder === "summary") return scene.summary;
  if (remainder === "voiceover") return scene.voiceover;
  if (remainder === "imagePrompt") return scene.imagePrompt;

  return undefined;
};

/**
 * Build a MatchedSpan for `needle` within `haystack`.
 *
 * Uses String.prototype.indexOf so the offset units are UTF-16 code
 * units — consistent with the JS spec and the UI's substring extraction.
 *
 * Fallback when the needle is empty or not found: the entire haystack
 * ({start:0, end:haystack.length}), so the UI always has a span to
 * highlight even when the regex match text doesn't appear verbatim
 * (e.g. the engine normalised whitespace before running rules).
 */
const computeSpan = (haystack: string, needle: string): MatchedSpan => {
  if (!needle) return {start: 0, end: haystack.length};
  const idx = haystack.indexOf(needle);
  if (idx < 0) return {start: 0, end: haystack.length};
  return {start: idx, end: idx + needle.length};
};

/**
 * Derive the fieldPath string for a drift warning.
 *
 * Drift warnings carry a `field` enum and a `sceneId` string; they do not
 * carry a numeric index. We recover the index by searching plan.scenes.
 *
 * Mapping (see §3.3.4 of COMPLIANCE-DELTA-FINAL.md):
 *   planTitle → "title"
 *   planHook  → "hook"
 *   cta       → "callToAction"
 *   voiceover | imagePrompt | title → "scenes[<index>].<field>"
 *
 * If the sceneId is not found in plan.scenes the path is constructed
 * using the sceneId literal, which starts with the letter sequence used
 * by plan generation (e.g. "scene-3"). The UI already handles any
 * fieldPath that does not start with "scenes[" by treating it as an
 * unknown field.
 */
const driftFieldPath = (
  w: DomainDriftReport["warnings"][number],
  plan: VideoPlan
): string => {
  if (w.field === "planTitle") return "title";
  if (w.field === "planHook") return "hook";
  if (w.field === "cta") return "callToAction";

  // Per-scene fields: recover numeric index from sceneId
  const idx = plan.scenes.findIndex((s) => s.id === w.sceneId);
  const indexStr = idx >= 0 ? String(idx) : w.sceneId;
  return `scenes[${indexStr}].${w.field}`;
};

/**
 * Map a drift warning's field enum to the ComplianceFieldKind that the
 * UI rendering layer expects.
 *
 * Drift uses a different (smaller) enum; this bridges the two
 * (§3.3.5 of COMPLIANCE-DELTA-FINAL.md).
 */
const mapDriftFieldKind = (
  field: DomainDriftReport["warnings"][number]["field"]
): ComplianceFieldKind => {
  switch (field) {
    case "voiceover": return "scene.voiceover";
    case "imagePrompt": return "scene.imagePrompt";
    case "title": return "scene.title";   // scene-level title, not plan title
    case "planTitle": return "title";
    case "planHook": return "hook";
    case "cta": return "callToAction";
    default: return "free-text";
  }
};

/**
 * Aggregate ComplianceReport + DomainDriftReport into a ComplianceDelta[].
 *
 * @param report             The return value of validatePlan(plan, profile).
 * @param drift              The return value of scanDomainDrift(plan, domain, allDomains).
 * @param planBeforeRewrite  A structuredClone of the plan taken **before**
 *                           validatePlan ran. This is the critical invariant:
 *                           if you pass the post-rewrite plan, soften deltas
 *                           will have originalFullText === rewrittenFullText,
 *                           which makes the audit drawer useless. The clone
 *                           must happen in producer.ts BEFORE validatePlan().
 *
 * Never throws. All path-resolution failures, indexOf misses, and type
 * mismatches fall through to silent skip or whole-field fallback. One bad
 * path must not corrupt the entire delta list.
 *
 * Idempotent: identical inputs always produce a deeply-equal output array.
 */
export const aggregateComplianceDeltas = (
  report: ComplianceReport,
  drift: DomainDriftReport,
  planBeforeRewrite: VideoPlan
): ComplianceDelta[] => {
  const out: ComplianceDelta[] = [];

  // ── 1. Compliance flags (block / soften / warn) ──────────────────────────
  for (const flag of report.flags) {
    // Safety: skip if the path resolves to nothing — a bad path must not
    // throw or produce a delta with an empty originalFullText.
    const original = readFieldByPath(planBeforeRewrite, flag.fieldPath);
    if (original === undefined || original === "") continue;

    const span = computeSpan(original, flag.matchedText);

    // Only soften flags produce a rewritten version.
    const rewritten: string | null =
      flag.severity === "soften"
        ? (report.rewrites[flag.fieldPath] ?? null)
        : null;

    out.push({
      fieldPath: flag.fieldPath,
      field: flag.field,
      severity: flag.severity,
      originalFullText: original,
      matchedSpan: span,
      rewrittenFullText: rewritten,
      rule: flag.ruleId,
      reason: flag.reason,
      source: "compliance"
    });
  }

  // ── 2. Drift warnings ────────────────────────────────────────────────────
  for (const w of drift.warnings) {
    const fieldPath = driftFieldPath(w, planBeforeRewrite);
    // Fall back to empty string so the span becomes {0, 0} and the delta
    // still appears in the list — the UI will show "unknown field" gracefully.
    const original = readFieldByPath(planBeforeRewrite, fieldPath) ?? "";
    const span = computeSpan(original, w.term);

    out.push({
      fieldPath,
      field: mapDriftFieldKind(w.field),
      severity: "drift",
      originalFullText: original,
      matchedSpan: span,
      rewrittenFullText: null,
      rule: `foreign-term:${w.term}`,
      reason: `该词汇属于 ${w.owningDomainId} 域，请人工确认`,
      source: "drift"
    });
  }

  return out;
};
