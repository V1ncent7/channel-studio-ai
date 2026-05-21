/**
 * Kanban column model — the canonical type the renderer + computed
 * store both consume.
 *
 * The legacy `web/dashboard.js columnItems()` returns a
 * `{pool, generating, review, queue, failed}` object whose values are
 * arrays of `{kind: "topic"|"entry"|"job", data: ...}`. We preserve
 * that shape exactly so day-2's column-renderer port can reuse the
 * same fixture data.
 *
 * Why a discriminated union for `ColumnItem`:
 *   The column body needs to render three different card kinds with
 *   three different prop shapes. A discriminated union forces the
 *   renderer to handle every kind in a switch — no silent fall-throughs
 *   when the wire format adds a new card type later (e.g. `kind: "ad"`
 *   for promoted hot-pool topics).
 */

import type {ClientEntry, ClientJob, ClientTopic, DomainId} from "./api";

/**
 * Kanban column ids. Order in this union matches the visual left-to-right
 * order on screen (UIUX-SPEC §2.4) so callers can render via
 * `Object.entries(snapshot)` without reordering.
 */
export type ColumnKey = "pool" | "generating" | "review" | "queue" | "failed";

/**
 * One card in a column. The discriminator `kind` decides which renderer
 * runs and which `data` shape applies.
 */
export type ColumnItem =
  | {kind: "topic"; data: ClientTopic; domainId: DomainId | string}
  | {kind: "entry"; data: ClientEntry; domainId: DomainId | string}
  | {kind: "job"; data: ClientJob; domainId: DomainId | string};

/**
 * Map of column key → cards in that column. Order within each array is
 * decided by `buildColumns` (see `web/src/store/columns.ts`).
 */
export type ColumnSnapshot = Record<ColumnKey, ColumnItem[]>;

/**
 * Counts for the topbar sticky-counts strip. Derivable from
 * `ColumnSnapshot` via `Object.fromEntries` but typed explicitly so
 * the topbar reads them via a stable contract.
 */
export interface ColumnTotals {
  pool: number;
  generating: number;
  review: number;
  queue: number;
  failed: number;
}
