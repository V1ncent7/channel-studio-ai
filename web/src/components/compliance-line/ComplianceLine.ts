/**
 * ComplianceLine — render one compliance / drift finding.
 *
 * Authoritative spec: docs/COMPLIANCE-DELTA-FINAL.md §4 (props) + §5
 * (ASCII renderings for the 4 severities).
 *
 * Render policy:
 *   - block  : red pill replacing the original; a `<details>` lets the
 *              operator expand to see the matchedSpan-highlighted original.
 *   - soften : strikethrough original (with <mark> on the matched span) +
 *              arrow + rewritten full text.
 *   - warn   : original kept verbatim (with <mark>); footer carries the
 *              rule + reason.
 *   - drift  : original kept verbatim (with <mark>); grey italic footer.
 *
 * Why we accept BOTH `severity` (canonical, COMPLIANCE-DELTA-FINAL §4)
 * AND `variant` (historical UIUX-SPEC §3 wording): we honour the FINAL
 * spec's TEST-MATRIX U12 line which asserts the two are interchangeable.
 * Internally we coerce to `severity` and never read `variant` again.
 *
 * Keyboard: none — this is a passive presentation row. The parent tab
 * owns scrolling and any click-to-locate-in-plan affordance.
 */

import {Component} from "../../lib/component";
import {escapeAttr, escapeHtml} from "../../lib/escape";
import type {
  ComplianceDeltaSeverity,
  MatchedSpan
} from "../../types/compliance-delta";

export type ComplianceLineSeverity = ComplianceDeltaSeverity;

export interface ComplianceLineProps {
  /**
   * Canonical severity, equivalent to backend ComplianceDelta.severity.
   * If both `severity` and `variant` are passed, `severity` wins; this
   * is the COMPLIANCE-DELTA-FINAL §4 contract.
   */
  severity?: ComplianceLineSeverity;
  /**
   * Backwards-compat alias for UIUX-SPEC §3 — equivalent to `severity`.
   * Component normalises both forms to a single internal value.
   */
  variant?: ComplianceLineSeverity;

  /** Dot/bracket field path — visible as a small caption. */
  fieldPath: string;

  /** Full original text BEFORE any rewrite. */
  originalFullText: string;

  /** [start, end) span within `originalFullText`. */
  matchedSpan: MatchedSpan;

  /** Full rewritten text — present only when severity === "soften". */
  rewrittenFullText: string | null;

  /** Rule id ("medical.cure" or "foreign-term:分格药盒"). */
  rule: string;

  /** ≤ 30-char Chinese reason. */
  reason: string;

  /** Provenance — drives the small caption colour. */
  source: "compliance" | "drift";
}

const VALID_SEVERITIES: ReadonlySet<ComplianceLineSeverity> =
  new Set<ComplianceLineSeverity>(["block", "soften", "warn", "drift"]);

const safeSeverity = (
  raw: ComplianceLineSeverity | undefined
): ComplianceLineSeverity =>
  raw && VALID_SEVERITIES.has(raw) ? raw : "warn";

const SEVERITY_LABEL: Record<ComplianceLineSeverity, string> = {
  block: "已被合规拦截 · 需手工改写",
  soften: "合规软化",
  warn: "合规提示",
  drift: "域漂移提示"
};

const SOURCE_LABEL: Record<"compliance" | "drift", string> = {
  compliance: "合规",
  drift: "域漂移"
};

/**
 * Render a body of text with one <mark> highlight at the matched span.
 * Span out-of-bounds (negative / past length / start>=end) → fall back
 * to a `<mark>` over the entire string so we always have a visible
 * cue. Each segment is HTML-escaped — no innerHTML user-text injection.
 */
const renderHighlighted = (
  fullText: string,
  span: MatchedSpan
): string => {
  const len = fullText.length;
  const start = Number.isFinite(span?.start) ? span.start : 0;
  const end = Number.isFinite(span?.end) ? span.end : len;
  const inBounds =
    start >= 0 && end > start && end <= len && start < len;
  if (!inBounds) {
    return `<mark class="compliance-line__hit">${escapeHtml(fullText)}</mark>`;
  }
  const before = fullText.slice(0, start);
  const hit = fullText.slice(start, end);
  const after = fullText.slice(end);
  return `${escapeHtml(before)}<mark class="compliance-line__hit">${escapeHtml(
    hit
  )}</mark>${escapeHtml(after)}`;
};

export class ComplianceLine extends Component<ComplianceLineProps> {
  render(): void {
    // COMPLIANCE-DELTA-FINAL §4: `severity` wins, then fall back to
    // `variant`, then to the defensive "warn" default.
    const severity = safeSeverity(this.props.severity ?? this.props.variant);
    // Surface BOTH attributes so CSS or tests can key off either form.
    const variantAttr = escapeAttr(severity);
    const fieldPath = escapeHtml(this.props.fieldPath);
    const rule = escapeHtml(this.props.rule);
    const reason = escapeHtml(this.props.reason);
    const source = this.props.source === "drift" ? "drift" : "compliance";
    const sourceLabel = SOURCE_LABEL[source];

    const original = this.props.originalFullText ?? "";
    const rewritten = this.props.rewrittenFullText;
    const highlighted = renderHighlighted(original, this.props.matchedSpan);

    let bodyHtml = "";
    if (severity === "block") {
      // Block: red pill replaces the inline. `<details>` retains an
      // expand-to-see-original affordance per UIUX-SPEC §5.3.
      bodyHtml = `
        <div class="compliance-line__blocked">
          <span class="compliance-line__pill" role="status">[${escapeHtml(
            SEVERITY_LABEL.block
          )}]</span>
          <details class="compliance-line__expand">
            <summary>查看原文</summary>
            <p class="compliance-line__original">${highlighted}</p>
          </details>
        </div>
      `;
    } else if (severity === "soften" && typeof rewritten === "string") {
      bodyHtml = `
        <div class="compliance-line__before">
          <s>${highlighted}</s>
        </div>
        <div class="compliance-line__arrow" aria-hidden="true">→</div>
        <div class="compliance-line__after">${escapeHtml(rewritten)}</div>
      `;
    } else {
      // warn + drift + soften-without-rewrite fallback share the same
      // "show original, highlight span, footer carries context".
      bodyHtml = `
        <div class="compliance-line__before">${highlighted}</div>
      `;
    }

    this.el.innerHTML = `<div class="compliance-line"
        data-severity="${variantAttr}"
        data-variant="${variantAttr}"
        data-source="${escapeAttr(source)}">
      <div class="compliance-line__head">
        <span class="compliance-line__field" title="字段路径">${fieldPath}</span>
        <span class="compliance-line__source compliance-line__source--${escapeAttr(
          source
        )}">${escapeHtml(sourceLabel)}</span>
      </div>
      <div class="compliance-line__body">${bodyHtml}</div>
      <footer class="compliance-line__meta">
        <span class="compliance-line__severity-label">[${escapeHtml(
          SEVERITY_LABEL[severity]
        )}]</span>
        <span class="compliance-line__rule" data-rule="${escapeAttr(
          rule
        )}">${rule}</span>
        <span class="compliance-line__reason">${reason}</span>
      </footer>
    </div>`;
  }
}
