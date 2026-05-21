/**
 * SSE connection state.
 *
 * Classification: ephemeral UI state — "is the live stream
 * connected?". The topbar dot reads this to drive its colour:
 *   - connecting   → grey, no animation
 *   - open         → green, no animation
 *   - reconnecting → amber, breathing animation (UIUX-SPEC §2.2)
 *   - closed       → red, dimmed (we gave up; user must reload)
 *
 * Why ephemeral and not "server truth": the server doesn't know
 * whether the EventSource is connected — the client does. SseBus is
 * the only writer; everyone else is read-only.
 */

import {atom} from "nanostores";

import type {SseConnectionState} from "../types/api";

/** Current SSE connection state. Default `connecting` reflects that
 *  `main.ts` calls `sseBus.connect()` before any DOM paints. */
export const $sseState = atom<SseConnectionState>("connecting");
