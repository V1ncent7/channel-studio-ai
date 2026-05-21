/**
 * Kbd — UIUX-SPEC §3 row "Kbd". Renders one or more keyboard keys.
 *
 * Why an array of keys instead of a single string:
 *   The component renders each key as a separate `<kbd>` element with a
 *   small gap. That visually communicates "these go together" (e.g.
 *   ⌘K, g d) without us parsing arbitrary user-typed strings ("⌘+K",
 *   "Cmd-K", "⌘ K"…). The caller's intent is unambiguous.
 *
 * Why we don't try to render a `+` separator:
 *   Some chord types (vim-style `g d`) read better with whitespace, and
 *   single-key shortcuts (`?`) shouldn't have any separator at all.
 *   Letting CSS gap drive the spacing keeps the markup uniform.
 *
 * PROPS contract:
 *   - keys      required array of strings. Each becomes a <kbd> child.
 *               Non-string entries are coerced via `String(...)`.
 *   - size      "sm" (default) for inline meta; "md" for command-palette
 *               hints where the keys need to read at distance.
 *
 * Keyboard: none — purely informational glyph (UIUX §3 empty cell).
 */

import {Component} from "../../lib/component";
import {escapeAttr, escapeHtml} from "../../lib/escape";

export type KbdSize = "sm" | "md";

export interface KbdProps {
  keys: string[];
  size?: KbdSize;
}

const SIZE_VALUES: ReadonlySet<KbdSize> = new Set<KbdSize>(["sm", "md"]);

const safeSize = (v: KbdSize | undefined): KbdSize =>
  v && SIZE_VALUES.has(v) ? v : "sm";

export class Kbd extends Component<KbdProps> {
  render(): void {
    const size = safeSize(this.props.size);
    const keys = Array.isArray(this.props.keys) ? this.props.keys : [];

    const keyHtml = keys
      .map((k) => `<kbd class="kbd__key">${escapeHtml(String(k))}</kbd>`)
      .join("");

    this.el.innerHTML = `<span class="kbd" data-size="${escapeAttr(
      size
    )}">${keyHtml}</span>`;
  }
}
