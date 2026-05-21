/**
 * Channel Studio — SPA entry.
 *
 * S2 day-3: full layout shell mounted. Boot sequence wires:
 *   1. CSS (reset → tokens → all component sheets + shell.css)
 *   2. fetchInitialData(domainId) — populates server-truth stores
 *   3. sseBus.connect() — opens the live stream
 *   4. router.start() — popstate ↔ $drawer hash sync
 *   5. mountRail / mountTopBar / mountCompose / mountKanban
 *
 * Why we await `fetchInitialData` but NOT `sseBus.connect`:
 *   The stores must be populated before SSE deltas arrive, otherwise
 *   a `job.update` for an existing job would synthesise a partial
 *   ClientJob (the SseBus tolerates this, but it leads to a single
 *   render flicker). Awaiting the fetch first guarantees full rows
 *   before deltas land. SSE itself is fire-and-forget — the bus
 *   handles its own state machine.
 *
 * CSS import order: reset normalises layout primitives, then tokens.css
 * publishes the design vars (and the global resets that consume them),
 * then component sheets follow alphabetically, finally `shell.css`
 * (which lays out the rail/topbar/main grid). Vite concatenates them
 * into a single bundle in import order.
 */

import "./styles/reset.css";
import "./styles/tokens.css";

import "./components/badge/Badge.css";
import "./components/batch-action-bar/BatchActionBar.css";
import "./components/column-header/ColumnHeader.css";
import "./components/compliance-line/ComplianceLine.css";
import "./components/compose/Compose.css";
import "./components/domain-pill/DomainPill.css";
import "./components/domain-selector/DomainSelector.css";
import "./components/drawer/SplitDrawer.css";
import "./components/drawer/tabs/AssetsTab.css";
import "./components/drawer/tabs/ComplianceTab.css";
import "./components/drawer/tabs/OverviewTab.css";
import "./components/drawer/tabs/PublishTab.css";
import "./components/icon/Icon.css";
import "./components/kan-card/KanCard.css";
import "./components/kbd/Kbd.css";
import "./components/list/List.css";
import "./components/progress-peek/ProgressPeek.css";
import "./components/progress-skeleton/ProgressSkeleton.css";
import "./components/rail/Rail.css";
import "./components/status-dot/StatusDot.css";
import "./components/toast/Toast.css";
import "./components/topbar/SseDot.css";
import "./components/topbar/StickyCounts.css";
import "./components/topbar/TopBar.css";
import "./pages/kanban/kanban.css";
import "./shell.css";

import {ApiError, api, fetchInitialData} from "./lib/api";
import {sseBus} from "./lib/sse";
import {toast} from "./components/toast/Toast";
import {mountCommandMenu} from "./components/command-menu";
import "./components/command-menu/CommandMenu.css";
import {mountCompose} from "./components/compose";
import {hotkey} from "./lib/hotkey";
import {mountDrawerHost} from "./components/drawer";
import {mountRail} from "./components/rail";
import {mountTopBar} from "./components/topbar";
import {mountKanban} from "./pages/kanban";
import {router} from "./router";
import {
  $activeDomain,
  $domainCatalog,
  $sseState,
  readPersistedActiveDomain,
  setActiveDomain
} from "./store";
import type {ClientDomainInfo} from "./types/api";
import type {DomainId} from "./types/index";

type FocusableColumnId = "pool" | "generating" | "review" | "queue" | "failed";

/**
 * Pick the "focused column" for keyboard batch actions. Prefers the
 * column containing `document.activeElement`; falls back to the one
 * with the most selectable cards (review or failed). Returns null when
 * neither path yields a column that has anything to batch-act on.
 *
 * Why this helper lives in main.ts instead of KanbanPage:
 *   The selection of "which column is the user looking at" is a global
 *   UI concern (the hotkey is registered at the document level). Keeping
 *   it next to the hotkey registration keeps the contract obvious — if
 *   we later add a sidebar that also reports focus, the same fn is the
 *   single point to update.
 */
const resolveFocusedColumnId = (): FocusableColumnId | null => {
  const ae = document.activeElement;
  if (ae && ae !== document.body) {
    const col = (ae as HTMLElement).closest<HTMLElement>(
      ".kanban-page__column[data-column]"
    );
    const id = col?.dataset.column as FocusableColumnId | undefined;
    if (id === "review" || id === "failed") return id;
  }
  // Fallback: pick whichever batch-actionable column has more visible
  // cards. We probe the DOM rather than the store to honour any active
  // filter — if the user filtered review down to zero, fall through to
  // failed automatically.
  const reviewCards = document.querySelectorAll(
    ".kanban-page__column[data-column='review'] .kan-card[data-kind='entry'][data-state='ready']"
  ).length;
  const failedCards = document.querySelectorAll(
    ".kanban-page__column[data-column='failed'] .kan-card[data-kind='entry'][data-state='failed']"
  ).length;
  if (reviewCards === 0 && failedCards === 0) return null;
  return reviewCards >= failedCards ? "review" : "failed";
};

/**
 * Resolve the current domain catalog as a stable array — DomainSelector
 * + Compose both want an array, but `$domainCatalog` is a keyed map.
 * `Object.values` preserves insertion order, which mirrors the server's
 * registration order (the team's canonical domain ordering).
 */
const catalogToArray = (
  cat: Readonly<Record<string, ClientDomainInfo>>
): ReadonlyArray<ClientDomainInfo> => Object.values(cat);

/**
 * Translate a backend ApiError from `POST /api/jobs` into a user-facing
 * toast. We keep this in main.ts (the only Compose consumer) rather than
 * inside Compose itself because:
 *   - The error → toast translation depends on a copy table that QA can
 *     iterate without rebuilding the component.
 *   - The toast singleton is a global side-effect; pushing it inside a
 *     component would couple every test to the toast root.
 */
const surfaceJobError = (err: unknown): void => {
  if (err instanceof ApiError) {
    if (err.code === "READONLY_OVERVIEW") {
      toast("「全部垂类」为只读监控模式。请先切换到具体垂类再创作。", {
        kind: "warn"
      });
      return;
    }
    if (err.status === 409) {
      toast("当前已有任务在生产中（最多 3 个并行），完成后再试即可。", {
        kind: "info",
        timeout: 5000
      });
      return;
    }
    toast(`生成失败：${err.message}`, {kind: "err"});
    return;
  }
  toast(`生成失败：${err instanceof Error ? err.message : String(err)}`, {
    kind: "err"
  });
};

/**
 * Shared boot sequence — pulled out of the import-side IIFE so a
 * future "soft restart on auth refresh" or test harness can re-invoke
 * it without a page reload.
 */
const boot = async (): Promise<void> => {
  const appRoot = document.getElementById("app");
  if (appRoot) {
    appRoot.dataset.bootedAt = String(Date.now());
  }

  const domainId = readPersistedActiveDomain();
  $activeDomain.set(domainId);

  // 1. Load read-only datasets the kanban needs to render. Parallel
  //    inside `fetchInitialData`. We still await so SSE deltas don't
  //    beat the snapshot.
  try {
    await fetchInitialData(domainId);
  } catch (err) {
    if (err instanceof ApiError) {
      // eslint-disable-next-line no-console -- boot diagnostic.
      console.warn("[channel-studio] initial data fetch failed", {
        url: err.url,
        status: err.status,
        message: err.message
      });
    } else {
      // eslint-disable-next-line no-console -- boot diagnostic.
      console.warn("[channel-studio] initial data fetch crashed", err);
    }
  }

  // 2. Open the SSE multiplex. The bus owns its own state machine.
  sseBus.connect();

  // 3. Start the router. popstate → $drawer; $drawer → URL hash.
  router.start();

  // 4. Mount the shell.
  const railHost = document.getElementById("rail");
  if (railHost) {
    mountRail(railHost, {
      active: "kanban",
      onNavigate: (target) => {
        // Day-3 stub: real routing lands in S4. Logging gives QA a
        // verification hook for the rail wiring.
        // eslint-disable-next-line no-console -- day-3 stub; S4 wires page nav.
        console.info("[rail] navigate", target);
      }
    });
  }

  const topbarHost = document.getElementById("topbar");
  if (topbarHost) {
    mountTopBar(topbarHost);
  }

  const kanbanHost = document.getElementById("kanban");
  if (kanbanHost) {
    // Drop the day-1 stub paragraph before mounting so a flicker doesn't show.
    kanbanHost.replaceChildren();

    // Compose lives INSIDE the kanban host so its sticky positioning
    // anchors against the same scroll container as the column headers.
    const composeHost = document.createElement("section");
    composeHost.id = "compose";
    kanbanHost.appendChild(composeHost);

    const composeInstance = mountCompose(composeHost, {
      domain: $activeDomain.get(),
      catalog: catalogToArray($domainCatalog.get()),
      onSubmit: async (idea) => {
        try {
          const res = await api.postJob({
            idea,
            domainId: $activeDomain.get()
          });
          const used = res.domainInference?.used ?? $activeDomain.get();
          if (res.domainMismatch?.suggested) {
            toast(
              `已加入生成管线 [${used}]。但话题更像「${res.domainMismatch.suggested}」— 若效果不理想可切换重试。`,
              {kind: "warn", timeout: 5000}
            );
          } else {
            toast("已加入生成管线", {kind: "ok"});
          }
        } catch (err) {
          surfaceJobError(err);
          throw err;
        }
      },
      onAiSuggest: async () => {
        const dom = $activeDomain.get();
        if (dom === "__all__") return;
        try {
          const res = await api.postSuggestAi(dom);
          if (res.skipReason) {
            toast(`AI 建议未触发：${res.skipReason}`, {kind: "warn"});
            return;
          }
          if (res.fallbackReason) {
            toast(
              `已生成 ${res.created} 条建议（兜底规则：${res.fallbackReason}）`,
              {kind: "info"}
            );
            return;
          }
          toast(`已生成 ${res.created} 条 AI 建议主题`, {kind: "ok"});
        } catch (err) {
          if (err instanceof ApiError) {
            toast(`AI 建议失败：${err.message}`, {kind: "err"});
          } else {
            toast("AI 建议失败", {kind: "err"});
          }
        }
      },
      onDomainChange: (next: DomainId) => {
        setActiveDomain(next);
      }
    });

    // Keep Compose props in sync with the active domain + catalog.
    // First subscribe call fires synchronously with the current value
    // — that's a no-op vs the constructor args, which is fine.
    $activeDomain.subscribe((next) => {
      composeInstance.update({
        domain: next,
        catalog: catalogToArray($domainCatalog.get())
      });
    });
    $domainCatalog.subscribe(() => {
      composeInstance.update({
        catalog: catalogToArray($domainCatalog.get())
      });
    });

    // The kanban itself slots BELOW the Compose section.
    const kanbanInner = document.createElement("div");
    kanbanInner.className = "kanban-host";
    kanbanHost.appendChild(kanbanInner);
    const kanbanInstance = mountKanban(kanbanInner);

    // Esc dismisses transient kanban state. Preference order:
    //   1. Active column filters (closest to mouse / freshly typed)
    //   2. Batch selection (next most-modal state)
    //   3. (drawer + command-menu handle their own Esc and stopPropagation,
    //       so we never reach here while they're open.)
    document.addEventListener("keydown", (ev) => {
      if (ev.key !== "Escape") return;
      if (ev.defaultPrevented) return;
      if (kanbanInstance.clearAllFilters()) return;
      kanbanInstance.clearSelection();
    });

    // Mod+A select-all-in-focused-column. Registered inside the kanban
    // branch because it captures `kanbanInstance`; the hotkey library
    // already skips input/textarea so typing in the filter input or
    // command-menu won't trigger it.
    hotkey.register("Mod+a", () => {
      const focusedCol = resolveFocusedColumnId();
      if (!focusedCol) {
        toast("⌘A 仅在「待审核」或「异常」列内有效", {kind: "info"});
        return;
      }
      const ok = kanbanInstance.selectAllInColumn(focusedCol);
      if (!ok) {
        toast(`本列没有可批量操作的卡片`, {kind: "info"});
      }
    });
  }

  // 5. Mount the SplitDrawer host. Lives at the body level so it
  //    overlays the entire shell without re-flowing the kanban grid.
  //    The host is created lazily on first boot — tests that don't
  //    care about drawers can skip this branch.
  let drawerHost = document.getElementById("drawer-host");
  if (!drawerHost) {
    drawerHost = document.createElement("div");
    drawerHost.id = "drawer-host";
    document.body.appendChild(drawerHost);
  }
  mountDrawerHost(drawerHost);

  // 6. Mount the Command Menu (⌘-K). Like the drawer it's body-level so
  //    it overlays everything; it also registers its own global Mod+K
  //    hotkey so launching is decoupled from any rail/topbar button.
  let cmHost = document.getElementById("command-menu-host");
  if (!cmHost) {
    cmHost = document.createElement("div");
    cmHost.id = "command-menu-host";
    document.body.appendChild(cmHost);
  }
  mountCommandMenu(cmHost);

  // 7. Global navigation chords (audit BP improvement).
  //    Vim-style g+key sequences for jumping between pages without
  //    leaving the keyboard. Hotkey library already handles chord
  //    state machine + input-focus protection.
  hotkey.register("g d", () => {
    window.location.href = "/app/";
  });
  hotkey.register("g s", () => {
    window.location.href = "/app/schedule";
  });
  hotkey.register("g a", () => {
    window.location.href = "/app/analytics";
  });
  hotkey.register("g e", () => {
    window.location.href = "/app/editor";
  });
  hotkey.register("?", () => {
    toast(
      "⌘K 命令面板 · ⌘A 全选当前列 · ⌘Enter 提交 · J/K 列内导航 · A 通过 · R 驳回 · g+d/s/a/e 跳页 · Esc 关闭",
      {kind: "info", timeout: 6000}
    );
  });

  // eslint-disable-next-line no-console -- boot proof; day-4 will drop this.
  console.info("[channel-studio] booted", {
    sseState: $sseState.get(),
    domain: domainId
  });
};

void boot();
