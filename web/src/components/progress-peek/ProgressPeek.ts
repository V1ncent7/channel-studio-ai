/**
 * ProgressPeek — hover-triggered popover that surfaces the latest log
 * lines for a generating job WITHOUT opening the SplitDrawer.
 *
 * Why this exists (audit BP improvement — "what's stuck"):
 *   ProgressSkeleton already shows the 5-dot pipeline but only a single
 *   label per stage. When a job sits on "running" for a long time, the
 *   user has no clue *which* prompt / asset / render is the slow one
 *   without opening the drawer's trace tab. The peek brings the last
 *   ~5 log lines to the hover surface, so 80% of the "is it making
 *   progress?" question gets answered without a click.
 *
 * Anchoring:
 *   The peek mounts at body level (fixed position) so its z-index can
 *   overlay adjacent KanCards without re-flowing the kanban grid. We
 *   compute the position relative to the anchor element on mount and
 *   re-position on `scroll` + `resize` (passive listeners). When the
 *   anchor goes out-of-DOM (the card disappears from $columns), the
 *   parent ProgressSkeleton destroys us via lifecycle.
 *
 * Non-interactive:
 *   The peek deliberately holds NO buttons or links — clicks would
 *   compete with the underlying KanCard click. mouseleave on the anchor
 *   destroys the peek immediately; we never need the peek to be
 *   hover-survivable.
 *
 * Live updates:
 *   Subscribes to `$jobs` + `$jobLogs` for the runId so the popover
 *   refreshes in-place when SSE delivers new log lines while the user
 *   is reading it. Same pattern as ProgressSkeleton uses.
 */

import {Component} from "../../lib/component";
import {escapeHtml} from "../../lib/escape";
import {$jobs, $jobLogs} from "../../store/jobs";
import type {JobLogEntry} from "../../store/jobs";
import {deriveProgressFromJob, labelForNode} from "../../lib/job-progress";
import type {JobProgressState} from "../../lib/job-progress";

export interface ProgressPeekProps {
  /** Job id to mirror. */
  runId: string;
  /**
   * Anchor element — the popover positions itself just below this one,
   * with a viewport-overflow fallback that flips above when below would
   * push the peek off-screen.
   */
  anchor: HTMLElement;
}

/** Max log lines surfaced in the peek. Older lines stay in the trace tab. */
const PEEK_LOG_LINES = 6;

/** Pixel gap between anchor and peek (matches drawer header spacing). */
const ANCHOR_GAP = 6;

interface PeekState {
  storeUnsubs: Array<() => void>;
  scrollHandler: (() => void) | null;
  resizeHandler: (() => void) | null;
}

const peekState = new WeakMap<object, PeekState>();

export class ProgressPeek extends Component<ProgressPeekProps> {
  private state(): PeekState {
    let s = peekState.get(this);
    if (!s) {
      s = {storeUnsubs: [], scrollHandler: null, resizeHandler: null};
      peekState.set(this, s);
    }
    return s;
  }

  render(): void {
    this.drainStoreUnsubs();
    this.paint();
    this.reposition();

    const s = this.state();
    const jobsUnsub = $jobs.listen(() => this.paint());
    const logsUnsub = $jobLogs.listen(() => this.paint());
    s.storeUnsubs.push(jobsUnsub, logsUnsub);

    // Reposition on scroll/resize so the peek tracks the anchor while
    // the kanban virtualizer slides cards around. `passive: true` keeps
    // the scroll-thread cheap.
    const onScroll = () => this.reposition();
    const onResize = () => this.reposition();
    s.scrollHandler = onScroll;
    s.resizeHandler = onResize;
    window.addEventListener("scroll", onScroll, {passive: true, capture: true});
    window.addEventListener("resize", onResize, {passive: true});
  }

  private paint(): void {
    if (this.destroyed) return;

    const job = $jobs.get()[this.props.runId];
    const logs = $jobLogs.get()[this.props.runId] ?? [];
    const state = deriveProgressFromJob(job, logs);

    this.el.innerHTML = this.buildHtml(state, logs);
  }

  private buildHtml(state: JobProgressState, logs: ReadonlyArray<JobLogEntry>): string {
    const active = state.activeIndex >= 0 ? state.nodes[state.activeIndex] : null;
    const headLabel = active
      ? `当前 · ${labelForNode(active.id)}`
      : state.overallStatus === "succeeded"
        ? "已完成"
        : "等待中";
    const headState = active ? active.state : state.overallStatus;
    const subline =
      active?.error ?? active?.lastEventText ?? this.summaryLine(state);

    // Newest-first log lines. We slice the tail because the buffer is
    // oldest-first, then reverse for display.
    const recent = logs.slice(-PEEK_LOG_LINES).reverse();
    const logsHtml = recent.length
      ? recent
          .map((entry) => {
            const time = this.formatTime(entry.at);
            return `<li class="progress-peek__log" data-stage="${escapeHtml(
              entry.stage
            )}">
              <span class="progress-peek__log-time mono">${escapeHtml(time)}</span>
              <span class="progress-peek__log-stage">${escapeHtml(entry.stage)}</span>
              <span class="progress-peek__log-msg">${escapeHtml(entry.message)}</span>
            </li>`;
          })
          .join("")
      : `<li class="progress-peek__empty">暂无日志（刚开始或事件未上报）</li>`;

    return `
      <div class="progress-peek" data-state="${escapeHtml(String(headState))}" role="status" aria-live="polite">
        <header class="progress-peek__head">
          <span class="progress-peek__head-label">${escapeHtml(headLabel)}</span>
          ${subline ? `<span class="progress-peek__head-sub">${escapeHtml(subline)}</span>` : ""}
        </header>
        <ul class="progress-peek__logs">${logsHtml}</ul>
      </div>`;
  }

  /** Build a one-line summary when the active node has no event text yet. */
  private summaryLine(state: JobProgressState): string {
    const done = state.nodes.filter((n) => n.state === "done").length;
    const total = state.nodes.length;
    return `进度 ${done}/${total}`;
  }

  /** Format an ISO instant into HH:MM:SS for log rows. */
  private formatTime(iso: string): string {
    const t = new Date(iso);
    if (Number.isNaN(t.getTime())) return "--:--:--";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`;
  }

  /**
   * Position the peek relative to its anchor element. Default below;
   * flip above when below would clip the bottom of the viewport.
   * Always horizontally clamps to [8, viewportWidth - peekWidth - 8].
   */
  private reposition(): void {
    if (this.destroyed) return;
    const anchor = this.props.anchor;
    if (!anchor.isConnected) {
      // Anchor was removed from DOM — self-destruct rather than dangle.
      this.destroy();
      return;
    }
    const peekEl = this.el.querySelector<HTMLElement>(".progress-peek");
    if (!peekEl) return;

    const ar = anchor.getBoundingClientRect();
    const pw = peekEl.offsetWidth;
    const ph = peekEl.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Decide vertical side.
    const wantBelow = ar.bottom + ANCHOR_GAP + ph <= vh;
    const top = wantBelow ? ar.bottom + ANCHOR_GAP : Math.max(8, ar.top - ANCHOR_GAP - ph);

    // Horizontal: align peek's left edge to anchor's left, clamped.
    let left = ar.left;
    if (left + pw > vw - 8) left = vw - pw - 8;
    if (left < 8) left = 8;

    // Apply on the host element (this.el), which is body-mounted.
    Object.assign(this.el.style, {
      position: "fixed",
      top: `${top}px`,
      left: `${left}px`,
      zIndex: "25"
    });
  }

  private drainStoreUnsubs(): void {
    const s = this.state();
    for (const u of s.storeUnsubs) {
      try {
        u();
      } catch {
        // nanostores listeners never throw — defensive
      }
    }
    s.storeUnsubs = [];
  }

  override destroy(): void {
    const s = this.state();
    this.drainStoreUnsubs();
    if (s.scrollHandler) {
      window.removeEventListener("scroll", s.scrollHandler, {capture: true});
      s.scrollHandler = null;
    }
    if (s.resizeHandler) {
      window.removeEventListener("resize", s.resizeHandler);
      s.resizeHandler = null;
    }
    super.destroy();
  }
}

/**
 * Convenience: mount a ProgressPeek directly into `document.body`,
 * returning the instance. Caller is responsible for destroying it
 * when the anchor is dismissed.
 */
export const showProgressPeek = (
  runId: string,
  anchor: HTMLElement
): ProgressPeek => {
  const host = document.createElement("div");
  host.className = "progress-peek-host";
  document.body.appendChild(host);
  const peek = new ProgressPeek(host, {runId, anchor});
  return peek;
};

/** Remove a peek's host element from the body and destroy the instance. */
export const dismissProgressPeek = (peek: ProgressPeek): void => {
  const host = peek["el"] as HTMLElement;
  peek.destroy();
  if (host && host.parentElement) host.remove();
};
