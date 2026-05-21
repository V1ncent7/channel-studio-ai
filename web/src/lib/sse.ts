/**
 * SseBus — single multiplexed `/api/events` consumer with rAF-batched
 * dispatch and exponential-backoff reconnect.
 *
 * Why rAF and not setTimeout (AMENDMENTS R6):
 *   Chrome ≥88 throttles `setTimeout` in background tabs to 1000ms
 *   resolution. A pipeline that emits 10 events/second would silently
 *   coalesce them into one 1-second-late flush, breaking the
 *   "<50ms DOM-visible latency" NFR-3 contract. `requestAnimationFrame`
 *   does NOT fire in background tabs at all — but it ALSO doesn't
 *   accumulate stale callbacks. The first frame after the user
 *   foregrounds the tab fires once, our batch flushes once, and the
 *   user sees the latest state. That matches the design principle
 *   "if the user can't see it, we don't update DOM for it".
 *
 * Why patch merging on flush (CR-M3 / R12):
 *   `job.update` is a partial-merge envelope. If the backend emits
 *   `{patch: {status: "running"}}` followed 5ms later by
 *   `{patch: {progress: 0.4}}`, naively applying them in order works
 *   only because we read `$jobs.get()[id]` between the two writes.
 *   But under the rAF batch, BOTH writes happen in the same flush. If
 *   we wrote them in order without merging, the second write would
 *   read a stale snapshot (the first hasn't flushed to the store
 *   yet — `setKey` writes synchronously, but the merge-into-existing
 *   step happens AFTER both reads). We collapse all `job.update`s for
 *   the same id into one merged patch BEFORE writing. Stale-patch
 *   risk eliminated.
 *
 * Why a class and not a module-level singleton:
 *   Tests want a fresh bus per case. A class lets the test file
 *   `new SseBus(testUrl)` and tear it down; a module singleton would
 *   leak state between cases. Production still gets one instance via
 *   the exported `sseBus`.
 *
 * Reconnect policy:
 *   `delay = min(30s, 1s * 2^attempt)` — 1s, 2s, 4s, 8s, 16s, 30s, 30s, ...
 *   `attempt` resets to 0 on a successful `open` event. The
 *   `$sseState` atom flips to `reconnecting` for the wait, then
 *   `connecting` for the new EventSource lifecycle, then `open` on
 *   success. Topbar reads `$sseState` and renders accordingly.
 */

import {$sseState} from "../store/sse";
import {$jobs, appendJobLog} from "../store/jobs";
import {$stats} from "../store/stats";
import type {ClientJob, SseEnvelope} from "../types/api";

/** Endpoint relative path. Constant so callers don't need to thread it
 *  through. Tests pass an override via the constructor. */
export const SSE_DEFAULT_URL = "/api/events";

/** Reconnect backoff cap. Matches the comment in ARCH §6. Exposed for
 *  tests so they don't have to wait 30s in real time. */
export const SSE_RECONNECT_MAX_MS = 30_000;
/** First retry delay. Each subsequent failure doubles it. */
export const SSE_RECONNECT_BASE_MS = 1_000;

/**
 * Minimal `EventSource` interface — we type the constructor and the
 * three methods we touch. Lets tests inject a fake without typing
 * gymnastics. The real `EventSource` global subtype-matches.
 */
type EventSourceCtor = new (url: string) => EventSource;

/**
 * The four SSE event names we care about, mapped to their handler
 * dispatch keys. Heartbeats are intentionally NOT in this list — they
 * exist only to keep the connection from idling to death; we
 * acknowledge them implicitly via the EventSource transport.
 */
const SSE_EVENT_NAMES = [
  "job.snapshot",
  "job.update",
  "job.stage",
  "job.log",
  "job.removed",
  "job.compliance",
  "stats"
] as const;

export class SseBus {
  private es: EventSource | null = null;
  private queue: SseEnvelope[] = [];
  private flushHandle: number | null = null;
  private reconnectAttempt = 0;
  private reconnectHandle: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;

  /**
   * @param url — the SSE endpoint. Default `/api/events`. Tests pass a
   *   mock URL to ensure no real network call.
   * @param eventSourceCtor — the EventSource ctor. Default uses the
   *   global `EventSource`. Tests inject a fake.
   * @param raf — the rAF impl. Default the global. Tests override.
   * @param caf — the `cancelAnimationFrame` impl.
   */
  constructor(
    private readonly url: string = SSE_DEFAULT_URL,
    private readonly eventSourceCtor: EventSourceCtor = (globalThis as {EventSource: EventSourceCtor}).EventSource,
    private readonly raf: (cb: FrameRequestCallback) => number = globalThis.requestAnimationFrame.bind(globalThis),
    private readonly caf: (handle: number) => void = globalThis.cancelAnimationFrame.bind(globalThis)
  ) {}

  /**
   * Open the SSE connection. Idempotent — calling twice while already
   * connected is a no-op. After `disconnect()`, `connect()` re-opens.
   *
   * Sets `$sseState` to `connecting` synchronously, then `open` once
   * the EventSource fires its `open` event.
   */
  connect(): void {
    if (this.destroyed) return;
    if (this.es) return;
    $sseState.set("connecting");
    const es = new this.eventSourceCtor(this.url);
    this.es = es;

    es.addEventListener("open", () => {
      this.reconnectAttempt = 0;
      $sseState.set("open");
    });

    // The browser fires `error` for both transient network blips and
    // for "server told us to stop". We can't distinguish — schedule a
    // reconnect either way.
    es.addEventListener("error", () => this.scheduleReconnect());

    for (const name of SSE_EVENT_NAMES) {
      es.addEventListener(name, (event) => this.enqueue(event as MessageEvent));
    }
  }

  /**
   * Close the SSE connection and abandon any pending reconnect.
   * Idempotent. Safe to call on a destroyed bus (no-op).
   */
  disconnect(): void {
    if (this.es) {
      try {
        this.es.close();
      } catch {
        // EventSource.close throws nothing in spec, but defensive.
      }
      this.es = null;
    }
    if (this.reconnectHandle !== null) {
      clearTimeout(this.reconnectHandle);
      this.reconnectHandle = null;
    }
    if (this.flushHandle !== null) {
      this.caf(this.flushHandle);
      this.flushHandle = null;
    }
    $sseState.set("closed");
  }

  /**
   * Permanent shutdown for tests / hot reload. After this, the
   * instance is dead — `connect()` won't re-open.
   */
  destroy(): void {
    this.destroyed = true;
    this.disconnect();
  }

  /**
   * Internal: parse the MessageEvent, push onto the batch queue, and
   * (if not already scheduled) request an rAF flush. The event TYPE
   * comes from the SSE event name (the `event:` line on the wire),
   * NOT from the JSON body — this lets the server emit a tighter
   * payload (no redundant `type` field) and the client trusts the
   * stream framing.
   */
  private enqueue(event: MessageEvent): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(event.data);
    } catch {
      // Malformed JSON on the wire — drop. Logging would spam the
      // console during a server hiccup; the failed connection itself
      // is the visible signal.
      return;
    }
    if (parsed === null || typeof parsed !== "object") return;
    const envelope = parsed as SseEnvelope;
    this.queue.push(envelope);

    if (this.flushHandle === null) {
      this.flushHandle = this.raf(() => this.flush());
    }
  }

  /**
   * Drain the queue into the stores. Called by rAF; never call
   * directly from production code (tests may invoke for determinism).
   *
   * R12 patch-merge step: walk the batch once to collapse multiple
   * `job.update`s for the same job id into a single merged patch,
   * THEN apply each envelope (snapshots, removed, etc.) in original
   * order. This avoids the stale-read race where two updates land in
   * the same batch and the second reads a pre-first-update snapshot.
   */
  private flush(): void {
    this.flushHandle = null;
    if (this.queue.length === 0) return;
    const batch = this.queue;
    this.queue = [];

    // Pre-collapse `job.update` patches by id.
    const mergedPatches = new Map<string, Partial<ClientJob>>();
    for (const ev of batch) {
      if (ev.type === "job.update") {
        const prev = mergedPatches.get(ev.jobId) ?? {};
        mergedPatches.set(ev.jobId, {...prev, ...ev.patch});
      }
    }
    const consumedUpdate = new Set<string>();

    for (const ev of batch) {
      if (ev.type === "job.update") {
        // Apply the COLLAPSED patch the first time we see this id;
        // skip subsequent occurrences in this batch.
        if (consumedUpdate.has(ev.jobId)) continue;
        consumedUpdate.add(ev.jobId);
        const merged = mergedPatches.get(ev.jobId) ?? ev.patch;
        applyJobUpdate(ev.jobId, merged);
        continue;
      }
      applySseToStore(ev);
    }
  }

  /**
   * Schedule a reconnect with exponential backoff. Closes the current
   * EventSource (if any), flips state to `reconnecting`, and sets a
   * timer to call `connect()` again. Concurrent error events while
   * waiting are ignored — `reconnectHandle !== null` guards.
   */
  private scheduleReconnect(): void {
    if (this.destroyed) return;
    if (this.reconnectHandle !== null) return;

    if (this.es) {
      try {
        this.es.close();
      } catch {
        // ignore
      }
      this.es = null;
    }

    $sseState.set("reconnecting");
    const delay = Math.min(
      SSE_RECONNECT_MAX_MS,
      SSE_RECONNECT_BASE_MS * 2 ** this.reconnectAttempt
    );
    this.reconnectAttempt += 1;

    this.reconnectHandle = setTimeout(() => {
      this.reconnectHandle = null;
      this.connect();
    }, delay);
  }

  // ── Test hooks ──────────────────────────────────────────
  // Expose a couple of read-only inspectors for unit tests so they
  // don't have to peek at private fields. We keep them prefixed with
  // `_test` to discourage production callers.

  /** @internal Test only — current queue length pre-flush. */
  get _testQueueSize(): number {
    return this.queue.length;
  }

  /** @internal Test only — current reconnect backoff attempt index. */
  get _testReconnectAttempt(): number {
    return this.reconnectAttempt;
  }

  /** @internal Test only — force a flush without waiting for rAF. */
  _testFlush(): void {
    if (this.flushHandle !== null) {
      this.caf(this.flushHandle);
      this.flushHandle = null;
    }
    this.flush();
  }
}

// ── Pure dispatchers — exported so tests can drive them directly ──

/**
 * Apply a single non-update SSE envelope to the stores. Pulled out of
 * the class so unit tests can call it without instantiating the bus.
 *
 * `job.update` is handled separately in `applyJobUpdate` — see
 * `SseBus.flush` for the patch-merge rationale.
 */
export const applySseToStore = (ev: SseEnvelope): void => {
  switch (ev.type) {
    case "job.snapshot":
      $jobs.setKey(ev.job.id, ev.job);
      break;
    case "job.update":
      // Most callers should NOT take this branch — flush() consumes
      // updates via applyJobUpdate after merging. Kept here for the
      // direct-dispatcher pathway used by tests asserting single-event
      // semantics.
      applyJobUpdate(ev.jobId, ev.patch);
      break;
    case "job.stage":
      // Stage transitions aren't a primary store today — KanCard reads
      // `job.snapshot.status`. We could mirror to `$jobs[id].snapshot.stage`
      // but that adds a second source of truth. Day-3 will revisit when
      // ProgressSkeleton needs sub-stage detail; until then, no-op.
      break;
    case "job.log":
      appendJobLog({
        jobId: ev.jobId,
        stage: ev.stage,
        at: ev.at,
        message: ev.message
      });
      break;
    case "job.removed":
      // setKey(id, undefined) removes the key in nanostores `map`.
      $jobs.setKey(ev.jobId, undefined as unknown as ClientJob);
      break;
    case "stats":
      $stats.set(ev.totals);
      break;
    case "job.compliance":
      // Compliance payload feeds the ComplianceTab (day-3). For day-1
      // we no-op so the wire-level event doesn't crash the bus.
      break;
    case "heartbeat":
      // Server keepalive — payload only carries a timestamp. The
      // EventSource transport already noted the line; nothing to do.
      break;
    default: {
      // Forward-compat: a future server might emit an envelope we
      // don't know yet. Don't throw — log shape would be
      // production-noisy, so silently ignore. The exhaustive check
      // below will fail TS if a known envelope is missed.
      const _exhaustive: never = ev;
      void _exhaustive;
    }
  }
};

/**
 * Merge a partial patch into the existing `$jobs[id]`. Pulled out so
 * `flush()` can call it after collapsing multiple updates per id.
 *
 * If the job isn't in the store yet (e.g. update arrived before the
 * initial snapshot), we still write the patch as the new value — it
 * will be overwritten when the snapshot lands. Worst case: one render
 * with a partial job; better than silently dropping the patch.
 */
export const applyJobUpdate = (jobId: string, patch: Partial<ClientJob>): void => {
  const existing = $jobs.get()[jobId];
  if (existing) {
    $jobs.setKey(jobId, {...existing, ...patch});
  } else {
    // Synthesise the minimum a renderer needs. The next snapshot will
    // overwrite. Fields the renderer is most likely to touch are
    // present; everything else stays partial.
    $jobs.setKey(jobId, {
      id: jobId,
      status: (patch.status as ClientJob["status"]) ?? "queued",
      createdAt: patch.createdAt ?? new Date(0).toISOString(),
      updatedAt: patch.updatedAt ?? new Date(0).toISOString(),
      request: patch.request ?? {},
      ...patch
    } as ClientJob);
  }
};

/**
 * Production singleton. Tests should construct their own SseBus with
 * mocked deps — DO NOT import `sseBus` in test files.
 */
export const sseBus = new SseBus();
