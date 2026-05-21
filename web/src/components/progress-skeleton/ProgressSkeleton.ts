/**
 * ProgressSkeleton — render the 5-node pipeline progress visualisation.
 *
 * UIUX-SPEC §5 mandates this component to give the user a continuous
 * "what's happening" signal while an AI generation job runs. Without it
 * the kanban card just sits on "生成中" with no further feedback for the
 * full ~60 second pipeline.
 *
 * Subscribes to `$jobs` (keyed by runId) and `$jobLogs` (keyed by runId)
 * via store callbacks. Both subscribers route through `this.addListener`
 * indirectly: nanostores' subscribe returns an unsubscribe fn that we
 * defer-call in `destroy()` via a registered listener on a synthetic
 * EventTarget so the base-class lifecycle covers cleanup too.
 *
 * NB on store subscription:
 *   We can't pass nanostores `.subscribe(cb)` directly through
 *   `addListener` (it doesn't match EventTarget shape). Instead we
 *   capture the unsubscribe fn and bind a custom `_progress-cleanup`
 *   event on `this` that the Component base will fire via destroy(),
 *   which we then short-circuit by overriding destroy to call the
 *   accumulated unsubscribes BEFORE delegating to super.
 *
 * Rendering strategy:
 *   render() reads the current `$jobs[runId]` + `$jobLogs[runId]`,
 *   derives the JobProgressState, then writes a single innerHTML
 *   block. No child components — the dot is a CSS-coloured span,
 *   simpler than recomposing StatusDot for this constrained shape.
 *
 * Props are immutable; to update the runId, parent should construct a
 * fresh ProgressSkeleton (or call `update({runId: newId})`).
 */

import {Component} from "../../lib/component";
import {escapeAttr, escapeHtml} from "../../lib/escape";
import {$jobs, $jobLogs} from "../../store/jobs";
import {
  deriveProgressFromJob,
  PROGRESS_NODE_ORDER
} from "../../lib/job-progress";
import type {JobProgressState} from "../../lib/job-progress";
import {
  showProgressPeek,
  dismissProgressPeek
} from "../progress-peek/ProgressPeek";
import type {ProgressPeek} from "../progress-peek/ProgressPeek";

export type ProgressSkeletonLayout = "horizontal" | "vertical";

export interface ProgressSkeletonProps {
  /** Job id whose state we mirror. */
  runId: string;
  /** Default "horizontal". */
  layout?: ProgressSkeletonLayout;
  /** Default true — disable for dense KanCard inline use. */
  showLabels?: boolean;
}

export class ProgressSkeleton extends Component<ProgressSkeletonProps> {
  /**
   * Accumulated unsubscribe fns from nanostores. Drained in destroy().
   *
   * IMPORTANT: this field is NOT initialised with `= []` because the
   * Component base constructor calls `render()` BEFORE the subclass
   * field initializers run (TC39 field-init order). Initialising in
   * the field would clobber any unsubs registered during that first
   * render. We treat undefined as "no unsubs yet" inside helpers.
   */
  private _storeUnsubs: Array<() => void> | undefined;
  /**
   * Currently-mounted progress peek popover, or null. We hold this
   * outside the WeakMap state pattern because the lifecycle is simple
   * (single instance, owned by this skeleton).
   */
  private _peek: ProgressPeek | null = null;

  render(): void {
    // Tear down any prior store subscriptions before re-subscribing.
    // (Component.update calls clearListeners() but the unsubs live in
    // our own array — re-render must drop them explicitly.)
    this.drainStoreUnsubs();
    // Drop any peek that was open while we re-render (innerHTML below
    // would invalidate its anchor).
    this.dismissPeek();

    const layout = this.props.layout ?? "horizontal";
    const showLabels = this.props.showLabels !== false;

    this.paint(layout, showLabels);

    // Subscribe AFTER initial paint so the first paint doesn't bounce
    // through an extra render. nanostores' `subscribe` invokes the
    // callback once synchronously with the current value — we want
    // subsequent updates to drive repaints, so wrap in `listen`.
    const jobsUnsub = $jobs.listen(() => this.paint(layout, showLabels));
    const logsUnsub = $jobLogs.listen(() => this.paint(layout, showLabels));
    if (!this._storeUnsubs) this._storeUnsubs = [];
    this._storeUnsubs.push(jobsUnsub, logsUnsub);

    this.wireHoverPeek();
  }

  /**
   * Bind mouseenter / mouseleave on the inline skeleton root so hovering
   * brings up a `ProgressPeek` popover with the latest log lines. Only
   * activates for inline (showLabels=false) skeletons — full layout
   * already shows the same data inline.
   *
   * Why we don't try to make the peek hover-survivable:
   *   The peek has zero interactive content (no buttons / links). The
   *   user just reads it. So a plain mouseleave dismiss is enough — no
   *   need for a coordinated cross-element timeout.
   */
  private wireHoverPeek(): void {
    if ((this.props.showLabels ?? true) === true) return; // inline mode only
    const root = this.el.querySelector<HTMLElement>(".progress-skeleton");
    if (!root) return;
    this.addListener(root, "mouseenter", () => this.openPeek(root));
    this.addListener(root, "mouseleave", () => this.dismissPeek());
    this.addListener(root, "focusin", () => this.openPeek(root));
    this.addListener(root, "focusout", () => this.dismissPeek());
  }

  private openPeek(anchor: HTMLElement): void {
    if (this._peek) return;
    if (this.destroyed) return;
    this._peek = showProgressPeek(this.props.runId, anchor);
  }

  private dismissPeek(): void {
    if (!this._peek) return;
    dismissProgressPeek(this._peek);
    this._peek = null;
  }

  /**
   * Repaint the skeleton from current store state. Pulled out of
   * render() so store listeners can trigger an in-place redraw without
   * re-running the listener-attach path.
   */
  private paint(layout: ProgressSkeletonLayout, showLabels: boolean): void {
    if (this.destroyed) return;

    const job = $jobs.get()[this.props.runId];
    const logs = $jobLogs.get()[this.props.runId] ?? [];
    const state = deriveProgressFromJob(job, logs);

    this.el.innerHTML = this.buildHtml(state, layout, showLabels);
  }

  /** Build the full innerHTML string for the current derived state. */
  private buildHtml(
    state: JobProgressState,
    layout: ProgressSkeletonLayout,
    showLabels: boolean
  ): string {
    const layoutAttr = escapeAttr(layout);
    const labelsAttr = showLabels ? "true" : "false";
    const overall = escapeAttr(state.overallStatus);

    const nodeParts: string[] = [];
    for (let i = 0; i < state.nodes.length; i += 1) {
      const node = state.nodes[i];
      const stateAttr = escapeAttr(node.state);
      const warningAttr = node.isWarning ? "true" : "false";
      const ariaLabel = escapeAttr(`${node.label} — ${node.state}`);
      const eventText = node.lastEventText
        ? `<span class="progress-skeleton__event-text">${escapeHtml(node.lastEventText)}</span>`
        : "";
      const errorText = node.error
        ? `<span class="progress-skeleton__error" role="alert">${escapeHtml(node.error)}</span>`
        : "";
      const label = `<span class="progress-skeleton__label">${escapeHtml(node.label)}</span>`;

      nodeParts.push(
        `<div class="progress-skeleton__node" data-node="${escapeAttr(node.id)}" data-state="${stateAttr}" data-warning="${warningAttr}" aria-label="${ariaLabel}">` +
          `<span class="progress-skeleton__dot" aria-hidden="true"></span>` +
          label +
          eventText +
          errorText +
          `</div>`
      );

      // Connector line between nodes (not after the last node, and
      // only for horizontal layouts — vertical layouts use the grid).
      if (i < state.nodes.length - 1 && layout === "horizontal") {
        nodeParts.push(`<span class="progress-skeleton__connector" aria-hidden="true"></span>`);
      }
    }

    return (
      `<div class="progress-skeleton" data-layout="${layoutAttr}" data-show-labels="${labelsAttr}" data-overall="${overall}" data-active-index="${state.activeIndex}" role="group" aria-label="生成进度">` +
        `<div class="progress-skeleton__track">${nodeParts.join("")}</div>` +
      `</div>`
    );
  }

  /** Drain the nanostore unsubscribe list. */
  private drainStoreUnsubs(): void {
    if (!this._storeUnsubs) return;
    for (const unsub of this._storeUnsubs) {
      try {
        unsub();
      } catch {
        // nanostores .listen never throws in practice; defensive
      }
    }
    this._storeUnsubs = [];
  }

  override destroy(): void {
    this.drainStoreUnsubs();
    this.dismissPeek();
    super.destroy();
  }
}

/** Re-export node order so callers can build mirror UI without dupe arrays. */
export {PROGRESS_NODE_ORDER};
