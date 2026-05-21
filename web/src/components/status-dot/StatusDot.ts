/**
 * StatusDot — UIUX-SPEC §7 status visualisation table. Renders the 8x8 /
 * 6x6 coloured circle that prefixes a row, card-bar, or topbar SSE light.
 *
 * Day-3 update: the type fork is gone. We import `StateId` directly from
 * `types/index.ts`, which now carries the FULL 12-state superset (run-side
 * + publish-side). The colour mapping in `StatusDot.css` keys off
 * `data-state` selectors and remains the single source of truth for the
 * visual palette — no TS table required.
 *
 * PROPS contract:
 *   - state    required. Any `StateId`; unknown ids are coerced to
 *              `pending` via `safeState` (state-guards.ts).
 *   - size     "sm" (6px) / "md" (8px, default).
 *   - pulse    when true, applies a 1.6s opacity-only pulse animation.
 *              prefers-reduced-motion suppresses the animation in CSS.
 *
 * Keyboard: none.
 */

import {Component} from "../../lib/component";
import {escapeAttr} from "../../lib/escape";
import {safeState} from "../../lib/state-guards";
import type {StateId} from "../../types/index";

export type StatusDotSize = "sm" | "md";

export interface StatusDotProps {
  state: StateId;
  size?: StatusDotSize;
  pulse?: boolean;
}

const SIZE_VALUES: ReadonlySet<StatusDotSize> = new Set<StatusDotSize>([
  "sm",
  "md"
]);

const safeSize = (v: StatusDotSize | undefined): StatusDotSize =>
  v && SIZE_VALUES.has(v) ? v : "md";

export class StatusDot extends Component<StatusDotProps> {
  render(): void {
    const state = safeState(this.props.state);
    const size = safeSize(this.props.size);
    const pulse = this.props.pulse === true ? "true" : "false";

    this.el.innerHTML = `<span class="status-dot" data-state="${escapeAttr(
      state
    )}" data-size="${escapeAttr(size)}" data-pulse="${pulse}" role="img" aria-label="status: ${escapeAttr(
      state
    )}"></span>`;
  }
}
