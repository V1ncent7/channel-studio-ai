/**
 * Badge — UIUX-SPEC §3 row "Badge".
 *
 * 4 visual variants drive a `data-variant` attribute on the host:
 *   - danger  → solid danger background, white text. Used for "block",
 *               failed runs, hard-stop compliance hits.
 *   - warn    → outline warn (transparent bg + warn border + warn text).
 *               Used for "soften" / drift-2 / pending review prompts.
 *   - success → solid success background, white text. "passed" / published.
 *   - neutral → outline neutral (transparent bg + subtle border + dim text).
 *               Catch-all for counts and meta.
 *
 * PROPS contract (see `BadgeProps`):
 *   - variant   required, drives the colour treatment.
 *   - label     required, plain text. Always passes through `escapeHtml`.
 *   - icon      optional. One of "dot" / "alert" / "check" / null. Now
 *               delegated to the unified Icon component (Day-3) so the
 *               geometry lives in one place. The badge keeps its narrow
 *               `BadgeIcon` union as a public API — callers don't need
 *               to know about `IconName`.
 *
 * Why no children / no slots:
 *   Badges are decoration plus one short string. Slot APIs invite people
 *   to nest interactive content inside a badge, which is a layout + a11y
 *   smell. The strict props shape keeps usage uniform.
 *
 * Keyboard: none — badges are non-interactive (UIUX §3 "键盘行为" empty).
 */

import {Component} from "../../lib/component";
import {escapeAttr, escapeHtml} from "../../lib/escape";
import {Icon} from "../icon/Icon";

export type BadgeVariant = "danger" | "warn" | "success" | "neutral";
export type BadgeIcon = "dot" | "alert" | "check" | null;

export interface BadgeProps {
  variant: BadgeVariant;
  label: string;
  icon?: BadgeIcon;
}

const VALID_VARIANTS: ReadonlySet<BadgeVariant> = new Set<BadgeVariant>([
  "danger",
  "warn",
  "success",
  "neutral"
]);

const VALID_ICONS: ReadonlySet<Exclude<BadgeIcon, null>> = new Set<
  Exclude<BadgeIcon, null>
>(["dot", "alert", "check"]);

/**
 * Coerce an unknown variant to a safe one. Defensive against malformed
 * inputs reaching the render path — see lib/state-guards.ts for the
 * pattern. We default to `neutral` because it's the least visually
 * disruptive failure mode.
 */
const safeVariant = (v: unknown): BadgeVariant =>
  typeof v === "string" && VALID_VARIANTS.has(v as BadgeVariant)
    ? (v as BadgeVariant)
    : "neutral";

const safeIcon = (v: BadgeIcon | undefined): BadgeIcon =>
  v && VALID_ICONS.has(v as Exclude<BadgeIcon, null>) ? v : null;

export class Badge extends Component<BadgeProps> {
  render(): void {
    const variant = safeVariant(this.props.variant);
    const label = escapeHtml(this.props.label);
    const iconKey = safeIcon(this.props.icon);

    // Build the badge skeleton with an empty placeholder for the icon
    // (when present). We mount the unified Icon component into that slot
    // after innerHTML lands so it owns its own DOM and the Icon component
    // can re-render independently if we ever switch to dynamic icons.
    const iconSlot = iconKey
      ? '<span class="badge__icon-slot" data-badge-icon="1"></span>'
      : "";

    this.el.innerHTML = `<span class="badge" data-variant="${escapeAttr(
      variant
    )}">${iconSlot}<span class="badge__label">${label}</span></span>`;

    if (iconKey) {
      const slot = this.el.querySelector<HTMLElement>("[data-badge-icon]");
      if (slot) {
        // Icon size 12 matches the legacy inline-SVG dimensions; this
        // keeps badge layout pixel-stable through the refactor.
        new Icon(slot, {name: iconKey, size: 12});
      }
    }
  }
}
