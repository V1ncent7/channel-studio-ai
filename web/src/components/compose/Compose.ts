/**
 * Compose — UIUX-SPEC §4.3 the sticky idea-input bar above the kanban.
 *
 * Three columns, left → right:
 *   1. DomainSelector (variant=inline, includeAll=false). Shows the
 *      active domain so the user can change creation context without
 *      leaving the form. We omit `__all__` from this selector — when
 *      the active domain IS `__all__`, the whole form is disabled and
 *      the topbar selector is the only path back to a real domain.
 *   2. The idea input — a single-line `<input>`. Day-3 supports plain
 *      Enter (browser default form submit). ⌘-Enter / Ctrl-Enter is
 *      stubbed for day-4.
 *   3. Buttons:
 *        - ⚙ advanced options (placeholder; day-4 wires the dropdown)
 *        - ✨ AI 建议 (gated on `capabilities.aiTopicSuggestion`)
 *        - "一键生成" primary submit
 *
 * `__all__` read-only triple (UIUX §4.7 + PRODUCT §8 痛点 #1):
 *   When `domain === "__all__"`:
 *     - Input is `disabled`, placeholder reads "全部垂类（只读监控）"
 *     - All buttons are `disabled`
 *     - The host `<form>` carries `aria-disabled="true"` so AT users
 *       hear the read-only state on focus.
 *   The matching顶贴条 banner lives in TopBar; the rail灰环 lives in
 *   Rail (S2 day-4 — out of scope today).
 *
 * AI button capability gate (UIUX §3 "Tier-2 disabled"):
 *   When the active domain's `capabilities.aiTopicSuggestion === false`,
 *   the ✨ button is `disabled` and its `title` reads "该域暂未开启 AI
 *   建议". The selector still works — switching to a Tier-1 domain (e.g.
 *   senior-life) re-enables the button on the next render.
 *
 * Submit lifecycle:
 *   1. User clicks 一键生成 (or presses Enter inside the input).
 *   2. We trim `idea`. Empty input → warn-toast, focus input, no API
 *      call.
 *   3. We mark the form as `data-submitting="true"` → primary button
 *      shows the spinner SVG and disables itself + input.
 *   4. Caller's `onSubmit(idea)` runs. Errors propagate to the caller —
 *      Compose just clears the submitting flag in `finally`.
 *   5. On success, the caller is responsible for the toast (it knows
 *      whether a domain mismatch happened or not). Compose only clears
 *      the input on resolved promise.
 *
 * Why we don't read `$activeDomain` directly:
 *   The kanban's `mountCompose` wrapper subscribes once and pushes
 *   `domain` + `catalog` in via `update()`. That keeps Compose stateless
 *   and gives tests a clean controlled-component story.
 *
 * Keyboard:
 *   - Tab cycles selector → input → ⚙ → ✨ → submit (natural DOM order).
 *   - Enter inside the input submits (browser-native form behaviour;
 *     we listen for the form's `submit` event).
 *   - Day-4 lands ⌘-Enter and ⌘K elsewhere.
 */

import {Component} from "../../lib/component";
import {escapeAttr, escapeHtml} from "../../lib/escape";
import type {ClientDomainInfo} from "../../types/api";
import type {DomainId} from "../../types/index";

import {DomainSelector} from "../domain-selector/DomainSelector";
import {Icon} from "../icon/Icon";

export interface ComposeProps {
  /** Current domain (controlled). */
  domain: DomainId;
  /** Domain catalog — used to look up `aiTopicSuggestion` + label. */
  catalog: ReadonlyArray<ClientDomainInfo>;
  /**
   * Submit callback. Resolves on success / rejects on failure. Compose
   * owns the submitting flag + input clearing; the caller owns the
   * toast surface.
   */
  onSubmit: (idea: string) => Promise<void>;
  /** AI ✨ click handler. Same shape as onSubmit — caller owns toasts. */
  onAiSuggest: () => Promise<void>;
  /** Domain change — bubbles up to main so it can persist + propagate. */
  onDomainChange: (next: DomainId) => void;
}

const PLACEHOLDER_NORMAL = "一句话描述视频主题，比如：扫码送鸡蛋的反诈套路";
const PLACEHOLDER_READONLY = "全部垂类（只读监控）— 切换到具体域以创作";

/**
 * Internal mutable state. Holds the input's current value and the
 * "currently submitting" flag. Like KanbanPage / List, lives off-class
 * via WeakMap to dodge the field-init ordering trap.
 */
interface ComposeState {
  idea: string;
  submitting: boolean;
  /** Captured ref to the input for focus + clear ops post-render. */
  inputEl: HTMLInputElement | null;
}

const composeState = new WeakMap<object, ComposeState>();

export class Compose extends Component<ComposeProps> {
  private state(): ComposeState {
    let s = composeState.get(this);
    if (!s) {
      s = {idea: "", submitting: false, inputEl: null};
      composeState.set(this, s);
    }
    return s;
  }

  render(): void {
    const s = this.state();
    const isReadonly = this.props.domain === "__all__";
    const placeholder = isReadonly ? PLACEHOLDER_READONLY : PLACEHOLDER_NORMAL;

    // Resolve AI capability for the active domain. `__all__` short-circuits
    // to false because it's not a registered domain.
    const activeInfo = this.props.catalog.find((c) => c.id === this.props.domain);
    const aiEnabled =
      !isReadonly && activeInfo?.capabilities.aiTopicSuggestion === true;
    const aiTitle = isReadonly
      ? "请先切换到具体垂类"
      : aiEnabled
        ? "AI 生成 5 个候选主题"
        : "该域暂未开启 AI 建议";

    const submitDisabled = isReadonly || s.submitting;
    const submitLabel = s.submitting ? "生成中…" : "一键生成";

    this.el.innerHTML = `<form class="compose" data-readonly="${isReadonly ? "true" : "false"}" data-submitting="${
      s.submitting ? "true" : "false"
    }" aria-disabled="${isReadonly ? "true" : "false"}">
      <div class="compose__selector" data-slot="selector"></div>
      <input class="compose__input" type="text" autocomplete="off" spellcheck="false" placeholder="${escapeAttr(
        placeholder
      )}" value="${escapeAttr(s.idea)}" ${isReadonly || s.submitting ? "disabled" : ""} aria-label="视频主题" />
      <div class="compose__actions">
        <button type="button" class="compose__btn compose__btn--ghost" data-action="advanced" ${
          isReadonly || s.submitting ? "disabled" : ""
        } aria-label="高级选项" title="高级选项（day-4）"><span data-slot="gear-icon"></span></button>
        <button type="button" class="compose__btn compose__btn--ghost" data-action="ai" ${
          aiEnabled ? "" : "disabled"
        } aria-label="AI 建议主题" title="${escapeAttr(aiTitle)}"><span data-slot="ai-icon"></span><span class="compose__btn-label">AI 建议</span></button>
        <button type="submit" class="compose__btn compose__btn--primary" data-action="submit" ${
          submitDisabled ? "disabled" : ""
        } aria-label="一键生成">${
          s.submitting
            ? '<span class="compose__spinner" aria-hidden="true"></span>'
            : ""
        }<span class="compose__btn-label">${escapeHtml(submitLabel)}</span></button>
      </div>
    </form>`;

    // Mount the selector in its slot.
    const selectorSlot = this.el.querySelector<HTMLElement>("[data-slot='selector']");
    if (selectorSlot) {
      new DomainSelector(selectorSlot, {
        value: this.props.domain,
        catalog: this.props.catalog,
        // Compose's selector intentionally hides __all__ — see module
        // docstring. The TopBar selector is the way back to __all__.
        includeAll: false,
        variant: "inline",
        onChange: (d) => this.props.onDomainChange(d)
      });
    }

    // Mount inline icons in their slots.
    const gearSlot = this.el.querySelector<HTMLElement>("[data-slot='gear-icon']");
    if (gearSlot) new Icon(gearSlot, {name: "gear", size: 14, ariaLabel: "高级选项"});
    const aiSlot = this.el.querySelector<HTMLElement>("[data-slot='ai-icon']");
    if (aiSlot) new Icon(aiSlot, {name: "sparkle", size: 14, ariaLabel: "AI 建议"});

    // Capture the input ref so submitHandler can clear / refocus it.
    const input = this.el.querySelector<HTMLInputElement>(".compose__input");
    s.inputEl = input;

    if (input) {
      this.addListener(input, "input", (ev) => {
        // Mirror the typed value into state, but DON'T re-render —
        // re-rendering on every keystroke would steal focus + caret
        // position. We only render on prop / submitting transitions.
        const cur = this.state();
        cur.idea = (ev.target as HTMLInputElement).value;
      });

      // S2 day-4 — UIUX-SPEC §6 Compose 键位:
      //   ⌘-Enter / Ctrl-Enter 强制提交（即使表单 default 是 Enter，
      //   ⌘-Enter 让操作者一定不被 IME 候选词框截走，是日常运营高频键）。
      //   注意 keydown 而非 keypress：keypress 已 deprecated 且不触发
      //   非打印键。`metaKey || ctrlKey` 跨平台。
      this.addListener(input, "keydown", (ev) => {
        const e = ev as KeyboardEvent;
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          void this.submit();
        }
      });
    }

    const form = this.el.querySelector<HTMLFormElement>(".compose");
    if (form) {
      this.addListener(form, "submit", (ev) => {
        ev.preventDefault();
        void this.submit();
      });
    }

    const aiBtn = this.el.querySelector<HTMLButtonElement>(
      "[data-action='ai']"
    );
    if (aiBtn) {
      this.addListener(aiBtn, "click", (ev) => {
        ev.preventDefault();
        if (aiBtn.disabled) return;
        void this.aiSuggest();
      });
    }
  }

  /**
   * Run the submit pipeline. Idempotent: a second click while submitting
   * is a no-op because we re-render `data-submitting="true"` and disable
   * the button. The pipeline itself is:
   *   1. Read idea from internal state. Trim. Reject empty.
   *   2. Reject when domain === "__all__" (defence in depth — render
   *      already disables, but the UI test harness can fire `submit`
   *      events directly on the form).
   *   3. Set submitting → re-render → call onSubmit.
   *   4. On success, clear input + state.idea.
   *   5. Always: clear submitting flag.
   *
   * Error propagation: we intentionally let onSubmit throw. The caller
   * is responsible for surfacing toasts (it has the API error code +
   * domain-mismatch metadata in scope).
   */
  private async submit(): Promise<void> {
    const s = this.state();
    if (s.submitting) return;
    if (this.props.domain === "__all__") return;

    const idea = s.idea.trim();
    if (idea.length === 0) {
      // Empty submit. We don't toast from inside Compose — main owns the
      // toast surface. Just refocus.
      s.inputEl?.focus();
      return;
    }

    s.submitting = true;
    this.update({});
    try {
      await this.props.onSubmit(idea);
      // Success → clear the input and re-render so the placeholder is
      // visible again.
      s.idea = "";
    } finally {
      s.submitting = false;
      this.update({});
      // After re-render the inputEl ref is fresh; focus it so the user
      // can type the next idea without re-clicking.
      this.state().inputEl?.focus();
    }
  }

  /**
   * Run the AI-suggest path. Same shape as submit but doesn't read the
   * idea input. We DO show the spinner on the AI button by re-rendering
   * with a transient `submitting` flag — re-using the same flag means
   * the user sees a coherent "busy" state on the whole form, not a
   * subtle button-only spinner that's easy to miss.
   */
  private async aiSuggest(): Promise<void> {
    const s = this.state();
    if (s.submitting) return;
    if (this.props.domain === "__all__") return;

    s.submitting = true;
    this.update({});
    try {
      await this.props.onAiSuggest();
    } finally {
      s.submitting = false;
      this.update({});
    }
  }
}

/**
 * Convenience entry — same shape as the rest of the SPA.
 */
export const mountCompose = (
  host: HTMLElement,
  props: ComposeProps
): Compose => new Compose(host, props);
