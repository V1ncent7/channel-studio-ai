/**
 * DomainPill — UIUX-SPEC §3 row "DomainPill" (with §1.1 5-domain palette).
 *
 * Why the chinese label is hard-coded inside this component, not a prop:
 *   The same domain id MUST always render with the same Chinese label.
 *   Letting the caller pass `label` invites drift ("家常菜" vs "家常菜·买菜厨房")
 *   across screens. Centralising the mapping here means adding a domain
 *   = one diff in one file (plus types/index.ts + state-guards.ts).
 *
 * Why `__all__` gets a grey ring instead of a colour:
 *   `__all__` is the read-only aggregate view. UIUX §4.7 says the user
 *   must know "0 seconds" that they're in read-only mode. Painting
 *   `__all__` with a domain colour would suggest it's just another
 *   editable scope. Grey ring = explicit "not a real domain".
 *
 * PROPS contract:
 *   - domain      required. Any of the 5 ids + "__all__".
 *                 Passed through `safeDomain` so a malformed value falls
 *                 back to senior-life rather than exploding.
 *   - size        "sm" (16px tall) / "md" (20px tall, default).
 *   - showLabel   default true. When false, only the colour swatch
 *                 renders — used in dense list rows where horizontal
 *                 space is at a premium. The ARIA label still carries
 *                 the Chinese label for screen readers.
 *
 * Keyboard: none (UIUX §3 "键盘行为" empty).
 */

import {Component} from "../../lib/component";
import {escapeAttr, escapeHtml} from "../../lib/escape";
import {safeDomain} from "../../lib/state-guards";
import type {DomainId} from "../../types/index";

export type DomainPillSize = "sm" | "md";

export interface DomainPillProps {
  domain: DomainId;
  size?: DomainPillSize;
  showLabel?: boolean;
}

/**
 * Authoritative domain → Chinese label table. Mirrors CLAUDE.md ·
 * "Installed domains". Adding a domain backend-side without updating this
 * map produces the fallback "未知域" string — visible enough that QA will
 * catch the omission.
 */
const DOMAIN_LABEL: Record<DomainId, string> = {
  "senior-life": "银龄生活",
  "family-cooking": "家常菜",
  "retirement-life": "退休生活",
  "mobile-tutor": "手机教学",
  "anti-scam": "反诈防骗",
  __all__: "全部垂类（只读）"
};

const SIZE_VALUES: ReadonlySet<DomainPillSize> = new Set<DomainPillSize>([
  "sm",
  "md"
]);

const safeSize = (v: DomainPillSize | undefined): DomainPillSize =>
  v && SIZE_VALUES.has(v) ? v : "md";

export class DomainPill extends Component<DomainPillProps> {
  render(): void {
    const domain = safeDomain(this.props.domain);
    const size = safeSize(this.props.size);
    const showLabel = this.props.showLabel !== false;
    const label = DOMAIN_LABEL[domain] ?? "未知域";

    const domainAttr = escapeAttr(domain);
    const sizeAttr = escapeAttr(size);
    const labelHtml = escapeHtml(label);

    // The dot is a separate span so we can paint just the dot via the
    // domain css var, while the pill background stays neutral. For
    // __all__ we additionally render a grey ring.
    this.el.innerHTML = `<span class="domain-pill" data-domain="${domainAttr}" data-size="${sizeAttr}" aria-label="${escapeAttr(
      label
    )}"><span class="domain-pill__dot" aria-hidden="true"></span>${
      showLabel ? `<span class="domain-pill__label">${labelHtml}</span>` : ""
    }</span>`;
  }
}
