/**
 * SplitDrawer — the M2 S3 详情抽屉.
 *
 * Authoritative spec: docs/UIUX-SPEC-channel-studio.md §3 ("SplitDrawer")
 * + §4.2 (审核抽屉 720 width layout) + §4.5 (排期详情抽屉 tab list).
 *
 * Layout (within `el`):
 *   .split-drawer[data-open="…"]
 *     ├── .split-drawer__backdrop  (click → close)
 *     └── .split-drawer__shell
 *         ├── .split-drawer__head        (domain pill + title + close btn)
 *         ├── .split-drawer__body
 *         │   ├── .split-drawer__left    (plan + compliance summary)
 *         │   └── .split-drawer__right   (tab strip + tab body)
 *         └── (focus trap is implemented in JS)
 *
 * Wiring expectations:
 *   - Subscribe `$drawer` → call `update({hash})` to (re)render content
 *   - Subscribe `$entries` / `$jobs` → call `update({})` so the body
 *     re-renders against fresh data
 *   - Closing the drawer: emit `"close"` (parent owns nav: usually
 *     `router.setDrawer(null)`)
 *   - Tab switch: emit `"tab-change"` with `{tab}` detail
 *   - Scene jump (J/K): emit `"scene-jump"` with `{direction}` detail
 *
 * Why we do NOT directly mount tab components here:
 *   The parent (drawer host in `main.ts`) owns the wiring between tab
 *   identity and the actual tab component. SplitDrawer is a presentation
 *   shell — it renders the chrome and accepts a `tabContent` HTMLElement
 *   that the parent already constructed and lifecycle-manages.
 *
 * Keyboard contract (UIUX-SPEC §6 "审核 / 详情抽屉"):
 *   - Esc            → close
 *   - 1 … 4          → jump to tab index (only when drawer focused)
 *   - Tab / Shift-Tab→ cycle through interactive elements within drawer
 *   - J / K          → emit scene-jump (next / prev)
 *
 * NB: hash sync is OUT of scope here — the router owns it. SplitDrawer
 * cares only about its own open/close emit, and the parent translates
 * that into a `router.setDrawer(null)` call.
 */

import {Component} from "../../lib/component";
import {escapeAttr, escapeHtml} from "../../lib/escape";

import {DomainPill} from "../domain-pill/DomainPill";
import {Badge} from "../badge/Badge";
import {safeDomain} from "../../lib/state-guards";

import type {DomainId, DrawerTab} from "../../types/index";

/**
 * Active drawer "info bar" — purely visual. The drawer renders whatever
 * the parent passes; we never compute these from a store directly.
 */
export interface SplitDrawerHeader {
  entryId: string;
  /** Plan / topic title (the long humane string). */
  title: string;
  /** Status pill — drives the badge variant + label. */
  statusLabel: string;
  statusTone: "success" | "warn" | "danger" | "neutral";
  domain: DomainId;
  /** ≥ 0 — shown as "AI 已自动修复 N 项" if positive. */
  autoFixCount?: number;
}

/**
 * One tab spec — title is rendered on the tab strip; `id` is the
 * `DrawerTab` enum value used in the URL hash.
 */
export interface SplitDrawerTabSpec {
  id: DrawerTab;
  label: string;
  /** Optional small dot indicator (e.g. orange when soften > 0). */
  badge?: number | null;
  /** When false, the tab strip renders this entry as disabled (not
   *  removed — keeps positional 1/2/3/4 stable). */
  enabled?: boolean;
}

export interface SplitDrawerProps {
  open: boolean;
  header: SplitDrawerHeader | null;
  tabs: ReadonlyArray<SplitDrawerTabSpec>;
  activeTab: DrawerTab;
  /** Built by the parent — already a populated DOM node. */
  leftContent: HTMLElement | null;
  /** Built by the parent — already a populated DOM node. */
  tabContent: HTMLElement | null;
}

/** Outgoing event payloads. */
export interface SplitDrawerTabChangeDetail {
  tab: DrawerTab;
}
export interface SplitDrawerSceneJumpDetail {
  direction: "next" | "prev";
}

const TAB_KEY_NUMBERS: ReadonlyArray<string> = ["1", "2", "3", "4"];

/**
 * Render the in-shell HTML scaffolding. The leftContent / tabContent are
 * mounted as live DOM nodes (replaceChildren) so the parent retains
 * lifecycle ownership.
 */
export class SplitDrawer extends Component<SplitDrawerProps> {
  render(): void {
    const {open, header, tabs, activeTab} = this.props;

    if (!open || !header) {
      this.el.innerHTML = "";
      return;
    }

    const entryIdHtml = escapeHtml(header.entryId);
    const titleHtml = escapeHtml(header.title);
    // statusTone / statusLabel are consumed directly by the Badge child
    // mounted in mountChildren() — they don't need template-side escape.
    const domainAttr = escapeAttr(safeDomain(header.domain));
    const autoFixCount = Math.max(0, header.autoFixCount ?? 0);

    const tabsHtml = tabs
      .map((t, idx) => {
        const isActive = t.id === activeTab;
        const enabled = t.enabled !== false;
        const dot = typeof t.badge === "number" && t.badge > 0
          ? `<span class="split-drawer__tab-dot" aria-label="${escapeAttr(
              `${t.badge} 项待处理`
            )}">${t.badge}</span>`
          : "";
        const cls = [
          "split-drawer__tab",
          isActive ? "split-drawer__tab--active" : "",
          !enabled ? "split-drawer__tab--disabled" : ""
        ].filter(Boolean).join(" ");
        const key = TAB_KEY_NUMBERS[idx] ?? "";
        return `<button type="button"
          class="${cls}"
          role="tab"
          aria-selected="${isActive ? "true" : "false"}"
          aria-disabled="${enabled ? "false" : "true"}"
          tabindex="${isActive ? "0" : "-1"}"
          data-tab-id="${escapeAttr(t.id)}"
          data-tab-key="${escapeAttr(key)}">
          ${escapeHtml(t.label)}
          ${dot}
        </button>`;
      })
      .join("");

    this.el.innerHTML = `<div class="split-drawer" data-open="true" data-active-tab="${escapeAttr(
      activeTab
    )}" role="dialog" aria-modal="true" aria-labelledby="split-drawer-title">
      <div class="split-drawer__backdrop" data-action="close" aria-hidden="true"></div>
      <section class="split-drawer__shell" data-domain="${domainAttr}">
        <header class="split-drawer__head">
          <span class="split-drawer__pill" data-slot="pill"></span>
          <span class="split-drawer__entry-id" title="entry id">${entryIdHtml}</span>
          <h2 class="split-drawer__title" id="split-drawer-title">${titleHtml}</h2>
          <span class="split-drawer__status" data-slot="status"></span>
          ${
            autoFixCount > 0
              ? `<span class="split-drawer__autofix">AI 已自动修复 ${autoFixCount} 项</span>`
              : ""
          }
          <button type="button"
            class="split-drawer__close"
            data-action="close"
            aria-label="关闭抽屉">×</button>
        </header>
        <div class="split-drawer__body">
          <aside class="split-drawer__left" data-slot="left" aria-label="计划与场景"></aside>
          <section class="split-drawer__right">
            <div class="split-drawer__tabs" role="tablist" aria-label="详情 tab">
              ${tabsHtml}
            </div>
            <div class="split-drawer__tabpanel" role="tabpanel" data-slot="tabpanel"></div>
          </section>
        </div>
      </section>
    </div>`;

    this.mountChildren();
    this.bindEvents();
  }

  private mountChildren(): void {
    const header = this.props.header!;
    const pillSlot = this.el.querySelector<HTMLElement>("[data-slot='pill']");
    if (pillSlot) {
      new DomainPill(pillSlot, {
        domain: safeDomain(header.domain),
        size: "sm",
        showLabel: true
      });
    }
    const statusSlot = this.el.querySelector<HTMLElement>("[data-slot='status']");
    if (statusSlot) {
      new Badge(statusSlot, {
        variant: header.statusTone,
        label: header.statusLabel
      });
    }

    const leftSlot = this.el.querySelector<HTMLElement>("[data-slot='left']");
    if (leftSlot && this.props.leftContent) {
      leftSlot.replaceChildren(this.props.leftContent);
    }

    const panel = this.el.querySelector<HTMLElement>("[data-slot='tabpanel']");
    if (panel && this.props.tabContent) {
      panel.replaceChildren(this.props.tabContent);
    }
  }

  private bindEvents(): void {
    // Close affordances — backdrop + × button.
    const closers = this.el.querySelectorAll<HTMLElement>("[data-action='close']");
    closers.forEach((node) => {
      this.addListener(node, "click", (e) => {
        e.preventDefault();
        this.emit<void>("close", undefined as void);
      });
    });

    // Tab strip clicks.
    const tabBtns = this.el.querySelectorAll<HTMLButtonElement>(
      ".split-drawer__tab"
    );
    tabBtns.forEach((btn) => {
      this.addListener(btn, "click", () => {
        if (btn.getAttribute("aria-disabled") === "true") return;
        const next = btn.dataset.tabId as DrawerTab | undefined;
        if (next) {
          this.emit<SplitDrawerTabChangeDetail>("tab-change", {tab: next});
        }
      });
    });

    // Keyboard — Esc / 1..4 / J / K / Tab + Shift-Tab.
    this.addListener(document, "keydown", (ev) => {
      const e = ev as KeyboardEvent;
      if (!this.props.open) return;
      // Don't trap typing into form fields inside the drawer.
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable === true;
      if (e.key === "Escape") {
        if (isInput) return;
        e.preventDefault();
        this.emit<void>("close", undefined as void);
        return;
      }
      if (!isInput && (e.key === "j" || e.key === "J")) {
        e.preventDefault();
        this.emit<SplitDrawerSceneJumpDetail>("scene-jump", {direction: "next"});
        return;
      }
      if (!isInput && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        this.emit<SplitDrawerSceneJumpDetail>("scene-jump", {direction: "prev"});
        return;
      }
      // 1..4 → tab N
      if (!isInput && TAB_KEY_NUMBERS.includes(e.key)) {
        const idx = Number(e.key) - 1;
        const target = this.props.tabs[idx];
        if (target && target.enabled !== false) {
          e.preventDefault();
          this.emit<SplitDrawerTabChangeDetail>("tab-change", {tab: target.id});
        }
        return;
      }
      // Tab / Shift-Tab → focus trap. We keep it simple: when the
      // active element is OUTSIDE the drawer, move focus back inside.
      if (e.key === "Tab") {
        const drawerRoot = this.el.querySelector<HTMLElement>(".split-drawer");
        if (!drawerRoot) return;
        const focusables = drawerRoot.querySelectorAll<HTMLElement>(
          "button, [href], input, textarea, select, [tabindex]:not([tabindex='-1'])"
        );
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
  }
}

/** Convenience constructor pairing with the host element. */
export const mountSplitDrawer = (
  host: HTMLElement,
  props: SplitDrawerProps
): SplitDrawer => new SplitDrawer(host, props);
