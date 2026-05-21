/**
 * Frontend mirror of the backend `ComplianceDelta` wire contract.
 *
 * Why this file is a LOCAL COPY (not a cross-package re-export):
 *
 *   The previous version did `export type { ... } from "../../../src/lib/..."`
 *   which is elegant but pulls the entire backend `src/` tree into
 *   `web/tsconfig.json`'s typecheck graph. With `noUnusedLocals: true` on
 *   the front-end tsconfig (a workspace-tool requirement), every unused
 *   `import` in the backend started failing the front-end typecheck —
 *   architecturally wrong layering.
 *
 *   The two type definitions are kept in sync by docs/COMPLIANCE-DELTA-FINAL.md
 *   §2 (the canonical source of truth). Any divergence is a contract bug
 *   the contract test (TEST-MATRIX C2) is supposed to catch, NOT something
 *   we should silently paper over with a cross-package import.
 *
 * If you change anything here, also change:
 *   • `src/lib/compliance/compliance-delta.ts` (backend producer)
 *   • `docs/COMPLIANCE-DELTA-FINAL.md` §2 (spec)
 *   • C2 contract test fixtures
 */

/**
 * Severity. `drift` doesn't come from ComplianceFlag (drift is the
 * DomainDriftReport's product), but the UI shares one component across
 * compliance + drift so it lives here as a unified enum.
 */
export type ComplianceDeltaSeverity = "block" | "soften" | "warn" | "drift";

/** Matched-fragment offset inside `originalFullText` (half-open [start, end)). */
export interface MatchedSpan {
  /** UTF-16 code-unit start (compatible with String.prototype.indexOf). */
  start: number;
  /** UTF-16 code-unit end (exclusive). */
  end: number;
}

/**
 * Wire shape of one compliance / drift delta entry the backend emits via
 * the `job.compliance` SSE event AND stores on `draft.complianceDeltas`.
 *
 * Renderer contract (UIUX-SPEC §5.3):
 *   • `severity === "soften"` → strikethrough `originalFullText`,
 *     highlight `matchedSpan` with `<mark>`, show `rewrittenFullText`
 *     beneath with an arrow.
 *   • `severity === "block"`  → red capsule, raw text in `<details>`,
 *     `rewrittenFullText === null`.
 *   • `severity === "warn"`   → space-occupying yellow underline,
 *     `rewrittenFullText === null`.
 *   • `severity === "drift"`  → grey italic suffix line with
 *     `originalFullText` + `<mark>` over matchedSpan.
 */
export interface ComplianceDelta {
  /** Field path matching engine.ts contract (e.g. "scenes[2].voiceover"). */
  fieldPath: string;

  /** Field kind for renderer container selection. */
  field: string;

  /** Severity (see contract above). */
  severity: ComplianceDeltaSeverity;

  /** Pre-rewrite full text of the field. Mandatory for every severity. */
  originalFullText: string;

  /** Span of the rule-matching fragment inside `originalFullText`. */
  matchedSpan: MatchedSpan;

  /**
   * Post-rewrite full text. Only meaningful when severity === "soften".
   * MUST be `null` (not undefined) for block / warn / drift to keep SSE
   * JSON serialisation stable.
   */
  rewrittenFullText: string | null;

  /** Rule id (compliance: flag.ruleId; drift: `foreign-term:<term>`). */
  rule: string;

  /** ≤ 30 char Chinese operator-facing reason. */
  reason: string;

  /** Where this delta came from. */
  source: "compliance" | "drift";
}
