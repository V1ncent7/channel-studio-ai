/**
 * job-progress.ts — derive the 5-node skeleton state from a ClientJob.
 *
 * The progress skeleton displayed in KanCard (during generating) and in
 * the SplitDrawer header is a pure function of:
 *   - `job.status`               (drives terminal states)
 *   - `job.errorCode/errorHint`  (drives failed hint text)
 *   - the accumulated `$jobLogs[job.id]`  (drives mid-flight transitions)
 *
 * We keep the derivation OUTSIDE the React/DOM layer so:
 *   1. The same fn can be reused by the SplitDrawer header (full layout)
 *      AND the in-card skeleton (dot-only horizontal layout).
 *   2. Tests can drive transitions deterministically with hand-built logs.
 *   3. A future "replay this run" feature can call the fn on a persisted
 *      log buffer without instantiating a live SSE bus.
 *
 * Monotonic guard:
 *   activeIndex NEVER goes backwards. SSE events can arrive out of order
 *   (rAF batching collapses them but the server-side bus is best-effort).
 *   We treat "max index seen so far" as the floor — if a late "creative
 *   done" message arrives after "render started", we still keep
 *   activeIndex at render and silently mark earlier nodes done.
 *
 * Failure semantics:
 *   When `job.status === "failed"`, the currently-active node is flipped
 *   to `failed` and its `error` is populated from `job.errorHint` (the
 *   user-facing message produced by `ui-server/error-codes.ts`). All
 *   earlier nodes that already finished stay `done`. Later nodes stay
 *   `pending`.
 *
 *   When `job.status === "cancelled"`, the same behaviour as failed,
 *   except the hint defaults to "任务被用户取消" if `errorHint` absent.
 *
 *   When `job.status === "succeeded"`, all 5 nodes are forced to `done`
 *   regardless of what the log stream said.
 */

import type {ClientJob} from "../types/api";
import type {JobLogEntry} from "../store/jobs";
import {classifyLogMessage} from "./classify-log";
import {lookupEventTag} from "./known-event-tags";

/** The 5 skeleton nodes, in pipeline order. */
export type ProgressNodeId =
  | "creative"
  | "script"
  | "compliance"
  | "assets"
  | "render";

/** Per-node lifecycle state. */
export type ProgressNodeState = "pending" | "active" | "done" | "failed";

export interface JobProgressNode {
  id: ProgressNodeId;
  /** Chinese label rendered under/beside the dot. */
  label: string;
  state: ProgressNodeState;
  /** Most-recent SSE message text relevant to this node. */
  lastEventText?: string;
  /** Failure hint — populated only when state === "failed". */
  error?: string;
  /** Soft-warning flag (yellow tint) for warnings short of failure. */
  isWarning?: boolean;
}

export type OverallProgressStatus = "idle" | "running" | "succeeded" | "failed";

export interface JobProgressState {
  nodes: JobProgressNode[];
  /** -1 means idle / not started. 0..4 indexes into nodes. */
  activeIndex: number;
  overallStatus: OverallProgressStatus;
}

const NODE_ORDER: ReadonlyArray<ProgressNodeId> = [
  "creative",
  "script",
  "compliance",
  "assets",
  "render"
];

const NODE_LABELS: Readonly<Record<ProgressNodeId, string>> = {
  creative: "创意脑暴",
  script: "脚本生成",
  compliance: "合规闸门",
  assets: "素材生成",
  render: "渲染发布"
};

const indexOfNode = (id: ProgressNodeId): number => NODE_ORDER.indexOf(id);

/** Build an all-pending base array of 5 nodes. */
const baseNodes = (): JobProgressNode[] =>
  NODE_ORDER.map((id) => ({id, label: NODE_LABELS[id], state: "pending"}));

/** Type guard for the optional eventTag field on log entries. */
const readEventTag = (entry: JobLogEntry): string | undefined => {
  // `eventTag` is forward-compatible — the backend has NOT shipped it
  // yet (AMENDMENTS R8 followup). When it does, it will be a string on
  // the log payload. We read defensively without widening the public
  // JobLogEntry type to keep current call sites unchanged.
  const candidate = (entry as JobLogEntry & {eventTag?: unknown}).eventTag;
  return typeof candidate === "string" ? candidate : undefined;
};

/**
 * Width of the running window we look at. With JOB_LOG_CAP=500 and a
 * 30-event/min pipeline a 60-min run still fits comfortably; we walk
 * the whole buffer because classification is O(rules) per entry and
 * the rules list is tiny.
 */

/**
 * Derive the progress skeleton state from a `ClientJob` + its log
 * buffer. Pass `logs = []` if you don't have them yet — the function
 * will still return correct terminal states from `job.status`.
 *
 * Returns a deterministic, fully-populated 5-node state. Always
 * 5 nodes, always in canonical order.
 */
export const deriveProgressFromJob = (
  job: ClientJob | undefined,
  logs: ReadonlyArray<JobLogEntry> = []
): JobProgressState => {
  const nodes = baseNodes();

  if (!job) {
    return {nodes, activeIndex: -1, overallStatus: "idle"};
  }

  // Terminal: succeeded — force all 5 nodes to done.
  if (job.status === "succeeded") {
    return {
      nodes: nodes.map((n) => ({...n, state: "done"})),
      activeIndex: NODE_ORDER.length - 1,
      overallStatus: "succeeded"
    };
  }

  // Track max-seen index for monotonic guard.
  let activeIndex = -1;
  // Last-seen event text per node (used for `lastEventText`).
  const lastTexts: Record<ProgressNodeId, string | undefined> = {
    creative: undefined,
    script: undefined,
    compliance: undefined,
    assets: undefined,
    render: undefined
  };
  // Per-node warning flag (any matched isWarning event).
  const warnings: Record<ProgressNodeId, boolean> = {
    creative: false,
    script: false,
    compliance: false,
    assets: false,
    render: false
  };
  // Per-node "explicit done" marker — set when a tag/regex maps to
  // state==="done". Later nodes' arrival implicitly marks earlier ones
  // done too (monotonic advance), but explicit dones get priority.
  const explicitDone: Record<ProgressNodeId, boolean> = {
    creative: false,
    script: false,
    compliance: false,
    assets: false,
    render: false
  };

  // Walk the log buffer; the log array is append-only & oldest-first.
  for (const entry of logs) {
    if (entry.jobId !== job.id) continue;

    // 1. Tag-first lookup (R8 contract): if eventTag matches a known
    //    tag, use that triple.
    let classified =
      lookupEventTag(readEventTag(entry)) ?? null;

    // 2. Regex fallback: classify the prose message.
    const fallback = classified
      ? null
      : classifyLogMessage(entry.stage, entry.message);

    if (!classified && fallback) {
      classified = {
        node: fallback.node,
        state: fallback.state,
        labelHint: fallback.hint
      };
      if (fallback.isWarning) {
        warnings[fallback.node] = true;
      }
    }

    if (!classified) continue;

    const idx = indexOfNode(classified.node);
    if (idx < 0) continue;

    // Monotonic guard: advance activeIndex but never retreat.
    if (idx > activeIndex) {
      activeIndex = idx;
    }

    // Update last text for the matched node. Prefer the labelHint when
    // present (already shortened); else use the raw message verbatim.
    lastTexts[classified.node] = classified.labelHint ?? entry.message;

    if (classified.state === "done") {
      explicitDone[classified.node] = true;
    } else if (classified.state === "failed") {
      // An explicit failed tag (e.g. compliance.blocked) marks the node
      // failed; we leave activeIndex pointing at it so the UI surfaces
      // the failure where it happened. The terminal job.status === failed
      // branch below will normalise the rest.
      warnings[classified.node] = true;
      // Stash a synthetic error string so the node renders red even if
      // job.status is still "running".
      nodes[idx] = {
        ...nodes[idx],
        state: "failed",
        error: classified.labelHint ?? entry.message
      };
    }
  }

  // ── Assemble per-node states from accumulated signals ───────
  if (activeIndex < 0) {
    // No classified events yet. If the job is running, we conservatively
    // mark the creative node active so the user sees motion immediately;
    // otherwise stay idle.
    const isRunning = job.status === "queued" || job.status === "running";
    if (isRunning) {
      activeIndex = 0;
      nodes[0] = {...nodes[0], state: "active"};
    }
  } else {
    // Earlier nodes than activeIndex are implicitly done — except when
    // we already flipped one to failed above (in which case we keep it).
    for (let i = 0; i < NODE_ORDER.length; i += 1) {
      const id = NODE_ORDER[i];
      const wasFailed = nodes[i].state === "failed";
      if (wasFailed) continue;
      if (i < activeIndex || explicitDone[id]) {
        nodes[i] = {
          ...nodes[i],
          state: "done",
          lastEventText: lastTexts[id],
          isWarning: warnings[id] || undefined
        };
      } else if (i === activeIndex) {
        nodes[i] = {
          ...nodes[i],
          state: "active",
          lastEventText: lastTexts[id],
          isWarning: warnings[id] || undefined
        };
      } else {
        nodes[i] = {
          ...nodes[i],
          state: "pending",
          lastEventText: lastTexts[id],
          isWarning: warnings[id] || undefined
        };
      }
    }
  }

  // Terminal: failed / cancelled — flip the current active node to
  // failed, populate `error` from job.errorHint or canonical fallback.
  if (job.status === "failed" || job.status === "cancelled") {
    const failIdx = activeIndex >= 0 ? activeIndex : 0;
    const hint = readErrorHint(job) ?? (job.status === "cancelled" ? "任务被用户取消" : "任务失败");
    nodes[failIdx] = {
      ...nodes[failIdx],
      state: "failed",
      error: hint
    };
    return {
      nodes,
      activeIndex: failIdx,
      overallStatus: "failed"
    };
  }

  return {
    nodes,
    activeIndex,
    overallStatus: "running"
  };
};

/**
 * Read the optional `errorHint` field from a ClientJob. The ui-server
 * tier serialises this field via `toClientJob` but the typed wire
 * `ClientJob` interface doesn't yet declare it (added later). Defensive
 * read keeps callers honest until the type is widened.
 */
const readErrorHint = (job: ClientJob): string | undefined => {
  const candidate = (job as ClientJob & {errorHint?: unknown}).errorHint;
  return typeof candidate === "string" && candidate.length > 0
    ? candidate
    : undefined;
};

/**
 * Canonical node order — exposed for tests and the renderer so neither
 * has to hardcode the 5 strings.
 */
export const PROGRESS_NODE_ORDER: ReadonlyArray<ProgressNodeId> = NODE_ORDER;

/** Public label lookup. */
export const labelForNode = (id: ProgressNodeId): string => NODE_LABELS[id];
