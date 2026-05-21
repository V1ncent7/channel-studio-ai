/**
 * ComplianceDelta — unified diff type for the compliance audit drawer.
 *
 * Why this is a separate file from engine.ts:
 * The engine owns flag detection and rewrite application. This module
 * owns the *presentation* shape — what the UI and SSE payload consume.
 * Keeping them separate means engine.ts stays domain-agnostic and this
 * shape can evolve (e.g. add matchedSpan) without touching the engine's
 * internal logic.
 *
 * See docs/COMPLIANCE-DELTA-FINAL.md §2 for the authoritative type spec.
 */

import type {ComplianceFieldKind} from "./engine";

/**
 * Severity of a single compliance or drift finding.
 *
 * `drift` does not come from a ComplianceFlag — it is the product of
 * DomainDriftReport. The UI and SSE payload treat all four levels with
 * the same ComplianceLine component, so they are unified here.
 *
 * Backend / store / SSE payload always uses `severity`.
 * Frontend component props use the same name — `variant` is only an
 * internal alias inside the component for backward compat with early
 * UIUX-SPEC wording.
 */
export type ComplianceDeltaSeverity = "block" | "soften" | "warn" | "drift";

/**
 * Character-offset range of the matched snippet inside `originalFullText`.
 * Half-open interval [start, end) — consistent with String.prototype.slice
 * and String.prototype.indexOf semantics.
 */
export type MatchedSpan = {
  /** UTF-16 code-unit start index (same unit as String.prototype.indexOf). */
  start: number;
  /** UTF-16 code-unit end index (exclusive). */
  end: number;
};

/**
 * A single compliance or domain-drift finding, ready for UI consumption.
 *
 * Multiple deltas can share the same `fieldPath` when several rules hit
 * the same field. The UI renders them in array order.
 *
 * Authoritative spec: docs/COMPLIANCE-DELTA-FINAL.md §2.
 */
export type ComplianceDelta = {
  /**
   * Dot/bracket path to the flagged field, e.g. "scenes[2].voiceover".
   * Exactly matches the `fieldPath` used by engine.ts — the UI uses this
   * to locate the field in the plan tree.
   */
  fieldPath: string;

  /**
   * Semantic field kind (title / scene.voiceover / …).
   * Drives which render container the UI picks (heading vs. body).
   */
  field: ComplianceFieldKind;

  /**
   * Severity level. Four values are possible:
   *   block  — hard fail, operator must rewrite before publish.
   *   soften — auto-rewritten in place; human review recommended.
   *   warn   — flagged but not rewritten; caller decides whether to gate.
   *   drift  — foreign-domain vocabulary detected (not a compliance flag).
   */
  severity: ComplianceDeltaSeverity;

  /**
   * The full field text **before any rewrite was applied**.
   *
   * For compliance sources: taken from the structuredClone of the plan
   * that was made *before* validatePlan() ran — so soften's original text
   * is always the raw LLM output, never the rewritten version.
   *
   * For drift sources: same plan clone, same field, same guarantee.
   */
  originalFullText: string;

  /**
   * Character offset of the matched snippet within `originalFullText`.
   *
   * For compliance flags: derived from flag.matchedText.indexOf in originalFullText.
   * For drift warnings:   derived from term.indexOf in originalFullText.
   *
   * Fallback when indexOf returns -1: {start: 0, end: originalFullText.length}
   * (highlights the entire field so the UI always has something to show).
   */
  matchedSpan: MatchedSpan;

  /**
   * The full field text **after rewriting**.
   *
   * - severity === "soften": equals report.rewrites[fieldPath] (mandatory).
   * - severity === "block" | "warn" | "drift": explicitly null.
   *
   * Explicitly null (not undefined) so JSON serialisation over SSE is stable
   * and the frontend can safely do `if (delta.rewrittenFullText !== null)`.
   */
  rewrittenFullText: string | null;

  /**
   * Rule identifier.
   * - compliance: equals flag.ruleId (e.g. "wechat.cure", "organ-damage-liver").
   * - drift:      "foreign-term:<term>" (e.g. "foreign-term:分格药盒").
   */
  rule: string;

  /**
   * Human-readable reason, ≤ 30 Chinese characters, shown to the operator.
   * Equals flag.reason for compliance, or a derived sentence for drift.
   */
  reason: string;

  /**
   * Data source badge — drives the icon/colour in the UI sidebar.
   * "compliance" = engine rule; "drift" = domain-drift scanner.
   */
  source: "compliance" | "drift";
};
