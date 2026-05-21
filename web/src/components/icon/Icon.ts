/**
 * Icon — UIUX-SPEC §3 unified icon surface.
 *
 * Two delivery modes share one component:
 *
 *   1. INLINE SVG — for the 9 generic glyphs (`dot` / `alert` / `check` /
 *      `x` / `chevron-right` / `command` / `shift` / `enter` / `esc`).
 *      The geometry is hard-coded in `INLINE_SVG`. This dodges the
 *      runtime-icon-name footgun (no missing-icon network 404s) and lets
 *      `currentColor` cascade from the parent so the icon paints in the
 *      surrounding text colour automatically.
 *
 *   2. EXTERNAL <img> — for the 5 domain icons. Their assets live under
 *      `web/public/domain-icons/<id>.svg` and are served as
 *      `/app/domain-icons/<id>.svg` (Vite copies `publicDir` into dist
 *      verbatim). We use `<img>` rather than inlining their SVGs because:
 *        - The 5 domain glyphs may evolve independently (designer churn).
 *        - `<img>` lets the browser cache them as separate entities.
 *        - The cost is the loss of `currentColor` inheritance — which is
 *          intentional: domain icons want their semantic domain colour,
 *          not the surrounding text colour. See Icon.css for how the size
 *          dimensions still flow from the props.
 *
 * PROPS contract (see `IconProps`):
 *   - name        required. One of the 14 documented IconName ids.
 *                 Unknown ids fall back to a transparent placeholder
 *                 (1x1 SVG) so the layout doesn't reflow.
 *   - size        12 / 14 / 16 / 20 px. Default 16. The 4 fixed steps
 *                 keep the icon family visually consistent — adding a
 *                 5th step is a UIUX violation, not a bug fix.
 *   - ariaLabel   optional. When set, the icon is exposed to screen
 *                 readers via `aria-label` + `role="img"`. When omitted
 *                 the icon is `aria-hidden="true"` (decorative). Always
 *                 omit for icons that visually duplicate adjacent text.
 *
 * Why we keep this in the Component<P> hierarchy even though it has no
 * listeners:
 *   The class-based contract makes it interchangeable with the rest of
 *   the surface (every visual node has a host element + props + render).
 *   That uniformity is what lets the demo grid below mount everything
 *   the same way.
 *
 * Keyboard: none — purely visual.
 */

import {Component} from "../../lib/component";
import {escapeAttr} from "../../lib/escape";

export type IconName =
  | "domain-senior-life"
  | "domain-family-cooking"
  | "domain-retirement-life"
  | "domain-mobile-tutor"
  | "domain-anti-scam"
  | "dot"
  | "alert"
  | "check"
  | "x"
  | "chevron-right"
  | "command"
  | "shift"
  | "enter"
  | "esc"
  // Day-3: Rail navigation glyphs. Each is a simple geometric mark — Rail
  // renders these icon-only with a tooltip carrying the Chinese label, so
  // pictograph clarity matters more than literal-meaning fidelity.
  | "kanban"
  | "schedule"
  | "analytics"
  | "editor"
  // Day-3: Compose toolbar — gear (advanced options) + sparkle (AI suggest).
  | "gear"
  | "sparkle";

export type IconSize = 12 | 14 | 16 | 20;

export interface IconProps {
  name: IconName;
  size?: IconSize;
  ariaLabel?: string;
}

const VALID_SIZES: ReadonlySet<IconSize> = new Set<IconSize>([12, 14, 16, 20]);

const safeSize = (v: IconSize | undefined): IconSize =>
  typeof v === "number" && VALID_SIZES.has(v) ? v : 16;

/**
 * Map of `domain-*` IconName → `/app/domain-icons/<id>.svg`. Populated
 * from the 5 known domain ids. Keep this list aligned with both
 * `web/public/domain-icons/*.svg` and `types/index.ts → DomainId`.
 */
const DOMAIN_ICON_PATH: Partial<Record<IconName, string>> = {
  "domain-senior-life": "/app/domain-icons/senior-life.svg",
  "domain-family-cooking": "/app/domain-icons/family-cooking.svg",
  "domain-retirement-life": "/app/domain-icons/retirement-life.svg",
  "domain-mobile-tutor": "/app/domain-icons/mobile-tutor.svg",
  "domain-anti-scam": "/app/domain-icons/anti-scam.svg"
};

/**
 * Hand-rolled inline SVG geometry for the 9 generic icons.
 *
 * Conventions:
 *   - 16x16 viewBox so all icons share a coordinate system, even when
 *     the rendered size is 12 / 14 / 20px. The browser scales uniformly.
 *   - `currentColor` for fill / stroke so the icon picks up the parent
 *     text colour (e.g. inside a danger badge, the icon paints danger).
 *   - Stroke-based icons use 1.4–1.6px stroke widths to read at 12px.
 *   - Each blob is one DOM string — kept inline so the bundle ships them
 *     in the JS chunk without a separate fetch.
 */
const INLINE_SVG: Record<
  | "dot"
  | "alert"
  | "check"
  | "x"
  | "chevron-right"
  | "command"
  | "shift"
  | "enter"
  | "esc"
  | "kanban"
  | "schedule"
  | "analytics"
  | "editor"
  | "gear"
  | "sparkle",
  string
> = {
  dot: '<circle cx="8" cy="8" r="3" fill="currentColor"/>',
  alert:
    '<path d="M8 2 L14 13 L2 13 Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8 6.5 V10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="8" cy="11.6" r="0.7" fill="currentColor"/>',
  check:
    '<path d="M3 8.5 L6.5 12 L13 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  x: '<path d="M4 4 L12 12 M12 4 L4 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  "chevron-right":
    '<path d="M6 3.5 L10.5 8 L6 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  command:
    '<path d="M5.5 5.5h5v5h-5z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="3.7" cy="3.7" r="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="12.3" cy="3.7" r="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="3.7" cy="12.3" r="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="12.3" cy="12.3" r="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/>',
  shift:
    '<path d="M8 2.5 L13.5 8 H10.5 V13 H5.5 V8 H2.5 Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
  enter:
    '<path d="M13 4 V8.5 a1.5 1.5 0 0 1 -1.5 1.5 H4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M6.5 7.5 L4 10 L6.5 12.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>',
  esc: '<rect x="2" y="4.5" width="12" height="7" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.3"/><text x="8" y="9.7" text-anchor="middle" font-family="ui-monospace, monospace" font-size="4.4" font-weight="600" fill="currentColor">ESC</text>',
  // Rail · 看板 — 3 stacked column rectangles (mimics the 5-column kanban).
  // Drawn as 3 cols not 5 to stay legible at 16px; visually still reads as
  // "columns of cards".
  kanban:
    '<rect x="2.2" y="3" width="3.2" height="10" rx="0.6" fill="none" stroke="currentColor" stroke-width="1.3"/><rect x="6.4" y="3" width="3.2" height="6.5" rx="0.6" fill="none" stroke="currentColor" stroke-width="1.3"/><rect x="10.6" y="3" width="3.2" height="8" rx="0.6" fill="none" stroke="currentColor" stroke-width="1.3"/>',
  // Rail · 排期 — calendar grid: header bar + 3-row 3-col dot matrix.
  schedule:
    '<rect x="2.2" y="3.2" width="11.6" height="10.6" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M2.2 6.2 H13.8" stroke="currentColor" stroke-width="1.3"/><circle cx="5" cy="9" r="0.7" fill="currentColor"/><circle cx="8" cy="9" r="0.7" fill="currentColor"/><circle cx="11" cy="9" r="0.7" fill="currentColor"/><circle cx="5" cy="11.6" r="0.7" fill="currentColor"/><circle cx="8" cy="11.6" r="0.7" fill="currentColor"/>',
  // Rail · 数据 — bar chart with 3 ascending bars + baseline.
  analytics:
    '<path d="M2.5 13 H13.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><rect x="3.5" y="9" width="2.4" height="3.8" rx="0.4" fill="currentColor"/><rect x="6.8" y="6" width="2.4" height="6.8" rx="0.4" fill="currentColor"/><rect x="10.1" y="3.2" width="2.4" height="9.6" rx="0.4" fill="currentColor"/>',
  // Rail · 编辑 — pencil tilted top-right to bottom-left.
  editor:
    '<path d="M11.3 2.7 L13.3 4.7 L5 13 L2.5 13.5 L3 11 Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M9.7 4.3 L11.7 6.3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
  // Compose · ⚙ gear — simplified cog with 4 teeth + center hole. We
  // hand-rolled this rather than rely on the 8-tooth Material design
  // canon because at 14px the extra teeth turn into a fuzzy ring.
  gear:
    '<circle cx="8" cy="8" r="2.4" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 1.5 V3.5 M8 12.5 V14.5 M1.5 8 H3.5 M12.5 8 H14.5 M3.4 3.4 L4.8 4.8 M11.2 11.2 L12.6 12.6 M3.4 12.6 L4.8 11.2 M11.2 4.8 L12.6 3.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
  // Compose · ✨ sparkle — 4-pointed star + small companion. Reads as
  // "AI magic" without resorting to a literal robot or wand glyph.
  sparkle:
    '<path d="M9 2 L10.1 6.4 L13.5 7.5 L10.1 8.6 L9 13 L7.9 8.6 L4.5 7.5 L7.9 6.4 Z" fill="currentColor"/><path d="M3.5 11.5 L4 13 L5.5 13.5 L4 14 L3.5 15.5 L3 14 L1.5 13.5 L3 13 Z" fill="currentColor" opacity="0.7"/>'
};

const FALLBACK_SVG = '<rect width="0" height="0" fill="none"/>';

const isDomainIcon = (name: IconName): boolean =>
  name.startsWith("domain-") && name in DOMAIN_ICON_PATH;

export class Icon extends Component<IconProps> {
  render(): void {
    const name = this.props.name;
    const size = safeSize(this.props.size);
    const ariaLabel = this.props.ariaLabel;
    const labelAttrs =
      typeof ariaLabel === "string" && ariaLabel.length > 0
        ? `role="img" aria-label="${escapeAttr(ariaLabel)}"`
        : 'aria-hidden="true"';

    if (isDomainIcon(name)) {
      const src = DOMAIN_ICON_PATH[name] ?? "";
      this.el.innerHTML = `<img class="icon icon--domain" data-icon="${escapeAttr(
        name
      )}" data-size="${size}" src="${escapeAttr(
        src
      )}" width="${size}" height="${size}" ${labelAttrs} />`;
      return;
    }

    const inlineKey = name as keyof typeof INLINE_SVG;
    const body = INLINE_SVG[inlineKey] ?? FALLBACK_SVG;
    this.el.innerHTML = `<svg class="icon icon--inline" data-icon="${escapeAttr(
      name
    )}" data-size="${size}" viewBox="0 0 16 16" width="${size}" height="${size}" ${labelAttrs}>${body}</svg>`;
  }
}
