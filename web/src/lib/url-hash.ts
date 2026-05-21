/**
 * URL hash codec for the SplitDrawer state (AMENDMENTS R4).
 *
 * Why this exists:
 *   UIUX-SPEC §2.3 defines the drawer-open URL contract as
 *   `#drawer=entry/<id>&tab=<name>`. The hash is the single source of
 *   truth: bookmarks, browser back/forward, and shared links all flow
 *   through here. R4 mandates that we Zod-validate both fields so a
 *   malicious or malformed hash cannot inject content into the store
 *   (e.g. `#drawer=entry/<script>...&tab=...` must NOT reach the renderer
 *   even if `escapeHtml` would catch it later).
 *
 * Validation rules (R4 spec):
 *   - entryId: `[a-zA-Z0-9_-]{1,64}`. ULID / UUID / nanoid all fit. Reject
 *     anything containing `/`, `&`, `=`, `<`, whitespace, etc.
 *   - tab: enum of the 5 known drawer tabs.
 *   - On any validation failure → return `null`. The router callsite then
 *     `replaceState`s the empty hash so we don't render the drawer at all.
 *     "Don't throw, don't render" is the explicit R4 contract.
 *
 * Round-trip guarantee:
 *   For any valid `DrawerHash`, `decode(encode(hash)) === hash` (deep eq).
 *   The codec uses `encodeURIComponent` on the entryId on encode, and
 *   `decodeURIComponent` on decode, so unicode-safe ids (which the regex
 *   doesn't allow today, but might in a future schema migration) won't
 *   round-trip incorrectly silently — they'd fail decode validation.
 *
 * Trade-offs:
 *   We validate WITH Zod even though the hash matcher's regex already
 *   constrains the shape. The redundancy buys us:
 *     1. A single source of truth for the entryId regex (the Zod schema),
 *        so tests and callsites can import `ENTRY_ID_PATTERN` without
 *        reaching into the matcher.
 *     2. Future-proof against tab list growth — Zod's enum gives type-level
 *        and runtime guarantees that the tab matches `DrawerTab`.
 */

import {z} from "zod";

import type {DrawerTab} from "../types/index";

/**
 * Allowed characters and length bounds for an entry id. Mirrored in the
 * Zod schema below — kept exported for tests + callers that want to
 * pre-validate before encoding.
 */
export const ENTRY_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

const ENTRY_ID_SCHEMA = z.string().regex(ENTRY_ID_PATTERN);
const TAB_SCHEMA = z.enum(["overview", "compliance", "assets", "trace", "publish"]);

/**
 * Decoded drawer hash. `null` is the "drawer is closed / hash invalid"
 * signal — callers MUST treat null and a valid value as the only two
 * possibilities and never inspect the raw hash themselves.
 */
export type DrawerHash = {entryId: string; tab: DrawerTab} | null;

/**
 * Parse a `location.hash`-style string into a DrawerHash.
 *
 * Accepts both the leading `#` form (`"#drawer=entry/abc&tab=overview"`)
 * and the bare form (`"drawer=entry/abc&tab=overview"`). Returns `null`
 * for any of:
 *   - empty / whitespace input
 *   - hash that doesn't start with `drawer=entry/`
 *   - entryId that fails the regex (e.g. contains `<`, too long)
 *   - tab that isn't one of the 5 known tabs
 *   - URI-decoding fails (malformed percent-encoding)
 *
 * @example
 *   decodeDrawerHash("#drawer=entry/abc-123&tab=compliance")
 *     → {entryId: "abc-123", tab: "compliance"}
 *   decodeDrawerHash("#drawer=entry/<script>&tab=overview")
 *     → null
 *   decodeDrawerHash("")
 *     → null
 */
export const decodeDrawerHash = (rawHash: string): DrawerHash => {
  if (typeof rawHash !== "string" || rawHash.length === 0) return null;

  const stripped = rawHash.startsWith("#") ? rawHash.slice(1) : rawHash;
  const match = /^drawer=entry\/([^&]+)&tab=(.+)$/.exec(stripped);
  if (!match) return null;

  let decodedId: string;
  let decodedTab: string;
  try {
    decodedId = decodeURIComponent(match[1]);
    decodedTab = decodeURIComponent(match[2]);
  } catch {
    return null;
  }

  const idResult = ENTRY_ID_SCHEMA.safeParse(decodedId);
  const tabResult = TAB_SCHEMA.safeParse(decodedTab);
  if (!idResult.success || !tabResult.success) return null;

  return {entryId: idResult.data, tab: tabResult.data};
};

/**
 * Encode a DrawerHash back to a `location.hash`-style string. The leading
 * `#` IS included, ready to assign to `location.hash` directly.
 *
 * Returns the empty string `""` when the input is `null` (i.e. when the
 * drawer is closed). Callers should pair this with `history.replaceState`
 * to remove the trailing `#` from the URL bar.
 *
 * Will throw on invalid input rather than silently emit a broken hash —
 * encode is the writer side, and silently producing garbage would mask
 * upstream bugs that decode would have to handle anyway.
 */
export const encodeDrawerHash = (hash: DrawerHash): string => {
  if (hash === null) return "";

  const idResult = ENTRY_ID_SCHEMA.safeParse(hash.entryId);
  const tabResult = TAB_SCHEMA.safeParse(hash.tab);
  if (!idResult.success || !tabResult.success) {
    throw new Error(
      `encodeDrawerHash: invalid input — id="${hash.entryId}", tab="${hash.tab}"`
    );
  }

  return `#drawer=entry/${encodeURIComponent(idResult.data)}&tab=${encodeURIComponent(
    tabResult.data
  )}`;
};
