/**
 * ColumnHeader — UIUX-SPEC §3 + §4.1 the sticky top of every kanban column.
 *
 * Responsibilities (and what's deliberately out of scope):
 *   - Display the column label (e.g. "热点池", "生成管线"…)
 *   - Display the integer total count (always visible, mono font)
 *   - When `activeDomain === "__all__"`, display a per-domain breakdown
 *     row using `DomainPill size=sm` + the matching count. PRODUCT-SPEC
 *     stance #4: "0 second visibility into domain mix".
 *   - DOES NOT own any actions (no "+" button on top of pool, no
 *     "暂停" toggle on generating). Those land in S2 day-3's Compose
 *     widget and the topbar respectively.
 *
 * Why we don't read `$activeDomain` directly:
 *   The KanbanPage subscribes once and pushes `activeDomain` + `breakdown`
 *   in as props. That keeps this component pure / unit-testable without
 *   loading nanostores into the test harness, and avoids re-render
 *   storms when a sibling column receives a different breakdown.
 *
 * Defensive behaviours:
 *   - When `breakdown` sums to a value different from `total`, we still
 *     render but emit a `console.warn` so QA notices the data drift.
 *     We do NOT throw — visual QA on a single misaligned counter is
 *     cheaper than a render-blocking error.
 *   - When `total === 0` we still render the header (collapsed columns
 *     still need their label visible — the user might be about to drag
 *     a card into them).
 */

import {Component} from "../../lib/component";
import {escapeAttr, escapeHtml} from "../../lib/escape";
import type {ClientDomainInfo} from "../../types/api";
import type {DomainId} from "../../types/index";

import {DomainPill} from "../domain-pill/DomainPill";

export type ColumnId = "pool" | "generating" | "review" | "queue" | "failed";

export interface ColumnHeaderBreakdownRow {
  domain: DomainId;
  count: number;
}

export interface ColumnHeaderProps {
  /** Internal column id — used by parent CSS targeting only. */
  columnId: ColumnId;
  /** Display label, e.g. "热点池". Always escaped before render. */
  label: string;
  /**
   * Card count visible AFTER filtering. When `originalTotal` exceeds
   * this, the count badge renders as "N/M" so the user sees how much
   * is hidden by the active filter.
   */
  total: number;
  /**
   * Unfiltered total. Default behaviour: when omitted or equal to
   * `total`, the count badge renders just the single number.
   */
  originalTotal?: number;
  /** Active domain — drives whether we render the breakdown row. */
  activeDomain: DomainId;
  /** Per-domain split — only rendered when `activeDomain === "__all__"`. */
  breakdown?: ReadonlyArray<ColumnHeaderBreakdownRow>;
  /**
   * Optional catalog so we can prefer the canonical domain label from
   * `/api/domains` over DomainPill's hardcoded fallback. Pass null and
   * the pill renders its built-in mapping.
   */
  catalog?: Readonly<Record<string, ClientDomainInfo>> | null;
  /**
   * Active filter string. When non-empty the header swaps the label
   * row for a focused input. Parent owns the canonical state — the
   * header is presentational. Emits `filter-change` with the new value
   * on every input event and `filter-clear` on Esc / × button.
   */
  filter?: string;
}

/** Custom event detail emitted on filter input change. */
export interface ColumnHeaderFilterDetail {
  columnId: ColumnId;
  value: string;
}

export class ColumnHeader extends Component<ColumnHeaderProps> {
  render(): void {
    const {columnId, label, total, activeDomain} = this.props;
    const breakdown = this.props.breakdown ?? [];
    // `filter` undefined → label/count mode. Any string (incl "") → input mode.
    // That distinction lets the parent surface an empty input ready for typing.
    const filterOpen = typeof this.props.filter === "string";
    const filter = this.props.filter ?? "";
    const originalTotal = this.props.originalTotal ?? total;
    const isFiltered = filter.length > 0 && originalTotal !== total;
    const countText = isFiltered
      ? `${total}/${originalTotal}`
      : String(total);

    // Defensive data-drift warning. We still render — see module docstring.
    // (Skipped when a filter is active, since `total` is post-filter.)
    if (
      !filterOpen &&
      activeDomain === "__all__" &&
      breakdown.length > 0 &&
      breakdown.reduce((a, b) => a + b.count, 0) !== total
    ) {
      // eslint-disable-next-line no-console -- structured QA warning, see docstring.
      console.warn("[ColumnHeader] breakdown does not sum to total", {
        columnId,
        total,
        breakdown: breakdown.map((b) => ({domain: b.domain, count: b.count}))
      });
    }

    const showBreakdown = activeDomain === "__all__" && breakdown.length > 0;

    const rowHtml = filterOpen
      ? `<div class="column-header__row column-header__row--filter">
          <input type="text"
                 class="column-header__filter-input"
                 data-role="filter-input"
                 value="${escapeAttr(filter)}"
                 placeholder="按标题筛选 ${escapeAttr(label)}…"
                 aria-label="筛选 ${escapeAttr(label)}" />
          <span class="column-header__count mono" data-role="filter-count" aria-label="${escapeAttr(
            isFiltered ? `匹配 ${total} / ${originalTotal}` : `共 ${total}`
          )}">${escapeHtml(countText)}</span>
          <button type="button"
                  class="column-header__filter-clear"
                  data-role="filter-clear"
                  title="清空筛选 (Esc)"
                  aria-label="清空筛选">×</button>
        </div>`
      : `<div class="column-header__row">
          <h3 class="column-header__label">${escapeHtml(label)}</h3>
          <button type="button"
                  class="column-header__count mono"
                  data-role="filter-open"
                  title="点击筛选 ${escapeAttr(label)}"
                  aria-label="点击筛选 ${escapeAttr(label)}（共 ${escapeAttr(String(total))} 项）">${escapeHtml(
            countText
          )}</button>
        </div>`;

    this.el.innerHTML = `<header class="column-header" data-column="${escapeAttr(
      columnId
    )}" data-filter-active="${filterOpen ? "true" : "false"}">${rowHtml}${
      showBreakdown
        ? '<div class="column-header__breakdown" data-role="breakdown"></div>'
        : ""
    }</header>`;

    if (showBreakdown) {
      this.renderBreakdown(breakdown);
    }

    this.bindFilterEvents();
  }

  /**
   * Wire the count-click → filter-open event and (when in filter mode)
   * the input/keydown/clear-button events. We re-bind on every render
   * because Component cleared listeners before re-rendering.
   */
  private bindFilterEvents(): void {
    const openBtn = this.el.querySelector<HTMLButtonElement>(
      "[data-role='filter-open']"
    );
    if (openBtn) {
      this.addListener(openBtn, "click", () => {
        // The parent's contract: receive `filter-open`, set its own
        // `filters` map to an empty string for this column, re-render
        // us with `filter=""` (distinct from `undefined` which is
        // "filter closed"). On the next render we swap into input mode.
        this.emit("filter-open", {columnId: this.props.columnId, value: ""});
      });
    }

    const input = this.el.querySelector<HTMLInputElement>(
      "[data-role='filter-input']"
    );
    if (input) {
      // Auto-focus on entry so the user starts typing immediately.
      // Done in a microtask so the input is fully mounted; without it
      // happy-dom + JSDOM both no-op the focus call.
      //
      // Also place caret at end so the typical "append a character"
      // flow during fast typing doesn't reset to position 0 after the
      // page re-renders us with the latest value. Mid-string edits are
      // rare for filter inputs (≤ 20 char queries); fancy caret
      // preservation would cost more complexity than it saves.
      queueMicrotask(() => {
        if (this.destroyed || !input.isConnected) return;
        input.focus();
        const len = input.value.length;
        try {
          input.setSelectionRange(len, len);
        } catch {
          // Some input types reject setSelectionRange — silently ignore.
        }
      });
      this.addListener(input, "input", () => {
        this.emit<ColumnHeaderFilterDetail>("filter-change", {
          columnId: this.props.columnId,
          value: input.value
        });
      });
      this.addListener(input, "keydown", (ev) => {
        const e = ev as KeyboardEvent;
        if (e.key === "Escape") {
          e.preventDefault();
          // Stop here — don't bubble to the kanban-level Esc handler
          // (which would clear batch selection — that's fine but feels
          // tangled when the user just wanted to dismiss the filter).
          e.stopPropagation();
          this.emit("filter-clear", {columnId: this.props.columnId, value: ""});
        }
      });
    }

    const clearBtn = this.el.querySelector<HTMLButtonElement>(
      "[data-role='filter-clear']"
    );
    if (clearBtn) {
      this.addListener(clearBtn, "click", () => {
        this.emit("filter-clear", {columnId: this.props.columnId, value: ""});
      });
    }
  }

  /**
   * Mount one DomainPill per breakdown row + a mono count beside it.
   * We rebuild from scratch rather than diff because Component's
   * lifecycle already cleared listeners and the DOM is empty.
   */
  private renderBreakdown(rows: ReadonlyArray<ColumnHeaderBreakdownRow>): void {
    const slot = this.el.querySelector<HTMLElement>(
      "[data-role='breakdown']"
    );
    if (!slot) return;
    for (const row of rows) {
      const wrap = document.createElement("span");
      wrap.className = "column-header__breakdown-row";
      const pillHost = document.createElement("span");
      wrap.appendChild(pillHost);
      const count = document.createElement("span");
      count.className = "column-header__breakdown-count mono";
      count.textContent = String(row.count);
      wrap.appendChild(count);
      slot.appendChild(wrap);
      // Mount the pill. Component lifecycle owns its DOM.
      new DomainPill(pillHost, {domain: row.domain, size: "sm"});
    }
  }
}
