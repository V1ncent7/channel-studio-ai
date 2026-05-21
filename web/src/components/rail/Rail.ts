/**
 * Rail — UIUX-SPEC §2.4 left-side icon-only navigation.
 *
 * 4 vertical buttons (top → bottom):
 *   - kanban    看板 (Channel Studio main view, today's only mounted page)
 *   - schedule  排期 (legacy /app/schedule.html — wired in S4)
 *   - analytics 数据 (legacy /app/analytics.html — wired in S4)
 *   - editor    编辑 (legacy /app/editor.html — wired in S4)
 *
 * Today the rail is purely advisory — clicking a non-active item only
 * `console.info`s. The 4 legacy HTML pages are still shipping (the user
 * is mid-migration), and routing them through the SPA shell is a S4
 * concern. Day-3's job is to make sure the visual shell is in place +
 * the navigation contract is testable.
 *
 * Visual:
 *   - 56px wide column.
 *   - Each button is 40×40 with a 24×24 icon inside.
 *   - Active button shows a 2px warm bar on its LEFT edge — the bar is
 *     a `::before` pseudo, so the icon position stays stable.
 *   - Hover lifts the background to bg-elevated.
 *
 * Accessibility:
 *   - The whole `<nav>` carries `aria-label="主导航"`.
 *   - Each button has `aria-label` (Chinese) + `title` (Chinese tooltip).
 *   - Active button is marked `aria-current="page"`.
 *
 * Why 4 buttons and not "kanban + dropdown for the rest":
 *   PRODUCT-SPEC § wants legacy pages first-class during the migration —
 *   hiding them in a dropdown would cause Sales / Ops users to think the
 *   page was "removed". Once S4 lands the SPA-internal routing, these
 *   become real router pushes.
 */

import {Component} from "../../lib/component";
import {escapeAttr, escapeHtml} from "../../lib/escape";
import {$activeDomain} from "../../store/domain";

import {Icon} from "../icon/Icon";

export type RailTarget = "kanban" | "schedule" | "analytics" | "editor";

export interface RailProps {
  active: RailTarget;
  onNavigate: (target: RailTarget) => void;
  /**
   * S2 day-4 — `__all__` 三件套之三：rail 顶部 dim 一下当前域指示。
   * 当 active domain === "__all__" 时由父级传 true，或组件自己订阅
   * `$activeDomain`（默认走订阅，免得调用方忘记）。
   */
  readonly?: boolean;
}

interface RailItem {
  id: RailTarget;
  label: string;
  icon: "kanban" | "schedule" | "analytics" | "editor";
}

const ITEMS: ReadonlyArray<RailItem> = [
  {id: "kanban", label: "看板", icon: "kanban"},
  {id: "schedule", label: "排期", icon: "schedule"},
  {id: "analytics", label: "数据", icon: "analytics"},
  {id: "editor", label: "编辑", icon: "editor"}
];

const VALID_TARGETS: ReadonlySet<RailTarget> = new Set<RailTarget>([
  "kanban",
  "schedule",
  "analytics",
  "editor"
]);

const safeTarget = (v: RailTarget | undefined): RailTarget =>
  v && VALID_TARGETS.has(v) ? v : "kanban";

export class Rail extends Component<RailProps> {
  private unsubscribeDomain: (() => void) | null = null;

  render(): void {
    const active = safeTarget(this.props.active);
    // Resolve readonly state — explicit prop wins over store subscription,
    // so tests can drive the visual without faking the store.
    const readonly =
      this.props.readonly ?? $activeDomain.get() === "__all__";

    this.el.innerHTML = `<nav class="rail" aria-label="主导航" data-readonly="${
      readonly ? "true" : "false"
    }">
      <div class="rail__brand" aria-hidden="true">CS</div>
      <ul class="rail__list">
        ${ITEMS.map(
          (item) => `<li class="rail__item">
            <button type="button" class="rail__btn" data-rail="${escapeAttr(
              item.id
            )}" data-active="${item.id === active ? "true" : "false"}" aria-label="${escapeAttr(
              item.label
            )}" title="${escapeAttr(item.label)}" ${
              item.id === active ? 'aria-current="page"' : ""
            }>
              <span class="rail__icon" data-slot="icon-${escapeAttr(item.id)}"></span>
              <span class="rail__sr-label">${escapeHtml(item.label)}</span>
            </button>
          </li>`
        ).join("")}
      </ul>
    </nav>`;

    // Subscribe to $activeDomain so the rail flips its readonly chrome
    // when the user toggles `__all__` from the TopBar — without the
    // parent having to wire data flow manually. Idempotent: re-render
    // tears down the prior subscription before re-subscribing.
    this.unsubscribeDomain?.();
    this.unsubscribeDomain = $activeDomain.subscribe(() => {
      const explicit = this.props.readonly;
      if (explicit !== undefined) return;
      const nav = this.el.querySelector<HTMLElement>(".rail");
      if (!nav) return;
      nav.dataset.readonly = $activeDomain.get() === "__all__" ? "true" : "false";
    });

    // Mount one Icon per button. We use the unified Icon component so
    // the 4 nav glyphs share their lifecycle / sizing semantics with
    // the rest of the SPA's icons.
    for (const item of ITEMS) {
      const slot = this.el.querySelector<HTMLElement>(
        `[data-slot='icon-${item.id}']`
      );
      if (!slot) continue;
      new Icon(slot, {
        name: item.icon,
        size: 20,
        // The Chinese label is already on the parent button, so the
        // icon itself is decorative.
        ariaLabel: undefined
      });
    }

    // Click handler — single delegated listener on the nav. Saves us
    // 4 listener registrations per render.
    const nav = this.el.querySelector<HTMLElement>(".rail");
    if (nav) {
      this.addListener(nav, "click", (ev) => {
        const target = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>(
          "[data-rail]"
        );
        if (!target) return;
        const id = target.dataset.rail as RailTarget | undefined;
        if (!id) return;
        const safe = safeTarget(id);
        // No-op when re-clicking the active item to avoid useless
        // navigate() calls. Same UX as a real router.
        if (safe === safeTarget(this.props.active)) return;
        this.props.onNavigate(safe);
      });
    }
  }

  override destroy(): void {
    this.unsubscribeDomain?.();
    this.unsubscribeDomain = null;
    super.destroy();
  }
}

export const mountRail = (host: HTMLElement, props: RailProps): Rail =>
  new Rail(host, props);
