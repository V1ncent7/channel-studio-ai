/**
 * Front-end shared types.
 *
 * S1 day-1 scope: just the enum types `state-guards.ts` and `url-hash.ts`
 * need. We deliberately keep this file tiny on Day-1 and avoid re-exporting
 * the full backend `JobSnapshot` / `ScheduleEntry` types yet — those grow
 * into a proper barrel in S2 once we know exactly which fields the UI
 * touches.
 *
 * Why string-literal unions instead of TS `enum`:
 *   - String unions tree-shake cleanly (no runtime constant object emitted).
 *   - They serialise to JSON identically to their string form, so the wire
 *     contract with the backend stays trivial.
 *   - They don't need an `import type` dance to use as a type.
 */

/**
 * The full lifecycle states the SPA tracks per entry. This is the union
 * of the run-side (PM §4 data flow) and the publish-side (UIUX §7 status
 * table) state machines:
 *
 *   Run-side happy path:
 *     pending → queued → running → plan_ready → review_ready → succeeded
 *   Publish-side happy path (post-approval):
 *     scheduled → generating → publishing → published
 *   Sad-path forks from any in-flight state:
 *     failed / cancelled
 *
 * Day-3 merged the publish-side superset (previously held privately by
 * `StatusDot`) into this canonical type so every component reads from
 * one source. CSS selectors `[data-state="..."]` and the StatusDot
 * colour map both rely on this exact spelling — keep them in sync when
 * adding states.
 */
export type StateId =
  | "pending"
  | "queued"
  | "running"
  | "plan_ready"
  | "review_ready"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "generating"
  | "ready"
  | "scheduled"
  | "publishing"
  | "published";

/**
 * The 5 channel-studio domain ids plus the `__all__` pseudo-domain used by
 * the read-only "all domains" filter view. New domains added to the backend
 * MUST land here too — `state-guards.ts` rejects unknown ids, and an
 * unrecognised domain value propagates as a render-blocking `null`.
 */
export type DomainId =
  | "senior-life"
  | "family-cooking"
  | "retirement-life"
  | "mobile-tutor"
  | "anti-scam"
  | "__all__";

/**
 * The 5 right-pane tabs in the SplitDrawer (UIUX-SPEC §2.3).
 * `overview` is the default landing tab.
 */
export type DrawerTab = "overview" | "compliance" | "assets" | "trace" | "publish";

/**
 * Drawer state held in `$drawer` (see `web/src/store/drawer.ts`). When
 * `null`, the drawer is closed and the URL hash is empty. When set,
 * the URL hash is `#drawer=entry/<entryId>&tab=<tab>` (see
 * `web/src/lib/url-hash.ts`).
 */
export type DrawerState = {entryId: string; tab: DrawerTab} | null;
