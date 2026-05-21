/**
 * KanCard — the unit cell of the kanban. UIUX-SPEC §3 row "KanCard" +
 * §4.1 main column body, plus PRODUCT-SPEC §8 painpoint #5 ("the legacy
 * card is too sparse"). Every card MUST surface:
 *   - domain badge (so the user can scan domain mix at a glance)
 *   - status (left bar + StatusDot)
 *   - title (idea text — 2-line clamp)
 *   - tier (S/A/B/C, topics only)
 *   - retry count (entries + jobs that have failed/retried)
 *   - compliance dot (shown when the draft has been through compliance
 *     and produced > 0 deltas — the user knows this card was scanned)
 *   - scheduled-at OR "X 分钟前" updatedAt fallback
 *
 * Discriminated `kind` is purely about which subset of meta the card
 * shows — visual structure is identical across topic / entry / job so
 * the kanban scans uniformly. The discriminator is on the props level
 * not on the data: KanbanPage maps `ColumnItem.kind` → `KanCardProps.kind`
 * before constructing.
 *
 * State styling rules (UIUX §7):
 *   - failed cards get a faint danger-tinted background
 *   - published cards dim to 60% opacity (visual completion cue)
 *   - all other states use the neutral elevated surface
 *
 * XSS contract:
 *   `title` arrives from user-typed idea text via `/api/schedule` /
 *   `/api/jobs`. It MUST pass through `escapeHtml` here — we don't
 *   trust the server to have escaped it. State + domain are validated
 *   via `state-guards` so they cannot inject CSS-selector breakage.
 *
 * Activation:
 *   We bind `click` ONLY today (via `this.addListener`). Day-4 will
 *   hook keyboard activation at the parent List level — KanCard does
 *   NOT bind keydown locally because it doesn't track focus state
 *   itself; the List does. Click handlers `emit('activate', detail)`
 *   so KanbanPage can subscribe via `addEventListener`.
 *
 * Focus visibility:
 *   The host `<article>` has tabindex="0" + a focus-visible 2px outline
 *   so keyboard users (day-4) get a clear ring. Click does NOT
 *   programmatically focus — we only react to user-initiated focus to
 *   avoid stealing it from the topbar / drawer.
 */

import {Component} from "../../lib/component";
import {escapeAttr, escapeHtml} from "../../lib/escape";
import {safeDomain, safeState} from "../../lib/state-guards";
import type {DomainId, StateId} from "../../types/index";

import {DomainPill} from "../domain-pill/DomainPill";
import {ProgressSkeleton} from "../progress-skeleton/ProgressSkeleton";
import {StatusDot} from "../status-dot/StatusDot";

export type KanCardKind = "topic" | "entry" | "job";
export type KanCardTier = "S" | "A" | "B" | "C";

export interface KanCardProps {
  /** Stable id for dataset.itemId + activate event detail. */
  id: string;
  /** Discriminator for which sub-fields are meaningful. */
  kind: KanCardKind;
  /** Idea text — 2-line clamp. ALWAYS escaped before render. */
  title: string;
  /** Lifecycle state — drives left bar colour + StatusDot + bg tint. */
  state: StateId;
  /** Owning domain. */
  domain: DomainId;
  /** Topic-only tier badge. */
  tier?: KanCardTier;
  /** Entry-only ISO scheduled time, e.g. "2026-04-25T18:00:00Z". */
  scheduledAt?: string | null;
  /** Failed/retried-card count. Renders mono "× N" when > 0. */
  retryCount?: number;
  /** Number of compliance deltas. Renders a soft dot when > 0. */
  complianceCount?: number;
  /** ISO updatedAt — used to render "X 分钟前" when scheduledAt absent. */
  updatedAt?: string | null;
  /**
   * Currently selected for batch action? Drives the checkbox state, the
   * `data-selected` attr (for warm-tinted background), and aria-selected.
   * Only entry kind in `ready` or `failed` state is selectable; for other
   * combos the checkbox slot stays empty (no DOM) so the card looks identical
   * to the pre-multi-select world.
   */
  selected?: boolean;
  /**
   * Optional job id whose progress skeleton to embed. When present AND
   * the state is a generating-side state (`generating` / `running` /
   * `queued`), the card renders a compact horizontal 5-dot strip under
   * the title via `<ProgressSkeleton runId={runId} showLabels={false}>`.
   * Decoupled from `id` because topic / entry cards may carry a related
   * runId without being the job itself.
   */
  runId?: string | null;
}

/** Custom event detail emitted on activate. */
export interface KanCardActivateDetail {
  id: string;
  kind: KanCardKind;
}

/**
 * Quick-action event detail. Emitted when the user clicks an inline
 * hover action button (BP audit improvement: high-frequency operations
 * shouldn't require opening the drawer).
 *
 * Action vocabulary:
 *   - "approve"  → ready entry → POST /api/schedule/:id/approve
 *   - "reject"   → ready entry → POST /api/schedule/:id/reject (drawer)
 *   - "revive"   → failed entry → POST /api/schedule/:id/revive
 *   - "abandon"  → failed entry → POST /api/schedule/:id/abandon
 *
 * Parent (KanbanPage) decides whether to dispatch immediately or open a
 * confirm flow first. Card just signals intent.
 */
export type KanCardQuickAction = "approve" | "reject" | "revive" | "abandon";
export interface KanCardQuickActionDetail {
  id: string;
  kind: KanCardKind;
  action: KanCardQuickAction;
}

/**
 * Select-toggle event detail. Emitted when the user clicks the selection
 * checkbox (top-right of the card). KanbanPage owns the selection set
 * and decides whether to add (homogeneous state) or replace (state mismatch).
 *
 * `additive` is true when the modifier key was held (Ctrl/Cmd or the
 * checkbox itself), false for a plain click that should replace prior
 * selection. The kanban page is free to ignore the hint when the new card
 * is in a different state than the current selection (since cross-state
 * batching is meaningless).
 */
export interface KanCardSelectToggleDetail {
  id: string;
  kind: KanCardKind;
  state: StateId;
  selected: boolean;
  additive: boolean;
}

/** Format an ISO timestamp into a relative "刚刚 / X 分钟前 / X 小时前 / X 天前". */
const formatRelative = (iso: string): string => {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const diff = Date.now() - t;
  if (diff < 0) return "刚刚";
  const m = Math.floor(diff / 60_000);
  if (m < 1) return "刚刚";
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  return `${d} 天前`;
};

/** Format a scheduled ISO into "MM-DD HH:mm" (local). */
const formatScheduled = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${mi}`;
};

const VALID_TIERS: ReadonlySet<KanCardTier> = new Set<KanCardTier>([
  "S",
  "A",
  "B",
  "C"
]);

const safeTier = (v: KanCardTier | undefined): KanCardTier | null =>
  v && VALID_TIERS.has(v) ? v : null;

export class KanCard extends Component<KanCardProps> {
  render(): void {
    const state = safeState(this.props.state);
    const domain = safeDomain(this.props.domain);
    const tier = safeTier(this.props.tier);
    const id = escapeAttr(this.props.id);
    const kind = this.props.kind;
    const title = escapeHtml(this.props.title);
    const retry = typeof this.props.retryCount === "number" && this.props.retryCount > 0
      ? this.props.retryCount
      : 0;
    const complianceCount =
      typeof this.props.complianceCount === "number" &&
      this.props.complianceCount > 0
        ? this.props.complianceCount
        : 0;

    const meta = this.buildMetaText(state, this.props.scheduledAt, this.props.updatedAt);

    // Decide whether to embed the 5-node progress skeleton. We only show
    // it for cards that are actively in the generating pipeline — once
    // the card transitions to a terminal state the skeleton is replaced
    // by a normal meta line.
    const showSkeleton = Boolean(this.props.runId) &&
      (state === "running" ||
        state === "generating" ||
        state === "queued" ||
        state === "plan_ready");

    const selected = this.props.selected === true;
    // Multi-select checkbox slot (top-right). Only emitted for entries in
    // batch-actionable states (ready / failed); other cards never show a
    // checkbox so the visual stays unchanged for the 80% case.
    const selectable = kind === "entry" && (state === "ready" || state === "failed");
    const selectHtml = selectable
      ? `
    <label class="kan-card__select" data-state="${escapeAttr(state)}" title="选中加入批量操作">
      <input type="checkbox" class="kan-card__select-input" data-role="select-toggle" ${
        selected ? "checked" : ""
      } aria-label="选中" />
    </label>`
      : "";

    // Inline hover quick-actions (audit BP-Q1):
    //   ready entry  → A 通过 / R 驳回
    //   failed entry → 复活 / 放弃
    // Pure CSS hover-reveal — no JS opacity toggling. CSS in KanCard.css
    // uses `:hover` + `:focus-within` so keyboard nav also reveals them.
    // We render them ALWAYS in the DOM (for screen-reader access), CSS
    // hides them by default and reveals on hover/focus.
    let quickActionsHtml = "";
    if (kind === "entry" && state === "ready") {
      quickActionsHtml = `
    <div class="kan-card__quick-actions" data-variant="ready" role="group" aria-label="快捷操作">
      <button type="button" class="kan-card__qa kan-card__qa--approve" data-quick-action="approve" title="通过 (A)">通过</button>
      <button type="button" class="kan-card__qa" data-quick-action="reject" title="驳回 (R)">驳回</button>
    </div>`;
    } else if (kind === "entry" && state === "failed") {
      quickActionsHtml = `
    <div class="kan-card__quick-actions" data-variant="failed" role="group" aria-label="快捷操作">
      <button type="button" class="kan-card__qa" data-quick-action="revive" title="复活 (重置 retry)">复活</button>
      <button type="button" class="kan-card__qa kan-card__qa--danger" data-quick-action="abandon" title="永久放弃">放弃</button>
    </div>`;
    }

    // Build skeleton with placeholders for DomainPill + StatusDot. We
    // mount those as child components after innerHTML lands so they own
    // their own DOM (matches the Badge-icon pattern in Badge.ts).
    this.el.innerHTML = `<article class="kan-card" data-state="${escapeAttr(
      state
    )}" data-domain="${escapeAttr(domain)}" data-kind="${escapeAttr(
      kind
    )}" data-item-id="${id}" data-selected="${selected ? "true" : "false"}" tabindex="0" role="button" aria-label="${escapeAttr(
      this.props.title
    )}" aria-selected="${selected ? "true" : "false"}">
  <span class="kan-card__bar" aria-hidden="true"></span>
  ${selectHtml}
  <div class="kan-card__body">
    <header class="kan-card__top">
      <span class="kan-card__pill" data-slot="pill"></span>
      <span class="kan-card__dot" data-slot="dot"></span>
      ${tier ? `<span class="kan-card__tier" data-tier="${escapeAttr(tier)}">${escapeHtml(tier)}</span>` : ""}
      ${retry > 0 ? `<span class="kan-card__retry mono">× ${escapeHtml(String(retry))}</span>` : ""}
      ${complianceCount > 0 ? `<span class="kan-card__compliance" aria-label="已合规扫描"></span>` : ""}
    </header>
    <h4 class="kan-card__title">${title}</h4>
    ${showSkeleton ? `<div class="kan-card__skeleton" data-slot="skeleton"></div>` : ""}
    ${meta ? `<footer class="kan-card__meta mono">${escapeHtml(meta)}</footer>` : ""}
    ${quickActionsHtml}
  </div>
</article>`;

    const pillSlot = this.el.querySelector<HTMLElement>("[data-slot='pill']");
    if (pillSlot) {
      new DomainPill(pillSlot, {domain, size: "sm"});
    }
    const dotSlot = this.el.querySelector<HTMLElement>("[data-slot='dot']");
    if (dotSlot) {
      new StatusDot(dotSlot, {state, size: "sm"});
    }

    if (showSkeleton && this.props.runId) {
      const skeletonHost = this.el.querySelector<HTMLElement>(
        "[data-slot='skeleton']"
      );
      if (skeletonHost) {
        new ProgressSkeleton(skeletonHost, {
          runId: this.props.runId,
          layout: "horizontal",
          showLabels: false
        });
      }
    }

    const article = this.el.querySelector<HTMLElement>(".kan-card");
    if (article) {
      // Checkbox click — emit select-toggle instead of activate. Listener
      // on the checkbox itself so toggling does not bubble into the card
      // click handler below.
      const selectInput = this.el.querySelector<HTMLInputElement>(
        "[data-role='select-toggle']"
      );
      if (selectInput) {
        // Stop click bubbling so the card body click handler doesn't fire
        // activate as a side-effect of toggling.
        this.addListener(selectInput, "click", (ev) => {
          ev.stopPropagation();
        });
        this.addListener(selectInput, "change", (ev) => {
          const mev = ev as unknown as MouseEvent & {target: HTMLInputElement};
          const next = mev.target.checked;
          this.emit<KanCardSelectToggleDetail>("select-toggle", {
            id: this.props.id,
            kind: this.props.kind,
            state,
            selected: next,
            // Native checkbox change does not carry modifier state; treat
            // every toggle as additive (Ctrl/Cmd is the default mental
            // model for "add to selection"). Plain card click without
            // ctrl/shift remains activate.
            additive: true
          });
        });
        // Swallow label clicks the same way so the surrounding label
        // toggling the input doesn't double-emit.
        const selectLabel = this.el.querySelector<HTMLElement>(".kan-card__select");
        if (selectLabel) {
          this.addListener(selectLabel, "click", (ev) => {
            ev.stopPropagation();
          });
        }
      }

      this.addListener(article, "click", (ev) => {
        // Quick-action click takes precedence over card activate.
        const target = (ev.target as HTMLElement | null)?.closest<HTMLElement>(
          "[data-quick-action]"
        );
        if (target) {
          ev.stopPropagation();
          const action = target.dataset.quickAction as
            | KanCardQuickAction
            | undefined;
          if (action) {
            this.emit<KanCardQuickActionDetail>("quick-action", {
              id: this.props.id,
              kind: this.props.kind,
              action
            });
          }
          return;
        }
        // Shift / Ctrl / Cmd click on the card body acts as a select gesture
        // even without touching the checkbox — power-user shortcut for
        // building multi-selections while scanning.
        const me = ev as MouseEvent;
        if (selectable && (me.shiftKey || me.metaKey || me.ctrlKey)) {
          ev.preventDefault();
          this.emit<KanCardSelectToggleDetail>("select-toggle", {
            id: this.props.id,
            kind: this.props.kind,
            state,
            selected: !selected,
            additive: true
          });
          return;
        }
        this.emit<KanCardActivateDetail>("activate", {
          id: this.props.id,
          kind: this.props.kind
        });
      });
    }
  }

  /**
   * Build the bottom meta line. Priority:
   *   1. If `scheduledAt` is present AND state is in the publish-side
   *      lifecycle (scheduled / publishing / published / queue-bound),
   *      show the formatted time.
   *   2. Else fall back to `updatedAt` rendered as relative time.
   *   3. Else empty (no footer).
   */
  private buildMetaText(
    state: StateId,
    scheduledAt: string | null | undefined,
    updatedAt: string | null | undefined
  ): string {
    if (scheduledAt) {
      const formatted = formatScheduled(scheduledAt);
      if (formatted) return `计划 ${formatted}`;
    }
    if (updatedAt) {
      return formatRelative(updatedAt);
    }
    return "";
  }
}
