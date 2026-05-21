/**
 * TopBar — UIUX-SPEC §2.1 the persistent shell header.
 *
 * Single-row layout, three regions:
 *   - left:   brand mark "Channel Studio" (small, dim)
 *   - middle: StickyCounts (5-column totals from $columnTotals)
 *   - right:  SseDot + ⌘K trigger (visual placeholder; key binding day-4)
 *
 * 44px tall — set as `--topbar-height` in tokens.css. The CSS contract
 * says the kanban scroll container's `padding-top` must equal this so
 * the sticky Compose bar lines up underneath. We do NOT inline the
 * height here — components consume the token.
 *
 * `__all__` read-only顶贴条 (UIUX §4.7):
 *   When `$activeDomain === "__all__"` we prepend a 32px warm-tinted
 *   bar above the main row reading "仅查看 · 切换具体域以创作". The
 *   banner is rendered inside this component (not a standalone widget)
 *   because it shares the topbar's full-width column and visual stack.
 *
 * Why we don't subscribe to $columnTotals here directly: StickyCounts
 * already does. We only subscribe to $activeDomain (to flip the banner)
 * — this stays out of the SSE-driven redraw path.
 *
 * The brand mark is intentionally text-only. UIUX bans logos that
 * compete with domain pills for attention; "Channel Studio" set in
 * `--text-dim` gives the user a wayfinding anchor without yelling.
 */

import {Component} from "../../lib/component";
import {escapeHtml} from "../../lib/escape";
import {$activeDomain} from "../../store/domain";
import type {DomainId} from "../../types/index";

import {Icon} from "../icon/Icon";
import {Kbd} from "../kbd/Kbd";

import {SseDot} from "./SseDot";
import {StickyCounts} from "./StickyCounts";

interface TopBarState {
  activeDomain: DomainId;
  unsub: (() => void) | null;
}

const topBarState = new WeakMap<object, TopBarState>();

export class TopBar extends Component<Record<string, never>> {
  private state(): TopBarState {
    let s = topBarState.get(this);
    if (!s) {
      s = {activeDomain: $activeDomain.get(), unsub: null};
      topBarState.set(this, s);
    }
    return s;
  }

  constructor(host: HTMLElement) {
    super(host, {} as Record<string, never>);
    const s = this.state();
    s.unsub = $activeDomain.subscribe((next) => {
      const cur = this.state();
      if (next === cur.activeDomain) return;
      cur.activeDomain = next;
      this.update({});
    });
  }

  render(): void {
    const s = this.state();
    const isReadonly = s.activeDomain === "__all__";

    this.el.innerHTML = `<div class="topbar" data-readonly="${isReadonly ? "true" : "false"}">
      ${
        isReadonly
          ? `<div class="topbar__readonly-banner" role="status">${escapeHtml(
              "仅查看 · 切换具体域以创作"
            )}</div>`
          : ""
      }
      <div class="topbar__row">
        <div class="topbar__brand" aria-label="Channel Studio">
          <span class="topbar__brand-mark">Channel Studio</span>
        </div>
        <div class="topbar__counts" data-slot="counts"></div>
        <div class="topbar__right">
          <button type="button" class="topbar__cmdk" data-slot="cmdk-trigger" aria-label="命令面板（day-4）" title="命令面板（day-4）">
            <span data-slot="cmdk-icon"></span>
            <span data-slot="cmdk-kbd"></span>
          </button>
          <span class="topbar__sse" data-slot="sse"></span>
        </div>
      </div>
    </div>`;

    const countsSlot = this.el.querySelector<HTMLElement>("[data-slot='counts']");
    if (countsSlot) new StickyCounts(countsSlot);

    const sseSlot = this.el.querySelector<HTMLElement>("[data-slot='sse']");
    if (sseSlot) new SseDot(sseSlot);

    const cmdkIcon = this.el.querySelector<HTMLElement>("[data-slot='cmdk-icon']");
    if (cmdkIcon) new Icon(cmdkIcon, {name: "command", size: 14, ariaLabel: "命令面板"});

    const cmdkKbd = this.el.querySelector<HTMLElement>("[data-slot='cmdk-kbd']");
    if (cmdkKbd) new Kbd(cmdkKbd, {keys: ["⌘", "K"]});

    // Day-3: ⌘K trigger is a visual placeholder. Clicking it logs to
    // console for verification; day-4 wires the real palette.
    const cmdkBtn = this.el.querySelector<HTMLButtonElement>("[data-slot='cmdk-trigger']");
    if (cmdkBtn) {
      this.addListener(cmdkBtn, "click", () => {
        // eslint-disable-next-line no-console -- day-3 placeholder, replaced day-4.
        console.info("[topbar] cmdk trigger clicked (day-4 wires palette)");
      });
    }
  }

  override destroy(): void {
    const s = this.state();
    if (s.unsub) {
      s.unsub();
      s.unsub = null;
    }
    super.destroy();
  }
}

export const mountTopBar = (host: HTMLElement): TopBar => new TopBar(host);
