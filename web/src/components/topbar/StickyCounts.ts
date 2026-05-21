/**
 * StickyCounts — UIUX-SPEC §2.1 the topbar's 5-column total ribbon.
 *
 * Renders one mono-font number per kanban column, separated by middle
 * dots:
 *   池 N · 在途 N · 待审 N · 排期 N · 异常 N
 *
 * Subscribes to `$columnTotals` (NOT `$stats` — column totals are
 * domain-scoped, while $stats carries pipeline-wide aggregates that
 * include rows the active domain filter has hidden). The topbar
 * intentionally shows the per-domain numbers — it's the "what's MY
 * inbox like" view.
 *
 * Why a `<dl>` not `<ul>`: each row is a label / value pair. `<dl>`
 * gives screen readers the right semantic ("term + description") so AT
 * users hear "池: 12, 在途: 3…" instead of "12, 3, …".
 *
 * Defensive numbers: counts that are negative or non-finite (corrupt
 * store) render as "—" rather than "-1" or "NaN". The store is the
 * single source of truth so this should never fire in practice; the
 * fallback exists so QA can't miss a regression visually.
 */

import {Component} from "../../lib/component";
import {escapeAttr, escapeHtml} from "../../lib/escape";
import {$columnTotals} from "../../store/columns";
import type {ColumnTotals} from "../../types/columns";

interface Slot {
  id: keyof ColumnTotals;
  label: string;
}

const SLOTS: ReadonlyArray<Slot> = [
  {id: "pool", label: "池"},
  {id: "generating", label: "在途"},
  {id: "review", label: "待审"},
  {id: "queue", label: "排期"},
  {id: "failed", label: "异常"}
];

const fmt = (n: number): string => {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return "—";
  return String(n);
};

interface CountsState {
  totals: ColumnTotals;
  unsub: (() => void) | null;
}

const countsState = new WeakMap<object, CountsState>();

export class StickyCounts extends Component<Record<string, never>> {
  private state(): CountsState {
    let s = countsState.get(this);
    if (!s) {
      s = {totals: $columnTotals.get(), unsub: null};
      countsState.set(this, s);
    }
    return s;
  }

  constructor(host: HTMLElement) {
    super(host, {} as Record<string, never>);
    const s = this.state();
    s.unsub = $columnTotals.subscribe((next) => {
      const cur = this.state();
      if (next === cur.totals) return;
      cur.totals = next;
      this.update({});
    });
  }

  render(): void {
    const s = this.state();
    this.el.innerHTML = `<dl class="sticky-counts" aria-label="管线计数">
      ${SLOTS.map(
        (slot, i) => `${i > 0 ? '<span class="sticky-counts__sep" aria-hidden="true">·</span>' : ""}
          <div class="sticky-counts__group" data-slot="${escapeAttr(slot.id)}">
            <dt class="sticky-counts__label">${escapeHtml(slot.label)}</dt>
            <dd class="sticky-counts__value mono">${escapeHtml(fmt(s.totals[slot.id]))}</dd>
          </div>`
      ).join("")}
    </dl>`;
  }

  override destroy(): void {
    const s = this.state();
    if (s.unsub) {
      s.unsub();
      s.unsub = null;
    }
    super.destroy();
  }
}

export const mountStickyCounts = (host: HTMLElement): StickyCounts =>
  new StickyCounts(host);
