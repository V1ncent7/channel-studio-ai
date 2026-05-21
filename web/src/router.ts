/**
 * Router — owns `location.pathname` (page routes) and `location.hash`
 * (drawer state).
 *
 * Two-way drawer hash sync:
 *   - User clicks a card → store sets `$drawer` → router pushes
 *     `#drawer=entry/<id>&tab=overview` via `history.pushState`.
 *   - User hits browser-back → `popstate` fires → router decodes the
 *     new hash and writes it back into `$drawer`.
 *
 * push vs replace (CR-T4 fix):
 *   - Drawer OPEN  → push   (back button must close it)
 *   - Drawer CLOSE → push   (forward navigates back to it)
 *   - Tab SWITCH   → replace (tabs aren't navigation events; they
 *                              shouldn't pollute the back-stack)
 *
 * Why a class with explicit `start()`:
 *   Module-level side effects (auto-attach popstate at import) make
 *   tests painful — every test would inherit the listener. Explicit
 *   `start()` lets tests construct a fresh router, run assertions,
 *   and never call `start()` if they don't want history side effects.
 *
 * Why we don't use `URL.searchParams` for the drawer:
 *   Hash params don't trigger a page reload on assignment, query
 *   params do (technically they don't if you go through history API,
 *   but the spec is hash for ephemeral / query for canonical). The
 *   drawer is ephemeral — share-link semantics work either way; we
 *   use hash to stay consistent with `dashboard.js`'s legacy pattern
 *   and avoid breaking existing bookmarks.
 */

import {$drawer} from "./store/drawer";
import {decodeDrawerHash, encodeDrawerHash, type DrawerHash} from "./lib/url-hash";
import type {DrawerTab} from "./types/index";

export interface RouteSnapshot {
  pathname: string;
  drawer: DrawerHash;
}

type RouteListener = (snapshot: RouteSnapshot) => void;

export class Router {
  private listeners = new Set<RouteListener>();
  private started = false;
  /**
   * Tracks whether the most recent `$drawer` change was caused by
   * `popstate` (user navigation) — used to skip the round-trip
   * pushState that would otherwise fire and double-history-stack.
   */
  private syncingFromHistory = false;
  private unsubscribeDrawer: (() => void) | null = null;

  /**
   * Begin listening for popstate + drawer-store changes. Idempotent —
   * a second call is a no-op. Tests can omit this to keep the router
   * inert.
   */
  start(): void {
    if (this.started) return;
    this.started = true;

    const onPopState = (): void => {
      const snapshot = this.current();
      // Reflect the new hash into the drawer store. We mark the
      // syncing flag so the drawer subscriber below doesn't write
      // the hash BACK and create a feedback loop.
      this.syncingFromHistory = true;
      try {
        $drawer.set(snapshot.drawer);
      } finally {
        this.syncingFromHistory = false;
      }
      this.broadcast(snapshot);
    };
    globalThis.addEventListener("popstate", onPopState);

    // Subscribe to the drawer store so user-driven open/close updates
    // the URL. The first invocation fires synchronously with the
    // current value — we must NOT push history for that initial
    // notification, only for subsequent CHANGES.
    let primed = false;
    this.unsubscribeDrawer = $drawer.subscribe((next) => {
      if (!primed) {
        primed = true;
        return;
      }
      if (this.syncingFromHistory) return;
      this.writeHash(next, {replace: false});
    });

    // Bootstrap: align the store with whatever hash we landed on.
    const initial = decodeDrawerHash(globalThis.location?.hash ?? "");
    if (initial !== null) {
      this.syncingFromHistory = true;
      try {
        $drawer.set(initial);
      } finally {
        this.syncingFromHistory = false;
      }
    } else if ((globalThis.location?.hash ?? "").length > 1) {
      // Invalid hash on landing — strip it without polluting history.
      // R4 contract: don't render an invalid drawer; replaceState the
      // empty hash so reload doesn't keep retrying.
      this.replaceCurrentHash("");
    }
  }

  /**
   * Stop listening + unsubscribe. Tests use this in afterEach so the
   * router doesn't leak across cases.
   */
  stop(): void {
    if (!this.started) return;
    this.started = false;
    if (this.unsubscribeDrawer) {
      this.unsubscribeDrawer();
      this.unsubscribeDrawer = null;
    }
  }

  /** Read the current route — pathname + parsed drawer hash. */
  current(): RouteSnapshot {
    return {
      pathname: globalThis.location?.pathname ?? "/",
      drawer: decodeDrawerHash(globalThis.location?.hash ?? "")
    };
  }

  /**
   * Navigate to a new pathname. Clears the drawer hash unless the
   * caller passes `keepDrawer: true` (rare — used only by the
   * "schedule → list view, drawer still open" flow in day-2).
   */
  navigate(pathname: string, opts: {replace?: boolean; keepDrawer?: boolean} = {}): void {
    const hash = opts.keepDrawer ? globalThis.location?.hash ?? "" : "";
    const fullUrl = pathname + hash;
    if (opts.replace) {
      globalThis.history?.replaceState({}, "", fullUrl);
    } else {
      globalThis.history?.pushState({}, "", fullUrl);
    }
    this.broadcast(this.current());
  }

  /**
   * Open the drawer or switch tabs. Pushes history when opening or
   * closing; replaces when only the tab changed.
   */
  setDrawer(next: DrawerHash): void {
    const prev = decodeDrawerHash(globalThis.location?.hash ?? "");
    const tabOnlyChange =
      prev !== null && next !== null && prev.entryId === next.entryId && prev.tab !== next.tab;
    this.writeHash(next, {replace: tabOnlyChange});
  }

  /** Convenience helper: switch the active tab without changing the
   *  open entry. No-op if the drawer is closed. */
  setDrawerTab(tab: DrawerTab): void {
    const current = decodeDrawerHash(globalThis.location?.hash ?? "");
    if (current === null) return;
    this.writeHash({entryId: current.entryId, tab}, {replace: true});
  }

  /** Subscribe to route changes. Returns an unsubscribe function. */
  onChange(fn: RouteListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  // ── internals ───────────────────────────────────────

  private broadcast(snapshot: RouteSnapshot): void {
    for (const fn of this.listeners) {
      try {
        fn(snapshot);
      } catch {
        // A faulty listener should not crash other subscribers.
      }
    }
  }

  private writeHash(next: DrawerHash, opts: {replace: boolean}): void {
    const hash = encodeDrawerHash(next);
    const pathname = globalThis.location?.pathname ?? "/";
    const search = globalThis.location?.search ?? "";
    const fullUrl = pathname + search + hash;
    if (opts.replace) {
      globalThis.history?.replaceState({}, "", fullUrl);
    } else {
      globalThis.history?.pushState({}, "", fullUrl);
    }
    // Sync the drawer store too — `setDrawer` is the one place the
    // store and URL converge.
    if (next === null && $drawer.get() !== null) {
      this.syncingFromHistory = true;
      try {
        $drawer.set(null);
      } finally {
        this.syncingFromHistory = false;
      }
    } else if (next !== null) {
      const cur = $drawer.get();
      if (cur === null || cur.entryId !== next.entryId || cur.tab !== next.tab) {
        this.syncingFromHistory = true;
        try {
          $drawer.set(next);
        } finally {
          this.syncingFromHistory = false;
        }
      }
    }
    this.broadcast({pathname, drawer: next});
  }

  private replaceCurrentHash(hash: string): void {
    const pathname = globalThis.location?.pathname ?? "/";
    const search = globalThis.location?.search ?? "";
    globalThis.history?.replaceState({}, "", pathname + search + hash);
  }
}

/** Production singleton. */
export const router = new Router();
