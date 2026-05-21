/**
 * ComplianceTab — list of ComplianceDelta rows (block / soften / warn / drift).
 *
 * Authoritative spec: docs/UIUX-SPEC-channel-studio.md §5.3 (ASCII
 * renderings) + docs/COMPLIANCE-DELTA-FINAL.md §4 (props).
 *
 * Inputs:
 *   - deltas        the full ComplianceDelta[] from the SSE payload /
 *                   draft snapshot.
 *   - counts        backend-emitted top-line counts (block/soften/warn/drift).
 *
 * The tab is read-only. Acting on a finding (jump-to-scene, override)
 * lives on the OverviewTab + scene list in the left pane.
 */

import {Component} from "../../../lib/component";
import {escapeHtml} from "../../../lib/escape";

import {ComplianceLine} from "../../compliance-line/ComplianceLine";
import type {ComplianceDelta} from "../../../types/compliance-delta";

export interface ComplianceTabCounts {
  block: number;
  soften: number;
  warn: number;
  drift: number;
}

export interface ComplianceTabProps {
  deltas: ReadonlyArray<ComplianceDelta>;
  counts: ComplianceTabCounts;
}

export class ComplianceTab extends Component<ComplianceTabProps> {
  render(): void {
    const {deltas, counts} = this.props;
    const total = deltas.length;
    const stats = [
      {key: "block", label: "拦截", value: counts.block, severity: "block"},
      {key: "soften", label: "软化", value: counts.soften, severity: "soften"},
      {key: "warn", label: "提示", value: counts.warn, severity: "warn"},
      {key: "drift", label: "域漂移", value: counts.drift, severity: "drift"}
    ];

    const statsHtml = stats
      .map(
        (s) =>
          `<div class="compliance-tab__stat" data-severity="${s.severity}">
            <span class="compliance-tab__stat-label">${escapeHtml(s.label)}</span>
            <span class="compliance-tab__stat-value">${s.value}</span>
          </div>`
      )
      .join("");

    this.el.innerHTML = `<div class="compliance-tab">
      <header class="compliance-tab__stats" aria-label="合规计数">${statsHtml}</header>
      <div class="compliance-tab__list" data-slot="list"></div>
      ${
        total === 0
          ? `<div class="compliance-tab__empty" role="status">本计划暂无合规命中</div>`
          : ""
      }
    </div>`;

    const listHost = this.el.querySelector<HTMLElement>("[data-slot='list']");
    if (listHost && total > 0) {
      // Mount one ComplianceLine per delta. We add separate host divs so
      // each ComplianceLine owns its own innerHTML lifecycle.
      for (const delta of deltas) {
        const row = document.createElement("div");
        row.className = "compliance-tab__row";
        listHost.appendChild(row);
        new ComplianceLine(row, {
          severity: delta.severity,
          fieldPath: delta.fieldPath,
          originalFullText: delta.originalFullText,
          matchedSpan: delta.matchedSpan,
          rewrittenFullText: delta.rewrittenFullText,
          rule: delta.rule,
          reason: delta.reason,
          source: delta.source
        });
      }
    }
  }
}
