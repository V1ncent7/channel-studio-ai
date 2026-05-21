/**
 * BatchActionBar — floating bottom-center bar that surfaces batch actions
 * for the currently-selected KanCards.
 *
 * Lives at the body level (like the drawer / command-menu) so it overlays
 * the kanban grid without re-flowing it. Mounts when `selection.size > 0`
 * and unmounts when the set is empty — KanbanPage owns the lifecycle.
 *
 * Action vocabulary depends on the selection's homogeneous state:
 *   - state="ready"  → 通过 (approve) / 驳回 (reject)
 *   - state="failed" → 复活 (revive) / 永久放弃 (abandon, destructive — confirm)
 *
 * The bar enforces homogeneity at the API level: the kanban page is
 * responsible for never feeding it a mixed selection (when a user clicks
 * a card whose state doesn't match, the page replaces selection instead
 * of appending).
 *
 * Events:
 *   `action` — CustomEvent<BatchActionDetail>. Fired when an action button
 *   is clicked. The page is responsible for the actual API calls + clearing
 *   the selection on success.
 *   `clear` — CustomEvent<{}>. Fired on close button / Esc; page should
 *   empty its selection set.
 */

import {Component} from "../../lib/component";
import {escapeHtml} from "../../lib/escape";
import type {StateId} from "../../types/index";

export type BatchAction = "approve" | "reject" | "revive" | "abandon";

export interface BatchActionDetail {
  action: BatchAction;
  ids: ReadonlyArray<string>;
  state: StateId;
}

export interface BatchActionBarProps {
  /** Set of selected entry ids. Order is insertion order. */
  ids: ReadonlyArray<string>;
  /**
   * The common state across the selection. The bar trusts this — the
   * kanban page must keep selection homogeneous, otherwise the displayed
   * actions will not match what the API can do for some ids.
   */
  state: StateId;
}

interface ActionDef {
  key: BatchAction;
  label: string;
  variant: "primary" | "ghost" | "danger";
  /** Confirmation prompt; null skips the confirm. */
  confirm?: string;
}

const ACTIONS_BY_STATE: Partial<Record<StateId, ReadonlyArray<ActionDef>>> = {
  ready: [
    {key: "approve", label: "通过", variant: "primary"},
    {key: "reject", label: "驳回", variant: "ghost"}
  ],
  failed: [
    {key: "revive", label: "复活", variant: "primary"},
    {
      key: "abandon",
      label: "永久放弃",
      variant: "danger",
      confirm: "永久放弃这 N 条？失败记录会保留但不再自动重试。"
    }
  ]
};

export class BatchActionBar extends Component<BatchActionBarProps> {
  render(): void {
    const count = this.props.ids.length;
    const actions = ACTIONS_BY_STATE[this.props.state] ?? [];

    if (count === 0 || actions.length === 0) {
      this.el.innerHTML = "";
      return;
    }

    const actionHtml = actions
      .map(
        (a) => `
        <button type="button"
                class="batch-action-bar__btn"
                data-variant="${a.variant}"
                data-action="${a.key}">
          ${escapeHtml(a.label)}
        </button>`
      )
      .join("");

    this.el.innerHTML = `
      <div class="batch-action-bar" role="region" aria-label="批量操作">
        <span class="batch-action-bar__count mono">已选 ${escapeHtml(String(count))} 条</span>
        <span class="batch-action-bar__state">${escapeHtml(this.stateLabel())}</span>
        <span class="batch-action-bar__sep" aria-hidden="true"></span>
        <div class="batch-action-bar__actions">${actionHtml}</div>
        <button type="button"
                class="batch-action-bar__close"
                data-action="clear"
                title="清空选择 (Esc)"
                aria-label="清空选择">×</button>
      </div>`;

    const actionsEls = this.el.querySelectorAll<HTMLButtonElement>(
      "[data-action]"
    );
    actionsEls.forEach((btn) => {
      this.addListener(btn, "click", () => this.onActionClick(btn, actions));
    });
  }

  private stateLabel(): string {
    switch (this.props.state) {
      case "ready":
        return "待审核";
      case "failed":
        return "异常";
      default:
        return this.props.state;
    }
  }

  private onActionClick(
    btn: HTMLButtonElement,
    actions: ReadonlyArray<ActionDef>
  ): void {
    const key = btn.dataset.action;
    if (key === "clear") {
      this.emit("clear", {});
      return;
    }
    const def = actions.find((a) => a.key === key);
    if (!def) return;

    if (def.confirm) {
      const message = def.confirm.replace("N", String(this.props.ids.length));
      if (!window.confirm(message)) return;
    }

    this.emit<BatchActionDetail>("action", {
      action: def.key,
      ids: this.props.ids.slice(),
      state: this.props.state
    });
  }
}

/**
 * Convenience helper for tests + page wiring. Returns the instance so
 * callers can `.update({ids, state})` as selection changes.
 */
export const mountBatchActionBar = (
  host: HTMLElement,
  props: BatchActionBarProps
): BatchActionBar => new BatchActionBar(host, props);
