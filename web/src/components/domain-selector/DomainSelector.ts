/**
 * DomainSelector — UIUX-SPEC §3 row "DomainSelector" + §2.1 顶栏域切换器
 * + §4.3 Compose 嵌入式域选择器.
 *
 * One component, two visual variants:
 *   - "compact"  → topbar-friendly (smaller height, tighter padding).
 *                  Currently a placeholder slot — TopBar wires it up
 *                  in S2 day-3, but the variant is also used in dev
 *                  fixtures.
 *   - "inline"   → embedded inside Compose. Slightly wider, the domain
 *                  label always renders next to the pill so the user
 *                  can read "家常菜" while typing.
 *
 * Why a `<details>` + `<summary>` underpinning instead of a custom
 * popover with `click outside` listeners:
 *   `<details>` already gives us:
 *     - Keyboard support (Enter/Space toggles, Esc closes)
 *     - "Click outside closes" by setting `open` back to false on a
 *       document-level pointerdown listener (we still need this — see
 *       below — but for the OPENED state only).
 *     - Built-in semantics for screen readers (the `<summary>` is a
 *       button; the inner content is the disclosure).
 *   We DO add a doc-level pointerdown handler so clicking elsewhere on
 *   the page closes the popover, because the native `<details>` only
 *   closes on a click ON the summary itself. Day-4 lands the keyboard-nav
 *   contract (arrow keys cycle items + Enter selects); today the click
 *   path covers the happy case.
 *
 * `__all__` rendering:
 *   `__all__` is the "all domains" read-only filter (PRODUCT-SPEC §8
 *   pain point #1). Inside the popover it lives at the top of the list,
 *   labelled "全部垂类（只读）" with a grey ring DomainPill. Selecting it
 *   propagates to `onChange`, but downstream consumers (Compose) react
 *   by disabling all controls — see UIUX §4.7.
 *
 * `includeAll`:
 *   When false, `__all__` is omitted from the dropdown entirely. We use
 *   this from Compose-inline because Compose already disables itself
 *   under `__all__`; once disabled, the user can ONLY re-enable creation
 *   by switching domain via the topbar selector (which keeps
 *   includeAll=true). This avoids the "can't recover from `__all__`"
 *   trap.
 *
 * Capability hint icons inside the dropdown:
 *   Each row shows the canonical domain label PLUS small `data-cap`
 *   markers when the domain advertises `aiTopicSuggestion` (✦ marker)
 *   or `redoFromData` (◇ marker). These are SVG glyphs, not emoji
 *   — UI-UX rule: no emoji in the SPA shell. The glyphs are decorative
 *   (aria-hidden) — the textual label "AI 建议" / "数据回炉" is appended
 *   for screen readers.
 *
 * Keyboard:
 *   - Tab to summary → Enter/Space toggles (native).
 *   - Day-4 will add: ArrowDown/Up cycles options, Enter selects, Esc closes.
 *
 * PROPS contract:
 *   - value         required. The currently-selected domain id (controlled).
 *   - onChange      required. Fires with the new id when the user picks.
 *   - catalog       required. From `$domainCatalog`. Used to render the
 *                   row labels + capability hints; `__all__` synthesises
 *                   its own label since it's not a real registered domain.
 *   - includeAll    default true. Toggles whether `__all__` is offered.
 *   - variant       default "compact". Switches CSS sizing tokens.
 */

import {Component} from "../../lib/component";
import {escapeAttr, escapeHtml} from "../../lib/escape";
import {safeDomain} from "../../lib/state-guards";
import type {ClientDomainInfo} from "../../types/api";
import type {DomainId} from "../../types/index";

import {DomainPill} from "../domain-pill/DomainPill";

export type DomainSelectorVariant = "compact" | "inline";

export interface DomainSelectorProps {
  value: DomainId;
  onChange: (next: DomainId) => void;
  catalog: ReadonlyArray<ClientDomainInfo>;
  includeAll?: boolean;
  variant?: DomainSelectorVariant;
}

/**
 * Authoritative label table — same source as DomainPill. Duplicating the
 * map here keeps DomainSelector self-contained for tests; the pill still
 * paints its own swatch via DomainPill.
 */
const DOMAIN_LABEL: Record<DomainId, string> = {
  "senior-life": "银龄生活",
  "family-cooking": "家常菜",
  "retirement-life": "退休生活",
  "mobile-tutor": "手机教学",
  "anti-scam": "反诈防骗",
  __all__: "全部垂类（只读）"
};

const VARIANTS: ReadonlySet<DomainSelectorVariant> = new Set<
  DomainSelectorVariant
>(["compact", "inline"]);

const safeVariant = (v: DomainSelectorVariant | undefined): DomainSelectorVariant =>
  v && VARIANTS.has(v) ? v : "compact";

/**
 * Internal state — kept off-class via WeakMap for the same reason as
 * KanbanPage / List: the `useDefineForClassFields` ordering trap.
 */
interface SelectorState {
  /** The host details element, captured each render so the doc-level
   *  pointerdown can decide if the click was inside or outside. */
  detailsEl: HTMLDetailsElement | null;
}

const selectorState = new WeakMap<object, SelectorState>();

export class DomainSelector extends Component<DomainSelectorProps> {
  private state(): SelectorState {
    let s = selectorState.get(this);
    if (!s) {
      s = {detailsEl: null};
      selectorState.set(this, s);
    }
    return s;
  }

  render(): void {
    const value = safeDomain(this.props.value);
    const catalog = this.props.catalog ?? [];
    const includeAll = this.props.includeAll !== false;
    const variant = safeVariant(this.props.variant);

    const valueLabel = DOMAIN_LABEL[value] ?? "未知域";

    // Build the dropdown rows. We list the 5 real domains in catalog
    // order, then prepend `__all__` if includeAll. We deliberately do
    // NOT sort alphabetically — catalog order matches the backend's
    // registration order, which is the team's canonical mental model.
    const rows: Array<{id: DomainId; label: string; info?: ClientDomainInfo}> = [];
    if (includeAll) {
      rows.push({id: "__all__", label: DOMAIN_LABEL.__all__});
    }
    for (const info of catalog) {
      // Skip `__all__` if it ever appears in the catalog (it shouldn't
      // — the backend doesn't register it — but defence in depth).
      if (info.id === "__all__") continue;
      const id = safeDomain(info.id);
      rows.push({id, label: info.label || DOMAIN_LABEL[id], info});
    }

    this.el.innerHTML = `<details class="domain-selector" data-variant="${escapeAttr(
      variant
    )}" data-value="${escapeAttr(value)}">
  <summary class="domain-selector__summary" aria-haspopup="listbox" aria-label="切换域：当前 ${escapeAttr(
    valueLabel
  )}">
    <span class="domain-selector__pill" data-slot="current-pill"></span>
    <span class="domain-selector__current-label">${escapeHtml(valueLabel)}</span>
    <span class="domain-selector__chevron" data-slot="chevron" aria-hidden="true"></span>
  </summary>
  <div class="domain-selector__popover" role="listbox" aria-label="选择域">
    ${rows
      .map((r) => this.renderRow(r, value === r.id))
      .join("")}
  </div>
</details>`;

    // Hydrate the slots with proper components.
    this.hydrateRowSlots(rows);
    const currentSlot = this.el.querySelector<HTMLElement>(
      "[data-slot='current-pill']"
    );
    if (currentSlot) {
      new DomainPill(currentSlot, {domain: value, size: "sm", showLabel: false});
    }

    // Wire interactions.
    const details = this.el.querySelector<HTMLDetailsElement>(".domain-selector");
    this.state().detailsEl = details;
    if (!details) return;

    // Listen for clicks on individual options. We use event delegation
    // on the popover — one listener instead of N — so the listener
    // count stays bounded (R9 contract).
    const popover = details.querySelector<HTMLElement>(".domain-selector__popover");
    if (popover) {
      this.addListener(popover, "click", (ev) => {
        const target = ev.target as HTMLElement | null;
        const button = target?.closest<HTMLButtonElement>("[data-domain-option]");
        if (!button) return;
        ev.preventDefault();
        const id = button.dataset.domainOption as DomainId | undefined;
        if (!id) return;
        const safe = safeDomain(id);
        // Close the popover before invoking the callback so a callback
        // that tears down our host doesn't leave a half-open `<details>`.
        details.open = false;
        if (safe !== safeDomain(this.props.value)) {
          this.props.onChange(safe);
        }
      });
    }

    // Doc-level "click outside closes" — only active while we're open.
    this.addListener(document, "pointerdown", (ev) => {
      if (!details.open) return;
      const target = ev.target as Node | null;
      if (target && details.contains(target)) return;
      details.open = false;
    });

    // S2 day-4 — popover keyboard (UIUX-SPEC §6 选择器子规则).
    //   Esc            close popover, no change
    //   ArrowDown / j  next option (wrap to first)
    //   ArrowUp / k    previous option (wrap to last)
    //   Home / End     first / last option
    //   Enter / Space  activate currently-focused option
    // We move physical focus inside the popover so a real Tab from
    // the summary already lands on the highlighted option.
    const focusable = (): HTMLButtonElement[] =>
      Array.from(
        details.querySelectorAll<HTMLButtonElement>("[data-domain-option]")
      );
    const currentIndex = (): number => {
      const opts = focusable();
      const ae = document.activeElement;
      return opts.findIndex((o) => o === ae);
    };
    const focusAt = (idx: number): void => {
      const opts = focusable();
      if (opts.length === 0) return;
      const wrapped = ((idx % opts.length) + opts.length) % opts.length;
      opts[wrapped]!.focus();
    };

    this.addListener(details, "keydown", (ev) => {
      const e = ev as KeyboardEvent;
      // Allow ArrowDown / j to open a closed popover (UIUX §6 选择器);
      // every other key needs the popover already open to do anything.
      const openShortcut = e.key === "ArrowDown" || e.key === "j";
      if (!details.open && !openShortcut && e.key !== "Escape") return;
      switch (e.key) {
        case "Escape":
          if (details.open) {
            e.preventDefault();
            details.open = false;
            details
              .querySelector<HTMLElement>(".domain-selector__summary")
              ?.focus();
          }
          return;
        case "ArrowDown":
        case "j": {
          if (!details.open) {
            details.open = true;
            // Wait one frame for the popover to mount, then focus first.
            requestAnimationFrame(() => focusAt(0));
            e.preventDefault();
            return;
          }
          e.preventDefault();
          focusAt(currentIndex() + 1);
          return;
        }
        case "ArrowUp":
        case "k": {
          if (!details.open) return;
          e.preventDefault();
          const cur = currentIndex();
          focusAt(cur < 0 ? -1 : cur - 1);
          return;
        }
        case "Home":
          if (details.open) {
            e.preventDefault();
            focusAt(0);
          }
          return;
        case "End":
          if (details.open) {
            e.preventDefault();
            focusAt(focusable().length - 1);
          }
          return;
        default:
          return;
      }
    });
  }

  /**
   * Render one option row's outer markup. The DomainPill + capability
   * markers are mounted post-innerHTML in `hydrateRowSlots`.
   */
  private renderRow(
    row: {id: DomainId; label: string; info?: ClientDomainInfo},
    selected: boolean
  ): string {
    const aiCap = row.info?.capabilities?.aiTopicSuggestion === true;
    const redoCap = row.info?.capabilities?.redoFromData === true;
    const capMarkers: string[] = [];
    if (aiCap) {
      // ✦ — AI 建议. Hand-rolled SVG keeps us emoji-free.
      capMarkers.push(
        `<span class="domain-selector__cap" data-cap="ai" aria-label="支持 AI 建议"><svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true"><path d="M8 2 L9.2 6.6 L13.5 8 L9.2 9.4 L8 14 L6.8 9.4 L2.5 8 L6.8 6.6 Z" fill="currentColor"/></svg></span>`
      );
    }
    if (redoCap) {
      // ◇ — 数据回炉. Diamond outline.
      capMarkers.push(
        `<span class="domain-selector__cap" data-cap="redo" aria-label="支持数据回炉"><svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true"><path d="M8 2.5 L13.5 8 L8 13.5 L2.5 8 Z" fill="none" stroke="currentColor" stroke-width="1.3"/></svg></span>`
      );
    }

    // BP-12 M3+ rollout — growth-path chip (产品决定 ③).
    // 显示当前域在"冷启动 → 预热 → 生产"成长曲线的哪一档，以及距下一档差
    // 多少样本。让运营 0 秒看明白"为什么 AI 建议按钮在某些域是灰的"。
    // 数据由后端 capabilities.growthTier + publishedSampleCount 派生。
    const tier = row.info?.capabilities?.growthTier;
    const sampleCount = row.info?.capabilities?.publishedSampleCount;
    let growthChip = "";
    if (tier && sampleCount !== undefined) {
      const tierLabels: Record<string, string> = {
        "cold-start": "冷启动",
        "warming-up": "预热中",
        "production": "生产中"
      };
      const thresholds: Record<string, number> = {
        "cold-start": 10,
        "warming-up": 30,
        "production": Infinity
      };
      const nextThreshold = thresholds[tier];
      const tierLabel = tierLabels[tier] ?? tier;
      const detail =
        tier === "production"
          ? `${sampleCount} 样本`
          : `${sampleCount}/${nextThreshold} 样本`;
      growthChip = `<span class="domain-selector__growth" data-tier="${escapeAttr(
        tier
      )}" title="${escapeAttr(`${tierLabel}（${detail}）— ${
        tier === "cold-start"
          ? "手工累积样本，达 10 条进入预热"
          : tier === "warming-up"
            ? "AI 建议可用，达 30 条解锁完整生产能力"
            : "全功能可用"
      }`)}"><span class="domain-selector__growth-dot"></span>${escapeHtml(
        tierLabel
      )} · <span class="mono">${escapeHtml(String(sampleCount))}</span></span>`;
    }

    return `<button type="button" class="domain-selector__option" role="option" data-domain-option="${escapeAttr(
      row.id
    )}" data-selected="${selected ? "true" : "false"}" aria-selected="${
      selected ? "true" : "false"
    }">
      <span class="domain-selector__option-pill" data-row-pill="${escapeAttr(row.id)}"></span>
      <span class="domain-selector__option-label">${escapeHtml(row.label)}</span>
      ${growthChip}
      ${capMarkers.length > 0 ? `<span class="domain-selector__caps">${capMarkers.join("")}</span>` : ""}
    </button>`;
  }

  private hydrateRowSlots(
    rows: ReadonlyArray<{id: DomainId; label: string; info?: ClientDomainInfo}>
  ): void {
    for (const row of rows) {
      const slot = this.el.querySelector<HTMLElement>(
        `[data-row-pill='${row.id}']`
      );
      if (!slot) continue;
      new DomainPill(slot, {domain: row.id, size: "sm", showLabel: false});
    }
  }
}

/**
 * Convenience entry — mirrors `mountX` style across the SPA.
 */
export const mountDomainSelector = (
  host: HTMLElement,
  props: DomainSelectorProps
): DomainSelector => new DomainSelector(host, props);
