/**
 * Domain stores — the active vertical and the catalog of installed
 * `DomainProfile`s.
 *
 * Classification (see `store/index.ts` docstring):
 *   - `$activeDomain`  → URL state (mirrored to localStorage today,
 *     migrating to a hash slot in S3). User's selection persists
 *     across reloads.
 *   - `$domainCatalog` → server truth. Loaded once via
 *     `GET /api/domains` at boot and refreshed on focus.
 *   - `$capability`    → derived. The kanban Compose widget reads
 *     `capabilities.aiTopicSuggestion` directly to gate the
 *     "✨ AI 建议" button.
 *
 * Why an `atom` for activeDomain and a `map` for the catalog:
 *   Active is a single primitive — `atom` semantics (`$x.get()` /
 *   `$x.set(...)`) match. Catalog is a key→record table with O(1)
 *   per-domain reads; `map` gives keyed subscriptions
 *   (`map.subscribe(key, fn)`) so a future `DomainPill` only re-renders
 *   when its own row changes, not on every catalog refresh.
 */

import {atom, computed, map} from "nanostores";

import type {ClientDomainInfo} from "../types/api";
import type {DomainId} from "../types/index";
import {safeDomain} from "../lib/state-guards";

/**
 * Currently-selected domain. Defaults to `senior-life` to match the
 * backend's legacy fallback (rows without `metadata.domainId` are
 * treated as senior-life by `/api/schedule`).
 *
 * Writers MUST go through `safeDomain(...)` first if the value comes
 * from an untrusted source (URL, localStorage). Readers can trust the
 * stored value.
 */
export const $activeDomain = atom<DomainId>("senior-life");

/**
 * Catalog of installed domains, keyed by id. Populated once at boot by
 * `fetchInitialData` (see `lib/api.ts`); SSE does NOT update this — it
 * only changes when a domain is added/removed in the backend, which is
 * a deploy-time event, not a runtime event.
 *
 * The map values are `ClientDomainInfo` (the lean wire shape from
 * `/api/domains`), not the full `DomainProfile` — the latter contains
 * compliance rule bodies + hook dictionaries that the SPA never reads.
 */
export const $domainCatalog = map<Record<string, ClientDomainInfo>>({});

/**
 * Derived capability flags for the active domain. `null` while the
 * catalog hasn't loaded yet (boot < 100ms typically). The `Compose`
 * widget should treat `null` as "disabled, loading" rather than "all
 * capabilities false".
 */
export const $capability = computed(
  [$activeDomain, $domainCatalog],
  (activeId, catalog): ClientDomainInfo["capabilities"] | null => {
    const info = catalog[activeId];
    return info ? info.capabilities : null;
  }
);

/**
 * Persistence helper — read the active-domain selection from
 * localStorage, falling back to the legacy default. Used by the boot
 * sequence and tests. Wraps the localStorage call in `safeDomain` so a
 * tampered value can't propagate into the kanban.
 *
 * The localStorage key is intentionally hard-coded here (single source
 * of truth) so tests, dev tools, and `main.ts` all read the same slot.
 */
export const ACTIVE_DOMAIN_STORAGE_KEY = "channel-studio.active-domain";

export const readPersistedActiveDomain = (): DomainId => {
  try {
    const raw = globalThis.localStorage?.getItem(ACTIVE_DOMAIN_STORAGE_KEY);
    return safeDomain(raw);
  } catch {
    return "senior-life";
  }
};

/**
 * Persist + set in one call. Tests can stub this (or read the
 * underlying atom) without coupling to localStorage. Idempotent — a
 * no-op when the new value matches the current one.
 */
export const setActiveDomain = (next: DomainId): void => {
  const safe = safeDomain(next);
  if (safe === $activeDomain.get()) return;
  $activeDomain.set(safe);
  try {
    globalThis.localStorage?.setItem(ACTIVE_DOMAIN_STORAGE_KEY, safe);
  } catch {
    // localStorage may be disabled (private mode); the in-memory atom
    // still updated, so the UI reacts. We accept the lost persistence
    // rather than throw.
  }
};
