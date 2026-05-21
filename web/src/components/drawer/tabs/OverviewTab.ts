/**
 * OverviewTab — default tab of the SplitDrawer.
 *
 * Authoritative spec: docs/UIUX-SPEC-channel-studio.md §4.5 ("概览"
 * default tab) + §7 status table for the action button rules.
 *
 * Layout:
 *   1. Auto-fix banner (visible iff complianceDeltas.length > 0)
 *   2. Meta grid: domain pill / tier / status / scheduledAt / runId
 *   3. Mini state-transition timeline (5 dots)
 *   4. Action row — depends on entry.status (UIUX-SPEC §7)
 *
 * The component is purely presentational — actions DELEGATE up to the
 * parent host via custom events:
 *   - "schedule-approve"      → status ready → scheduled
 *   - "go-publish"            → tab-change to publish
 *   - "retry"                 → POST /api/jobs (existingEntryId)
 *   - "revive"                → POST /api/schedule/:id/revive
 *   - "abandon"               → POST /api/schedule/:id/abandon
 *   - "view-analytics"        → page nav (handled by parent)
 */

import {Component} from "../../../lib/component";
import {escapeAttr, escapeHtml} from "../../../lib/escape";

import type {ClientEntry, ClientJob} from "../../../types/api";
import type {ClientEntryStatus} from "../../../types/api";

export interface OverviewTabProps {
  entry: ClientEntry | null;
  job: ClientJob | null;
  /** Plan title / topic-derived heading. */
  title: string;
  /** Total delta count (compliance + drift). 0 hides the banner. */
  autoFixCount: number;
  /** Tier S/A/B/C — optional, pulled from entry.metadata.tier. */
  tier?: string | null;
}

interface TimelineStep {
  id: string;
  label: string;
  reached: boolean;
  current: boolean;
}

const STATE_FLOW: ReadonlyArray<{id: string; label: string}> = [
  {id: "pending", label: "待生成"},
  {id: "generating", label: "生成中"},
  {id: "ready", label: "待审"},
  {id: "scheduled", label: "已排期"},
  {id: "published", label: "已发布"}
];

const buildTimeline = (status: ClientEntryStatus): ReadonlyArray<TimelineStep> => {
  // Compress publishing/failed/cancelled into nearest visible step.
  const liveOrder = STATE_FLOW.map((s) => s.id);
  const collapse = (s: ClientEntryStatus): string => {
    if (s === "publishing") return "scheduled";
    if (s === "failed") return "generating";
    return s;
  };
  const idx = liveOrder.indexOf(collapse(status));
  return STATE_FLOW.map((s, i) => ({
    id: s.id,
    label: s.label,
    reached: i <= idx,
    current: i === idx
  }));
};

const formatTime = (iso: string | null | undefined): string => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
};

export class OverviewTab extends Component<OverviewTabProps> {
  render(): void {
    const {entry, job, title, autoFixCount, tier} = this.props;
    const status: ClientEntryStatus = entry?.status ?? "pending";
    const timeline = buildTimeline(status);

    const banner =
      autoFixCount > 0
        ? `<div class="overview-tab__banner" role="status">AI 已自动修复 ${autoFixCount} 项，进入合规 tab 复核</div>`
        : "";

    const metaRows: ReadonlyArray<[string, string]> = [
      ["标题", title],
      ["Tier", tier ?? "—"],
      ["状态", status],
      ["计划发布", formatTime(entry?.scheduledAt ?? null)],
      ["更新时间", formatTime(entry?.updatedAt ?? job?.updatedAt ?? null)],
      ["entry id", entry?.id ?? "—"],
      ["job id", job?.id ?? entry?.runId ?? "—"]
    ];

    const metaHtml = metaRows
      .map(
        ([k, v]) =>
          `<div class="overview-tab__meta-row">
            <dt>${escapeHtml(k)}</dt>
            <dd>${escapeHtml(v)}</dd>
          </div>`
      )
      .join("");

    const timelineHtml = timeline
      .map(
        (t) =>
          `<li class="overview-tab__step"
              data-step="${escapeAttr(t.id)}"
              data-reached="${t.reached ? "true" : "false"}"
              data-current="${t.current ? "true" : "false"}">
            <span class="overview-tab__step-dot" aria-hidden="true"></span>
            <span class="overview-tab__step-label">${escapeHtml(t.label)}</span>
          </li>`
      )
      .join("");

    const actionsHtml = this.renderActions(status);

    this.el.innerHTML = `<div class="overview-tab">
      ${banner}
      <dl class="overview-tab__meta">${metaHtml}</dl>
      <ol class="overview-tab__timeline" aria-label="状态时间线">${timelineHtml}</ol>
      <div class="overview-tab__actions">${actionsHtml}</div>
    </div>`;

    this.bindActionListeners();
  }

  private renderActions(status: ClientEntryStatus): string {
    const btn = (
      action: string,
      label: string,
      variant: "primary" | "secondary" | "danger" = "secondary"
    ): string =>
      `<button type="button"
        class="overview-tab__btn overview-tab__btn--${variant}"
        data-action="${escapeAttr(action)}">${escapeHtml(label)}</button>`;

    if (status === "ready") {
      return btn("schedule-approve", "通过 → 排期", "primary");
    }
    if (status === "scheduled" || status === "publishing") {
      return btn("go-publish", "跳到发布 tab", "primary");
    }
    if (status === "failed") {
      return (
        btn("retry", "重跑", "primary") +
        btn("revive", "复活") +
        btn("abandon", "永久放弃", "danger")
      );
    }
    if (status === "published") {
      return btn("view-analytics", "查看数据", "secondary");
    }
    // pending / generating → no actions
    return `<span class="overview-tab__no-actions">当前状态无可执行操作</span>`;
  }

  private bindActionListeners(): void {
    const buttons = this.el.querySelectorAll<HTMLButtonElement>(
      "[data-action]"
    );
    buttons.forEach((btn) => {
      this.addListener(btn, "click", () => {
        const action = btn.dataset.action;
        if (!action) return;
        this.dispatchEvent(
          new CustomEvent("action", {detail: {action}})
        );
      });
    });
  }
}
