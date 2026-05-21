/**
 * Pipeline-wide totals — backend-emitted aggregates.
 *
 * Classification: server truth. The backend recomputes after every
 * lifecycle transition (queue, dequeue, finish, fail) and emits a
 * `stats` SSE envelope. The topbar sticky-counts component prefers
 * THIS source over the locally-derived `$columnTotals` because it
 * includes counts from rows the active-domain filter has hidden — the
 * "其它垂类还有 12 条" peek number lives here.
 *
 * Why a separate atom and not a `computed` over `$columns`: column
 * totals are domain-scoped; pipeline totals are domain-agnostic. The
 * UIUX spec wants both visible (your-domain numbers + global
 * indicator), so we keep them as separate stores and let the topbar
 * decide which to display where.
 */

import {atom} from "nanostores";

import type {ClientStatsTotals} from "../types/api";

/**
 * Last-known totals from the backend. Default zeros are the visible
 * "still loading" state — the topbar reads them as live data, but a
 * value of 0/0/0/0/0 before the first `stats` event is indistinguishable
 * from "everything truly empty" in the UI today; day-3 will gate
 * rendering on a `loaded` flag if needed.
 */
export const $stats = atom<ClientStatsTotals>({
  pool: 0,
  generating: 0,
  review: 0,
  queue: 0,
  failed: 0
});
