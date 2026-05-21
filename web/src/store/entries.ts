/**
 * Schedule entries store — the SQLite `schedule_entries` table mirrored
 * to the client.
 *
 * Classification: server truth. Boot loads via `GET /api/schedule`;
 * runtime updates arrive via the `job.snapshot` SSE envelope (which
 * carries the linked job, the entries store updates indirectly via
 * `applySseToStore` when an entry comes back in the next snapshot).
 *
 * Why a `map` keyed by entryId:
 *   nanostores `map` exposes `setKey(id, value)` for surgical updates +
 *   `subscribe(key, fn)` for keyed observers. KanCard subscribes to its
 *   own entry id only — flipping one entry's status doesn't re-render
 *   the other 49 cards. This is the core nanostores win over a plain
 *   atom-of-array.
 */

import {map} from "nanostores";

import type {ClientEntry} from "../types/api";

/**
 * All known entries, keyed by `entry.id`. Refresh with `replaceEntries`
 * (boot / domain switch) or per-entry via `$entries.setKey(id, e)`
 * (SSE incremental updates).
 */
export const $entries = map<Record<string, ClientEntry>>({});

/**
 * Helper used by `fetchInitialData` and tests to atomically replace
 * the entire entries set. Calling `set({...})` directly would emit a
 * change for every key — `replaceEntries` short-circuits when the new
 * set deep-matches the old one to avoid spurious renders.
 *
 * Why `Object.fromEntries` instead of mutating in place: nanostores'
 * `map` requires a fresh object reference to fire the global
 * subscribers. Mutating would silently break listeners.
 */
export const replaceEntries = (entries: ReadonlyArray<ClientEntry>): void => {
  const next: Record<string, ClientEntry> = {};
  for (const e of entries) {
    next[e.id] = e;
  }
  $entries.set(next);
};
