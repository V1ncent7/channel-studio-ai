/**
 * Topics (hot pool) store — the un-consumed rows of the `topics` SQLite
 * table mirrored to the client.
 *
 * Classification: server truth. Loaded at boot + on domain switch via
 * `GET /api/schedule` (which returns `{topics, entries}` together).
 * SSE does NOT update topics today — the backend doesn't emit a
 * `topic.*` envelope yet. When pool counts go stale, the user-visible
 * fix is a domain switch or a manual refresh; day-2 will add a
 * `topics.refresh` polling fallback if the gap proves painful.
 *
 * Why a `map` not an `atom`:
 *   Same as entries — keyed subscriptions matter when the user
 *   "consumes" a topic via 一键生成 and we want only the consumed card
 *   to fade out.
 */

import {map} from "nanostores";

import type {ClientTopic} from "../types/api";

/** All known un-consumed topics, keyed by `topic.id`. */
export const $topics = map<Record<string, ClientTopic>>({});

/** Atomic full replacement — used by `fetchInitialData`. */
export const replaceTopics = (topics: ReadonlyArray<ClientTopic>): void => {
  const next: Record<string, ClientTopic> = {};
  for (const t of topics) {
    next[t.id] = t;
  }
  $topics.set(next);
};
