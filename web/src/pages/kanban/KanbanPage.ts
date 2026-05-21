/**
 * KanbanPage — assembles the 5 columns + their headers + their lists
 * into the main `<main id="kanban">` host. S2 day-2 scope.
 *
 * Architecture:
 *   - Subscribes to `$columns`, `$activeDomain`, `$domainCatalog`
 *   - Computes a per-column `breakdown` (only meaningful when activeDomain
 *     is `__all__`)
 *   - Owns one `ColumnHeader` + one `List<ColumnItem>` per column
 *   - Each List receives a `renderItem` that builds a `KanCard` and returns
 *     the article element
 *   - On item activate, today (day-2) only `console.log`s; day-3 will
 *     route to the SplitDrawer
 *
 * Re-render strategy:
 *   We do a full `update({})` on this component when any input store
 *   changes. The Component base class clears every listener it registered
 *   and re-runs `render()`. Inner components (ColumnHeader, List, KanCard)
 *   are NOT shared instances — they're recreated on every render. This is
 *   fine at our scale: column counts are bounded (5 columns × ≤ ~50 visible
 *   cards = ≤ 250 mounts) and DOM creation is amortised under 16ms in dev.
 *   Day-2's virtualizer eliminates the larger N hazard.
 *
 * Why this isn't a "smart container" + "dumb columns":
 *   The container/presentation split would force ColumnHeader + List to
 *   accept identical data props as separate trees. We'd duplicate
 *   `ColumnId` mappings and re-render coordination across 5 children
 *   each turn. A single subscriber here is simpler — and the column
 *   internals are still pure components driven only by props.
 */

import {Component} from "../../lib/component";
import {escapeAttr} from "../../lib/escape";

import {ColumnHeader} from "../../components/column-header/ColumnHeader";
import type {
  ColumnHeaderBreakdownRow,
  ColumnHeaderFilterDetail,
  ColumnId
} from "../../components/column-header/ColumnHeader";
import {KanCard} from "../../components/kan-card/KanCard";
import type {
  KanCardActivateDetail,
  KanCardKind,
  KanCardProps,
  KanCardQuickActionDetail,
  KanCardSelectToggleDetail
} from "../../components/kan-card/KanCard";
import {toast} from "../../components/toast/Toast";
import {List} from "../../components/list/List";
import {BatchActionBar} from "../../components/batch-action-bar/BatchActionBar";
import type {BatchActionDetail} from "../../components/batch-action-bar/BatchActionBar";

import {router} from "../../router";
import {$activeDomain, $domainCatalog, $columns} from "../../store";
import type {ColumnItem, ColumnSnapshot} from "../../types/columns";
import type {DomainId, StateId} from "../../types/index";

interface ColumnDef {
  id: ColumnId;
  label: string;
  ariaLabel: string;
  emptyText: string;
}

const COLUMNS: ReadonlyArray<ColumnDef> = [
  {id: "pool", label: "热点池", ariaLabel: "热点池列表", emptyText: "暂无热点"},
  {
    id: "generating",
    label: "生成管线",
    ariaLabel: "生成管线列表",
    emptyText: "无任务在跑"
  },
  {id: "review", label: "待审核", ariaLabel: "待审核列表", emptyText: "无待审条目"},
  {id: "queue", label: "发布排期", ariaLabel: "发布排期列表", emptyText: "无排期项"},
  {id: "failed", label: "异常", ariaLabel: "异常列表", emptyText: "无异常"}
];

const ALL_DOMAINS: ReadonlyArray<DomainId> = [
  "senior-life",
  "family-cooking",
  "retirement-life",
  "mobile-tutor",
  "anti-scam"
];

/** Compute a domain → count breakdown for a single column's items. */
const computeBreakdown = (
  items: ReadonlyArray<ColumnItem>
): ReadonlyArray<ColumnHeaderBreakdownRow> => {
  const map = new Map<DomainId, number>();
  for (const it of items) {
    const d = (it.domainId as DomainId) ?? "senior-life";
    map.set(d, (map.get(d) ?? 0) + 1);
  }
  // Stable order matches ALL_DOMAINS so two adjacent columns don't shuffle.
  const out: ColumnHeaderBreakdownRow[] = [];
  for (const d of ALL_DOMAINS) {
    const c = map.get(d) ?? 0;
    if (c > 0) out.push({domain: d, count: c});
  }
  return out;
};

/** Selection key — kind+id. Identical scheme to List getKey. */
const selectionKey = (kind: KanCardKind, id: string): string => `${kind}:${id}`;

/**
 * Extract a card's display title from a ColumnItem. Mirrors the logic
 * inside toCardProps so the filter matches against the same string the
 * user sees on the card.
 */
const titleOf = (item: ColumnItem): string => {
  if (item.kind === "topic") return item.data.title;
  if (item.kind === "entry") {
    const meta = item.data.metadata as Record<string, unknown> | null | undefined;
    return typeof meta?.title === "string"
      ? (meta.title as string)
      : `条目 ${item.data.id.slice(0, 8)}`;
  }
  const j = item.data;
  return typeof j.request?.topic === "string"
    ? (j.request.topic as string)
    : `任务 ${j.id.slice(0, 8)}`;
};

/**
 * Filter predicate: case-insensitive substring match against the card
 * title. Trim leading/trailing whitespace from the query so a user who
 * pastes an idea with stray spaces still gets matches. Returns true on
 * empty filter so callers don't need a second null-check.
 */
const itemMatchesFilter = (item: ColumnItem, filter: string): boolean => {
  const q = filter.trim().toLowerCase();
  if (!q) return true;
  const title = titleOf(item).toLowerCase();
  return title.includes(q);
};

/** Map a `ColumnItem` into the props one `KanCard` needs. */
const toCardProps = (item: ColumnItem, selected: boolean): KanCardProps => {
  const kind: KanCardKind = item.kind;
  const domain = item.domainId as DomainId;
  if (item.kind === "topic") {
    const t = item.data;
    const meta = t.metadata as Record<string, unknown> | null | undefined;
    const tier = typeof meta?.tier === "string" ? (meta.tier as KanCardProps["tier"]) : undefined;
    return {
      id: t.id,
      kind,
      title: t.title,
      // Topics are a "queued" idea pre-generation. Status is informational.
      state: "pending" as StateId,
      domain,
      tier,
      updatedAt: t.createdAt
    };
  }
  if (item.kind === "entry") {
    const e = item.data;
    const meta = e.metadata as Record<string, unknown> | null | undefined;
    const retry = typeof meta?.retryCount === "number" ? meta.retryCount : 0;
    const complianceCount =
      typeof meta?.complianceCount === "number" ? meta.complianceCount : 0;
    return {
      id: e.id,
      kind,
      title: typeof meta?.title === "string" ? (meta.title as string) : `条目 ${e.id.slice(0, 8)}`,
      state: e.status as StateId,
      domain,
      retryCount: retry,
      complianceCount,
      scheduledAt: e.scheduledAt ?? null,
      updatedAt: e.updatedAt,
      selected
    };
  }
  // job
  const j = item.data;
  const title =
    typeof j.request?.topic === "string"
      ? (j.request.topic as string)
      : `任务 ${j.id.slice(0, 8)}`;
  return {
    id: j.id,
    kind,
    title,
    state: j.status as StateId,
    domain,
    updatedAt: j.updatedAt
  };
};

/**
 * Internal mutable state. Held off-class via WeakMap to dodge the
 * TC39 `useDefineForClassFields` ordering trap that would otherwise
 * clobber values written by render() before the parent constructor's
 * field-install pass completes. Same trick used by `List.ts`.
 */
/**
 * One selected card in the batch-selection set. We keep the original
 * `ColumnItem` reference (not just the id) so the BatchActionBar's
 * `state` can be derived without a second store lookup.
 */
interface SelectedEntry {
  id: string;
  kind: KanCardKind;
  state: StateId;
  /** The selection key in `${kind}:${id}` form — matches List.getKey. */
  key: string;
}

interface KanbanState {
  columns: ColumnSnapshot;
  activeDomain: DomainId;
  lists: Map<ColumnId, List<ColumnItem>>;
  storeUnsubs: Array<() => void>;
  /** Selection set keyed by `${kind}:${id}`. */
  selection: Map<string, SelectedEntry>;
  /** Mounted BatchActionBar instance (null when selection is empty). */
  batchBar: BatchActionBar | null;
  /** Body-level host element for the floating bar. */
  batchBarHost: HTMLElement | null;
  /**
   * Per-column filter query. Empty string / missing key means "no filter,
   * show all items". Stays in `state` (not store) because filters are
   * pure local UI state and shouldn't leak across page reloads or tabs.
   */
  filters: Map<ColumnId, string>;
}

const kanbanState = new WeakMap<object, KanbanState>();

export class KanbanPage extends Component<Record<string, never>> {
  /** Get-or-create the per-instance mutable state bag. */
  private state(): KanbanState {
    let s = kanbanState.get(this);
    if (!s) {
      s = {
        columns: $columns.get(),
        activeDomain: $activeDomain.get(),
        lists: new Map(),
        storeUnsubs: [],
        selection: new Map(),
        batchBar: null,
        batchBarHost: null,
        filters: new Map()
      };
      kanbanState.set(this, s);
    }
    return s;
  }

  constructor(host: HTMLElement) {
    super(host, {} as Record<string, never>);
    // After super() the first render completed using state()'s
    // freshly-initialised values. Now wire the subscribers.
    const s = this.state();
    s.storeUnsubs.push(
      $columns.subscribe((next) => {
        const cur = this.state();
        if (next === cur.columns) return;
        cur.columns = next;
        // Prune selection entries whose underlying ColumnItem is no longer
        // in the snapshot (e.g., another client approved it). Done before
        // update() so the re-render picks up the new selection state.
        this.pruneOrphanedSelection(next);
        this.update({});
        this.mountOrUpdateBatchBar();
      }),
      $activeDomain.subscribe((next) => {
        const cur = this.state();
        if (next === cur.activeDomain) return;
        cur.activeDomain = next;
        // Domain switch invalidates batch selection — the cards shown
        // will change entirely, so any prior selection is moot.
        cur.selection.clear();
        this.update({});
        this.mountOrUpdateBatchBar();
      }),
      $domainCatalog.subscribe(() => {
        // Catalog changes are rare (deploy-time) but we still want
        // ColumnHeader to refresh its breakdown labels. Cheap update.
        this.update({});
      })
    );
  }

  render(): void {
    const s = this.state();
    // Tear down inner List instances before we drop their DOM hosts.
    for (const l of s.lists.values()) l.destroy();
    s.lists.clear();

    this.el.innerHTML = `<section class="kanban-page" data-active-domain="${escapeAttr(
      s.activeDomain
    )}">
  ${COLUMNS.map(
    (c) => `<section class="kanban-page__column" data-column="${escapeAttr(c.id)}">
    <div data-slot="header-${escapeAttr(c.id)}"></div>
    <div data-slot="list-${escapeAttr(c.id)}" class="kanban-page__list-host"></div>
  </section>`
  ).join("")}
</section>`;

    for (const def of COLUMNS) {
      this.mountColumn(def);
    }
  }

  private mountColumn(def: ColumnDef): void {
    const s = this.state();
    const rawItems = s.columns[def.id];
    // `filterOpen` distinguishes "filter mode active" (string value, even if empty)
    // from "filter closed" (Map has no key for this column).
    const filterValue = s.filters.get(def.id);
    const filterOpen = typeof filterValue === "string";
    const filter = filterValue ?? "";
    const items = filter
      ? rawItems.filter((it) => itemMatchesFilter(it, filter))
      : rawItems;
    const headerHost = this.el.querySelector<HTMLElement>(
      `[data-slot='header-${def.id}']`
    );
    const listHost = this.el.querySelector<HTMLElement>(
      `[data-slot='list-${def.id}']`
    );
    if (!headerHost || !listHost) return;

    // Breakdown uses the FILTERED items so the user can see the domain
    // split of what's currently visible — matches "0-second visibility"
    // even under an active filter.
    const breakdown =
      s.activeDomain === "__all__" ? computeBreakdown(items) : undefined;

    const header = new ColumnHeader(headerHost, {
      columnId: def.id,
      label: def.label,
      total: items.length,
      originalTotal: rawItems.length,
      activeDomain: s.activeDomain,
      breakdown,
      catalog: $domainCatalog.get(),
      // Pass undefined when filter is closed; an empty string puts the
      // header into input mode (typed contract — see ColumnHeader render).
      filter: filterOpen ? filter : undefined
    });

    // Listen for filter events — header is presentational, page owns state.
    header.addEventListener("filter-open", () => this.onFilterOpen(def.id));
    header.addEventListener("filter-change", (ev) => {
      const detail = (ev as CustomEvent<ColumnHeaderFilterDetail>).detail;
      this.onFilterChange(detail.columnId, detail.value);
    });
    header.addEventListener("filter-clear", () => this.onFilterClear(def.id));

    const empty = document.createElement("p");
    empty.className = "list__empty";
    empty.textContent = filter
      ? `没有匹配「${filter}」的项`
      : def.emptyText;

    const list = new List<ColumnItem>(listHost, {
      items,
      getKey: (item) => selectionKey(item.kind, item.data.id),
      estimateSize: 84,
      ariaLabel: def.ariaLabel,
      emptyState: empty,
      renderItem: (item) => this.renderCard(item),
      onItemActivate: (item) => this.onActivate(item)
    });
    s.lists.set(def.id, list);
  }

  /**
   * Look up whether an item is currently in the selection set. Cheap —
   * the selection size is bounded by the user's clicks (typically ≤ 30).
   */
  private isSelected(item: ColumnItem): boolean {
    return this.state().selection.has(selectionKey(item.kind, item.data.id));
  }

  /**
   * Filter lifecycle handlers — header is presentational; page owns state.
   * All three set the per-column filter slot, then re-render the page so
   * the ColumnHeader + List both see the new value in one consistent pass.
   *
   * Map semantics:
   *   - `delete(id)`              → filter closed (label/count mode)
   *   - `set(id, "")`             → filter open, no query yet (input mounted, empty)
   *   - `set(id, "foo")`          → filter open, query "foo"
   */
  private onFilterOpen(columnId: ColumnId): void {
    const s = this.state();
    // Idempotent — clicking the count while already in filter mode is a no-op.
    if (typeof s.filters.get(columnId) === "string") return;
    s.filters.set(columnId, "");
    this.update({});
  }

  private onFilterChange(columnId: ColumnId, value: string): void {
    const s = this.state();
    // Only re-render if the value actually changed — typing into an
    // already-open input shouldn't bounce through update() for no-ops.
    if (s.filters.get(columnId) === value) return;
    s.filters.set(columnId, value);
    this.update({});
  }

  private onFilterClear(columnId: ColumnId): void {
    const s = this.state();
    if (!s.filters.has(columnId)) return;
    s.filters.delete(columnId);
    this.update({});
  }

  /**
   * Public helper used by the main.ts Esc binding. Esc clears the
   * focused column's filter (the only filter the user is interacting
   * with at that moment); if none are open it falls through and the
   * batch-selection clear path takes over. We close ALL filters rather
   * than tracking "focused" — the user's intent for Esc is "dismiss
   * whatever modal-ish state I'm in", and filters are quasi-modal.
   */
  clearAllFilters(): boolean {
    const s = this.state();
    if (s.filters.size === 0) return false;
    s.filters.clear();
    this.update({});
    return true;
  }

  /**
   * Build one card and return its outer `<article>`. The List wraps the
   * returned node with role + dataset attrs, so callers don't need to
   * manage that themselves.
   */
  private renderCard(item: ColumnItem): HTMLElement {
    const host = document.createElement("div");
    host.className = "kanban-page__card-host";
    const card = new KanCard(host, toCardProps(item, this.isSelected(item)));
    // Hover quick-actions emit a `quick-action` event from the card; we
    // turn that into a real API call here without opening the drawer.
    // Listener lives on the Component instance (EventTarget), not the
    // DOM, so listener cleanup runs through Component.destroy().
    card.addEventListener("quick-action", (ev) => {
      const detail = (ev as CustomEvent<KanCardQuickActionDetail>).detail;
      void this.runQuickAction(detail);
    });
    card.addEventListener("select-toggle", (ev) => {
      const detail = (ev as CustomEvent<KanCardSelectToggleDetail>).detail;
      this.onSelectToggle(detail);
    });
    const article = host.querySelector<HTMLElement>(".kan-card");
    return article ?? host;
  }

  /**
   * Selection toggle handler — replaces selection when the user touches
   * a card whose state doesn't match the current selection's homogeneous
   * state, otherwise toggles membership.
   *
   * Why replace-on-state-mismatch instead of reject?
   *   The mental model is "what action do I want to run on these?". If
   *   the user clicks a `failed` card while holding a `ready` selection,
   *   they almost certainly want to switch contexts — silently rejecting
   *   would look broken. We also show a one-line toast so the switch is
   *   not surprising.
   */
  private onSelectToggle(detail: KanCardSelectToggleDetail): void {
    const s = this.state();
    const key = selectionKey(detail.kind, detail.id);

    // Removing — always allowed; just delete and re-sync.
    if (!detail.selected) {
      s.selection.delete(key);
      this.syncSelection();
      return;
    }

    // Adding — first compute the current homogeneous state (if any).
    const currentState = this.currentSelectionState();
    if (currentState && currentState !== detail.state) {
      // State mismatch — replace selection with the new card and toast.
      s.selection.clear();
      s.selection.set(key, {
        id: detail.id,
        kind: detail.kind,
        state: detail.state,
        key
      });
      toast(`已切换批量选择上下文 → ${this.stateLabel(detail.state)}`, {kind: "info"});
      this.syncSelection();
      return;
    }

    s.selection.set(key, {
      id: detail.id,
      kind: detail.kind,
      state: detail.state,
      key
    });
    this.syncSelection();
  }

  /** Return the common state across the selection, or null if empty. */
  private currentSelectionState(): StateId | null {
    const s = this.state();
    for (const v of s.selection.values()) return v.state;
    return null;
  }

  private stateLabel(state: StateId): string {
    if (state === "ready") return "待审核";
    if (state === "failed") return "异常";
    return state;
  }

  /**
   * Reconcile DOM with the selection set:
   *   - re-render visible cards so their checkbox / data-selected attr matches
   *   - mount/unmount the BatchActionBar
   *
   * Uses a full `update({})` to leverage Component's listener-cleanup pass;
   * the lists rebuild themselves but the cost is small at our scale (≤ 250
   * cards mounted at a time).
   */
  private syncSelection(): void {
    this.update({});
    this.mountOrUpdateBatchBar();
  }

  /**
   * Drop selection entries whose underlying ColumnItem no longer exists
   * in the snapshot. Also drop entries whose state has changed (e.g.,
   * `ready` → `scheduled`), since the BatchActionBar's actions wouldn't
   * apply to them anymore.
   */
  private pruneOrphanedSelection(snapshot: ColumnSnapshot): void {
    const s = this.state();
    if (s.selection.size === 0) return;

    // Build a (kind, id) → state lookup from the snapshot.
    const stateByKey = new Map<string, StateId>();
    for (const col of Object.values(snapshot)) {
      for (const item of col) {
        const key = selectionKey(item.kind, item.data.id);
        // Re-derive the state the same way toCardProps does.
        if (item.kind === "entry") {
          stateByKey.set(key, item.data.status as StateId);
        } else if (item.kind === "job") {
          stateByKey.set(key, item.data.status as StateId);
        } else {
          stateByKey.set(key, "pending" as StateId);
        }
      }
    }

    for (const [key, entry] of s.selection.entries()) {
      const fresh = stateByKey.get(key);
      if (fresh === undefined) {
        s.selection.delete(key);
        continue;
      }
      if (fresh !== entry.state) {
        s.selection.delete(key);
      }
    }
  }

  /**
   * Select-all-in-column. Public so main.ts can wire `Mod+a` to it.
   *
   * Behaviour:
   *   - Take the (filtered) items array for the column
   *   - Pick out items whose state matches the batch-action vocabulary
   *     (entry kind in `ready` or `failed` state — same gate as KanCard
   *     renders the select checkbox for)
   *   - If the selection is currently empty OR matches the same state as
   *     these items, append them. Otherwise REPLACE — same homogeneity
   *     rule as a single-card add.
   *   - No-op when the column has zero selectable items (e.g., pool /
   *     generating / queue / publishing).
   *
   * Returns `true` when at least one item was added to the selection;
   * the caller can use this to decide whether to show a toast or
   * preventDefault on the originating keystroke.
   */
  selectAllInColumn(columnId: ColumnId): boolean {
    const s = this.state();
    const rawItems = s.columns[columnId];
    if (!rawItems || rawItems.length === 0) return false;

    // Respect the active filter — selecting hidden cards would surprise
    // the user. (`itemMatchesFilter` returns true on empty filter so the
    // no-filter case still works.)
    const filter = s.filters.get(columnId) ?? "";
    const visibleItems = filter
      ? rawItems.filter((it) => itemMatchesFilter(it, filter))
      : rawItems;

    // Selectable items only — entries with batch-actionable state.
    const targets: ColumnItem[] = [];
    let firstState: StateId | null = null;
    for (const it of visibleItems) {
      if (it.kind !== "entry") continue;
      const state = it.data.status as StateId;
      if (state !== "ready" && state !== "failed") continue;
      if (firstState === null) firstState = state;
      if (state !== firstState) continue; // skip cross-state in same column
      targets.push(it);
    }

    if (targets.length === 0 || firstState === null) return false;

    // Reconcile with existing selection's state. If mismatch, replace.
    const currentState = this.currentSelectionState();
    if (currentState && currentState !== firstState) {
      s.selection.clear();
      toast(`已切换批量选择上下文 → ${this.stateLabel(firstState)}`, {kind: "info"});
    }

    let added = 0;
    for (const it of targets) {
      const key = selectionKey(it.kind, it.data.id);
      if (s.selection.has(key)) continue;
      s.selection.set(key, {
        id: it.data.id,
        kind: it.kind,
        state: firstState,
        key
      });
      added += 1;
    }

    if (added === 0) return false;
    this.syncSelection();
    return true;
  }

  /** Public clear — used by Esc hotkey wired in main.ts. */
  clearSelection(): void {
    const s = this.state();
    if (s.selection.size === 0) return;
    s.selection.clear();
    this.syncSelection();
  }

  /**
   * Mount the BatchActionBar lazily into a body-level host. Update its
   * props on every selection change. Tear it down when selection empties.
   */
  private mountOrUpdateBatchBar(): void {
    const s = this.state();
    const state = this.currentSelectionState();
    const ids = Array.from(s.selection.values()).map((v) => v.id);

    if (ids.length === 0 || !state) {
      if (s.batchBar) {
        s.batchBar.destroy();
        s.batchBar = null;
      }
      if (s.batchBarHost && s.batchBarHost.parentElement) {
        s.batchBarHost.remove();
      }
      s.batchBarHost = null;
      return;
    }

    if (!s.batchBarHost) {
      const host = document.createElement("div");
      host.id = "batch-action-bar-host";
      document.body.appendChild(host);
      s.batchBarHost = host;
    }

    if (!s.batchBar) {
      s.batchBar = new BatchActionBar(s.batchBarHost, {ids, state});
      s.batchBar.addEventListener("action", (ev) => {
        const detail = (ev as CustomEvent<BatchActionDetail>).detail;
        void this.runBatchAction(detail);
      });
      s.batchBar.addEventListener("clear", () => this.clearSelection());
    } else {
      s.batchBar.update({ids, state});
    }
  }

  /**
   * Batch action dispatcher — runs the API call for each id in parallel
   * and reports an aggregated success/failure toast. On all-success the
   * selection clears; on partial failure the failing ids stay selected so
   * the user can retry / inspect.
   */
  private async runBatchAction(detail: BatchActionDetail): Promise<void> {
    const endpoint = this.batchEndpointFor(detail.action);
    if (!endpoint) {
      toast(`暂不支持的批量操作：${detail.action}`, {kind: "err"});
      return;
    }
    const results = await Promise.allSettled(
      detail.ids.map(async (id) => {
        const res = await fetch(
          `/api/schedule/${encodeURIComponent(id)}/${endpoint}`,
          {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: "{}"
          }
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return id;
      })
    );
    const succeeded = results.filter((r) => r.status === "fulfilled").length;
    const failed = results.length - succeeded;

    if (failed === 0) {
      toast(`已批量${this.actionLabel(detail.action)} ${succeeded} 条`, {kind: "ok"});
      this.clearSelection();
      return;
    }

    // Partial — drop the succeeded ones from the selection, keep failures.
    const s = this.state();
    results.forEach((r, idx) => {
      if (r.status === "fulfilled") {
        const id = detail.ids[idx];
        if (id) s.selection.delete(selectionKey("entry", id));
      }
    });
    toast(
      `${this.actionLabel(detail.action)}：成功 ${succeeded} / 失败 ${failed}`,
      {kind: "warn"}
    );
    this.syncSelection();
  }

  private batchEndpointFor(action: BatchActionDetail["action"]): string | null {
    switch (action) {
      case "approve":
        return "approve";
      case "reject":
        return "reject";
      case "revive":
        return "revive";
      case "abandon":
        return "abandon";
      default:
        return null;
    }
  }

  private actionLabel(action: BatchActionDetail["action"]): string {
    switch (action) {
      case "approve":
        return "通过";
      case "reject":
        return "驳回";
      case "revive":
        return "复活";
      case "abandon":
        return "放弃";
    }
  }

  /**
   * Quick-action dispatcher (hover-revealed inline buttons).
   *
   * Direct API calls, no drawer round-trip. Confirms destructive actions
   * (abandon) via window.confirm — approve/revive/reject are reversible
   * enough that a single click is fine.
   *
   * Idempotency: API calls hit the same endpoints the drawer uses, so a
   * concurrent drawer-side approve + quick-action-approve collapses to
   * one transition on the backend.
   */
  private async runQuickAction(
    detail: KanCardQuickActionDetail
  ): Promise<void> {
    const id = encodeURIComponent(detail.id);
    try {
      if (detail.action === "approve") {
        const res = await fetch(`/api/schedule/${id}/approve`, {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: "{}"
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        toast("已通过 → 进入排期", {kind: "ok"});
        return;
      }
      if (detail.action === "reject") {
        // Reject needs a reason — open drawer to capture it rather than
        // silent rejection. This is the one quick-action that bounces
        // through the drawer.
        router.setDrawer({entryId: detail.id, tab: "overview"});
        return;
      }
      if (detail.action === "revive") {
        const res = await fetch(`/api/schedule/${id}/revive`, {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: "{}"
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        toast("已复活，等待自动重试", {kind: "ok"});
        return;
      }
      if (detail.action === "abandon") {
        if (
          !window.confirm("永久放弃这条？失败记录会保留但不再自动重试。")
        ) {
          return;
        }
        const res = await fetch(`/api/schedule/${id}/abandon`, {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: "{}"
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        toast("已永久放弃", {kind: "info"});
        return;
      }
    } catch (err) {
      toast(
        `操作失败：${err instanceof Error ? err.message : String(err)}`,
        {kind: "err"}
      );
    }
  }

  /**
   * S3: entry/job click → open the SplitDrawer via `router.setDrawer`.
   *
   * Topic click STILL falls back to the legacy `/` page (BP-7 retained
   * for topics only): in S3 we ship the drawer but NOT the "promote
   * topic → job" action. That stays on the legacy dashboard until a
   * later sprint lands the dedicated POST endpoint. Once promote-to-job
   * exists this whole branch flips to a `setDrawer` call too.
   *
   * Why we use the entry/job id directly as `entryId`:
   *   The drawer hash schema is `entry/<id>` regardless of whether the
   *   underlying record is a `ScheduleEntry` or a standalone `Job`. The
   *   mount.ts adapter looks both up by id at render time. This keeps
   *   the URL contract stable as we add more record types later.
   */
  private onActivate(item: ColumnItem): void {
    const detail: KanCardActivateDetail = {
      id: item.data.id,
      kind: item.kind
    };
    if (item.kind === "topic") {
      // No drawer for topics yet — fall back to legacy / so the operator
      // can still act. Replace with a setDrawer call after promote-to-job
      // lands.
      window.location.href = `/?topic=${encodeURIComponent(detail.id)}`;
      return;
    }
    // Entry / job → open the SplitDrawer with the default tab.
    router.setDrawer({entryId: detail.id, tab: "overview"});
  }

  override destroy(): void {
    const s = this.state();
    for (const unsub of s.storeUnsubs) unsub();
    s.storeUnsubs = [];
    for (const l of s.lists.values()) l.destroy();
    s.lists.clear();
    if (s.batchBar) {
      s.batchBar.destroy();
      s.batchBar = null;
    }
    if (s.batchBarHost && s.batchBarHost.parentElement) {
      s.batchBarHost.remove();
    }
    s.batchBarHost = null;
    s.selection.clear();
    super.destroy();
  }
}

/**
 * Convenience entry that boot-side code calls. Returns the page instance
 * so a future hot-reload / test harness can `destroy()` it.
 */
export const mountKanban = (host: HTMLElement): KanbanPage => new KanbanPage(host);
