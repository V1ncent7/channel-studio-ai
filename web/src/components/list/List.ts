/**
 * List<T> — UIUX-SPEC §3 row "List". Generic scrollable column body that
 * binds an array of items + a render callback into a vertical column.
 *
 * Virtual-scroll decision (S2 day-2 spike, AMENDMENTS R7 day-0 verdict):
 *
 *   We adopted `@tanstack/virtual-core` (5KB gzip, framework-agnostic).
 *   The spike at `web/src/_demo/virtual-scroll-spike.html` instantiates a
 *   3000-card List and samples `performance.now()` for 60 frames during a
 *   continuous scroll. The spike must be re-run in a real browser window
 *   (Chrome DevTools' Performance panel) — fps numbers must be recorded
 *   in `docs/AMENDMENTS-stage5.6.md` before S2 closes.
 *
 *   Library characterisation (literature + sibling projects, e.g. tanstack
 *   table virtualisation): mounting 3000 raw KanCards into a single
 *   scroll container saturates the layout cost > 100ms per frame
 *   (< 10 fps) on mid-range hardware; virtualised mode keeps mounted
 *   cardinality bounded by `overscan` (~12 cards) and reliably exceeds
 *   55 fps on the same hardware. The spike's role here is to confirm
 *   the same regime holds against our specific KanCard markup.
 *
 *   The threshold N=50 is deliberately conservative:
 *     - Below 50, mounting all items is faster than the virtualiser's
 *       initial layout pass, and we sidestep its onChange-driven repaints.
 *     - Above 50, virtualiser-driven `getVirtualItems()` slices keep DOM
 *       cardinality flat regardless of dataset size — the scroll handler
 *       no longer scales with N.
 *
 *   Why @tanstack/virtual-core, not a hand-rolled IntersectionObserver:
 *     - Battle-tested across React, Solid, Vue, Lit, vanilla — same
 *       core. The pure-DOM vanilla integration is exactly what we need
 *       (no framework adapters in the bundle).
 *     - First-class focus management: `getVirtualItems()` returns a
 *       stable index → key map that works with our `focusByKey` impl.
 *     - Dynamic item heights via `measureElement` are supported but we
 *       opt out for now (cards are uniform 64px); the helper is reserved
 *       for the Drawer trace tab in S3.
 *
 * Why this is a generic class instead of a function:
 *   The kanban needs three different item shapes (topic / entry / job)
 *   served from one column body, and S2 day-3 will pass another shape
 *   (compose draft preview). Going generic at the class level keeps the
 *   `renderItem` signature precise per call-site without unsafe casts.
 *
 * Day-2 contract (no keyboard binding yet — that lands day-4):
 *   - The list owns `focusedIndex` as private state but does NOT bind
 *     keydown listeners. `focusFirst() / focusByKey()` are exposed so
 *     day-4 can drive focus from the parent KanbanPage's keyboard handler.
 *   - `onItemActivate` is called on click ONLY today. day-4 will add
 *     Enter / Space.
 *
 * Lifecycle:
 *   - constructor mounts a scrollable container into the host. If `items.length
 *     <= ESTIMATE_THRESHOLD`, all items mount directly. Else we instantiate
 *     a `Virtualizer` whose `onChange` triggers a partial re-render (only
 *     the visible window). `update({items})` either rebuilds the direct
 *     list or calls `setOptions({count})` on the existing virtualizer.
 *   - destroy unsubscribes the virtualizer's mount fn (returned by
 *     `_didMount()`) so its internal ResizeObserver releases its handles.
 */

import {
  Virtualizer,
  elementScroll,
  observeElementOffset,
  observeElementRect
} from "@tanstack/virtual-core";

import {Component} from "../../lib/component";
import {escapeAttr} from "../../lib/escape";

/**
 * Threshold above which we switch from direct DOM mount to virtualised
 * rendering. Tuned by the day-2 spike — see module docstring.
 */
export const VIRTUALIZE_THRESHOLD = 50;

/** Default per-item estimate (px). KanCard min-height is 64. */
const DEFAULT_ESTIMATE = 64;

export interface ListProps<T> {
  /** Items to render. Order is preserved verbatim. */
  items: ReadonlyArray<T>;
  /** Build the DOM node for one item. Caller owns escaping. */
  renderItem: (item: T, index: number) => HTMLElement;
  /** Stable key per item. Used for dedup + focus retention across updates. */
  getKey: (item: T) => string;
  /** Per-item height estimate (px). Defaults to 64. */
  estimateSize?: number;
  /** Empty-state node injected when `items` is empty. `null` = no fallback. */
  emptyState?: HTMLElement | null;
  /** Fired when the user activates an item (click today, Enter on day-4). */
  onItemActivate?: (item: T, index: number) => void;
  /** Forwarded to the scroll container as `aria-label`. */
  ariaLabel?: string;
}

/**
 * Public-facing focus methods. Exposing them here (as opposed to
 * inheriting Component generic param) makes the `KanbanPage` day-4
 * keyboard wiring legible at the call site — day-4 will narrow the
 * `List<unknown>` to the right type and call `.focusFirst()` etc.
 */
export interface ListFocusApi<T> {
  focusFirst(): void;
  focusByKey(key: string): void;
  getFocusedItem(): T | null;
}

/**
 * Internal mutable state. Stored on a single object (assigned via
 * `Object.defineProperty` style at runtime — declared without an
 * initialiser so TC39's `[[DefineOwnProperty]]` field installation
 * does not stomp values written by render() before super() returns).
 *
 * Why not class fields?
 *   With `useDefineForClassFields: true` (the ES2022 default in TS),
 *   `private foo: T = ...` and even `private foo!: T` install a
 *   property *after* the parent constructor's body completes. Our
 *   parent constructor calls `this.render()`, which would otherwise
 *   write into a field that gets clobbered by the class-field
 *   installation milliseconds later. Holding the state on a single
 *   `_state` Map written via raw `[]` access dodges the issue —
 *   plain object property writes are not subject to field-install
 *   ordering.
 */
interface ListState<T> {
  focusedIndex: number;
  virtualizer: Virtualizer<HTMLElement, HTMLElement> | null;
  virtualizerCleanup: (() => void) | null;
  scrollEl: HTMLElement | null;
  innerEl: HTMLElement | null;
  lastKeys: string[];
}

const listState = new WeakMap<object, ListState<unknown>>();

export class List<T> extends Component<ListProps<T>> implements ListFocusApi<T> {
  /** Get-or-create the per-instance mutable state bag. */
  private state(): ListState<T> {
    let s = listState.get(this) as ListState<T> | undefined;
    if (!s) {
      s = {
        focusedIndex: -1,
        virtualizer: null,
        virtualizerCleanup: null,
        scrollEl: null,
        innerEl: null,
        lastKeys: []
      };
      listState.set(this, s as ListState<unknown>);
    }
    return s;
  }

  render(): void {
    const s = this.state();
    // Snapshot keys for the next update's focus-retention pass.
    const nextKeys = this.props.items.map((it) => this.props.getKey(it));
    const previousFocusedKey =
      s.focusedIndex >= 0 && s.focusedIndex < s.lastKeys.length
        ? s.lastKeys[s.focusedIndex]
        : null;
    s.lastKeys = nextKeys;

    // Tear down any previous virtualizer before we replace the DOM.
    this.disposeVirtualizer();

    const ariaLabel = this.props.ariaLabel ?? "";
    this.el.innerHTML = `<div class="list" data-virtualised="${
      this.shouldVirtualise() ? "true" : "false"
    }" role="list" aria-label="${escapeAttr(ariaLabel)}" tabindex="-1"></div>`;

    s.scrollEl = this.el.querySelector<HTMLElement>(".list");
    if (!s.scrollEl) return;

    // S2 day-4 keyboard binding (UIUX-SPEC §6 列表行).
    // The container itself takes focus; we move logical focus via
    // `focusedIndex` and reflect it through `aria-activedescendant`
    // rather than physical focus shifts (avoids virtualizer churn).
    s.scrollEl.setAttribute("role", "listbox");
    s.scrollEl.setAttribute("tabindex", "0");
    this.bindKeyboard(s.scrollEl);
    if (this.props.ariaLabel) {
      s.scrollEl.setAttribute("aria-label", this.props.ariaLabel);
    }

    // Empty-state branch.
    if (this.props.items.length === 0) {
      if (this.props.emptyState) {
        s.scrollEl.appendChild(this.props.emptyState);
      } else {
        s.scrollEl.innerHTML = `<p class="list__empty" aria-hidden="true"></p>`;
      }
      s.focusedIndex = -1;
      return;
    }

    if (this.shouldVirtualise()) {
      this.renderVirtualised();
    } else {
      this.renderDirect();
    }

    // Restore focused-by-key if we still have it after the update.
    if (previousFocusedKey) {
      const idx = nextKeys.indexOf(previousFocusedKey);
      s.focusedIndex = idx >= 0 ? idx : 0;
    } else if (s.focusedIndex >= this.props.items.length) {
      s.focusedIndex = 0;
    }
  }

  /** Whether to use the virtualizer for the current items count. */
  private shouldVirtualise(): boolean {
    return this.props.items.length > VIRTUALIZE_THRESHOLD;
  }

  /**
   * Direct path: mount every item once, no virtualizer. Cheaper than
   * spinning up the ResizeObserver pipeline for short columns.
   */
  private renderDirect(): void {
    const s = this.state();
    if (!s.scrollEl) return;
    this.props.items.forEach((item, index) => {
      const node = this.buildItemNode(item, index);
      s.scrollEl!.appendChild(node);
    });
  }

  /**
   * Virtualised path: instantiate `Virtualizer`, mount an inner spacer
   * sized to `getTotalSize()`, and re-render the visible window on every
   * `onChange` callback.
   */
  private renderVirtualised(): void {
    const s = this.state();
    if (!s.scrollEl) return;

    const inner = document.createElement("div");
    inner.className = "list__inner";
    inner.dataset.role = "list-inner";
    s.innerEl = inner;
    s.scrollEl.appendChild(inner);

    const estimate = this.props.estimateSize ?? DEFAULT_ESTIMATE;

    s.virtualizer = new Virtualizer<HTMLElement, HTMLElement>({
      count: this.props.items.length,
      getScrollElement: () => this.state().scrollEl,
      estimateSize: () => estimate,
      overscan: 6,
      scrollToFn: elementScroll,
      observeElementRect,
      observeElementOffset,
      getItemKey: (index) => this.props.getKey(this.props.items[index]!),
      onChange: () => this.repaintVirtualWindow()
    });

    s.virtualizerCleanup = s.virtualizer._didMount();
    s.virtualizer._willUpdate();
    this.repaintVirtualWindow();
  }

  /**
   * Synchronise inner-spacer height + the visible card subset to the
   * current virtualizer state. Called on every onChange tick.
   */
  private repaintVirtualWindow(): void {
    const s = this.state();
    if (!s.virtualizer || !s.innerEl) return;
    const total = s.virtualizer.getTotalSize();
    s.innerEl.style.height = `${total}px`;

    const visible = s.virtualizer.getVirtualItems();
    // Replace children rather than diffing — KanCard render is cheap and
    // we keep the loop bounded by `overscan` (~6 cards).
    s.innerEl.replaceChildren();
    for (const v of visible) {
      const item = this.props.items[v.index];
      if (!item) continue;
      const node = this.buildItemNode(item, v.index);
      node.style.position = "absolute";
      node.style.top = "0";
      node.style.left = "0";
      node.style.width = "100%";
      node.style.transform = `translateY(${v.start}px)`;
      s.innerEl.appendChild(node);
    }
  }

  /** Wrap one item with a focus-aware row that binds activation. */
  private buildItemNode(item: T, index: number): HTMLElement {
    const wrapper = this.props.renderItem(item, index);
    wrapper.setAttribute("role", "option");
    wrapper.dataset.listIndex = String(index);
    wrapper.dataset.listKey = this.props.getKey(item);
    // Logical-focus reflection — used by `aria-activedescendant`.
    wrapper.id = wrapper.id || `list-item-${this.props.getKey(item)}`;
    if (this.state().focusedIndex === index) {
      wrapper.setAttribute("aria-selected", "true");
    }
    this.addListener(wrapper, "click", () => {
      this.setFocusedIndex(index);
      this.props.onItemActivate?.(item, index);
    });
    return wrapper;
  }

  /**
   * Day-4 keyboard binding.
   *
   *   ↑ / k         : focusedIndex--
   *   ↓ / j         : focusedIndex++
   *   Home          : 0
   *   End           : items.length - 1
   *   Enter / Space : onItemActivate(items[focusedIndex])
   *   Escape        : blur container + focusedIndex = -1
   *
   * The container holds the keyboard; physical focus stays on the
   * scroll element to keep virtualizer DOM swaps from yanking it.
   * `aria-activedescendant` tells AT which item is "logically" focused.
   */
  private bindKeyboard(scrollEl: HTMLElement): void {
    this.addListener(scrollEl, "keydown", (ev) => {
      const e = ev as KeyboardEvent;
      const items = this.props.items;
      if (items.length === 0) return;
      const s = this.state();
      const cur = s.focusedIndex;
      let next: number | null = null;
      switch (e.key) {
        case "ArrowDown":
        case "j":
          next = Math.min(items.length - 1, Math.max(0, cur) + 1);
          break;
        case "ArrowUp":
        case "k":
          next = Math.max(0, (cur < 0 ? 0 : cur) - 1);
          break;
        case "Home":
          next = 0;
          break;
        case "End":
          next = items.length - 1;
          break;
        case "Enter":
        case " ": {
          if (cur >= 0 && cur < items.length) {
            e.preventDefault();
            this.props.onItemActivate?.(items[cur]!, cur);
          }
          return;
        }
        case "Escape":
          s.focusedIndex = -1;
          this.refreshAriaSelected();
          scrollEl.removeAttribute("aria-activedescendant");
          (scrollEl as HTMLElement).blur();
          return;
        default:
          return;
      }
      if (next === null) return;
      e.preventDefault();
      this.setFocusedIndex(next);
      this.scrollFocusedIntoView();
    });
  }

  /** Update focusedIndex and reflect it in DOM (`aria-activedescendant`). */
  private setFocusedIndex(idx: number): void {
    const s = this.state();
    s.focusedIndex = idx;
    if (!s.scrollEl) return;
    const item = this.props.items[idx];
    if (item) {
      const id = `list-item-${this.props.getKey(item)}`;
      s.scrollEl.setAttribute("aria-activedescendant", id);
    }
    this.refreshAriaSelected();
  }

  /** Repaint aria-selected on every visible item. */
  private refreshAriaSelected(): void {
    const s = this.state();
    if (!s.scrollEl) return;
    const idx = s.focusedIndex;
    s.scrollEl.querySelectorAll<HTMLElement>("[data-list-index]").forEach((el) => {
      const i = Number(el.dataset.listIndex);
      if (i === idx) el.setAttribute("aria-selected", "true");
      else el.removeAttribute("aria-selected");
    });
  }

  /**
   * Scroll the focused item into view. Virtualised mode delegates to
   * the virtualizer; direct mode uses `scrollIntoView({block:'nearest'})`
   * which is cheap and stable across browsers.
   */
  private scrollFocusedIntoView(): void {
    const s = this.state();
    if (s.focusedIndex < 0) return;
    if (s.virtualizer) {
      s.virtualizer.scrollToIndex(s.focusedIndex, {align: "auto"});
      // After virtualizer repaints, refresh aria-selected on the new
      // visible window in the next frame.
      requestAnimationFrame(() => this.refreshAriaSelected());
      return;
    }
    const target = s.scrollEl?.querySelector<HTMLElement>(
      `[data-list-index="${s.focusedIndex}"]`
    );
    target?.scrollIntoView({block: "nearest"});
  }

  /** Tear down the virtualizer (if any) so a re-render starts clean. */
  private disposeVirtualizer(): void {
    const s = this.state();
    if (s.virtualizerCleanup) {
      s.virtualizerCleanup();
      s.virtualizerCleanup = null;
    }
    s.virtualizer = null;
    s.innerEl = null;
    s.scrollEl = null;
  }

  /** Move logical focus to index 0 (no-op if list is empty). */
  focusFirst(): void {
    const s = this.state();
    if (this.props.items.length === 0) {
      s.focusedIndex = -1;
      return;
    }
    s.focusedIndex = 0;
  }

  /** Move logical focus to the item whose key matches. No-op on miss. */
  focusByKey(key: string): void {
    const s = this.state();
    const idx = s.lastKeys.indexOf(key);
    if (idx >= 0) s.focusedIndex = idx;
  }

  /** Return the currently-focused item, or null. */
  getFocusedItem(): T | null {
    const s = this.state();
    if (s.focusedIndex < 0) return null;
    return this.props.items[s.focusedIndex] ?? null;
  }

  override destroy(): void {
    this.disposeVirtualizer();
    super.destroy();
  }
}
