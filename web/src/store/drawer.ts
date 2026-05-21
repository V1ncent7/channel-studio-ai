/**
 * Drawer state — which entry's SplitDrawer is currently open and on
 * which tab.
 *
 * Classification: URL state. The router (`web/src/router.ts`) keeps
 * this in two-way sync with `location.hash`:
 *   - User opens a drawer → router pushes `#drawer=entry/<id>&tab=...`.
 *   - User hits browser-back → popstate → router rewrites the atom.
 *
 * Today (day-1) the atom exists but the bidirectional sync lands in
 * day-2 with the router. Keeping the atom now means components
 * written in day-1 (none yet, but main.ts smoke-tests it) can already
 * reference it without a follow-up rewire.
 *
 * Why an atom not a map: drawer state is a single primitive value
 * (one drawer, one tab) — atom is the right shape.
 */

import {atom} from "nanostores";

import type {DrawerState} from "../types/index";

/** Currently-open drawer, or `null` when closed. */
export const $drawer = atom<DrawerState>(null);
