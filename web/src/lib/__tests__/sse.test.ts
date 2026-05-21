/**
 * @vitest-environment happy-dom
 *
 * SseBus tests.
 *
 * R6 contract under test: rAF batching, NOT setTimeout. We mock the
 * EventSource class + rAF so the bus runs entirely in fake time and
 * the test can assert exact dispatch ordering.
 *
 * R12 contract under test: when multiple `job.update`s for the same
 * id land in one batch, they collapse into one merged patch BEFORE
 * the store write. We assert this by checking the underlying job
 * value reads the LATEST patch, not a stale partial.
 *
 * Test isolation: each `it` constructs a fresh SseBus + clears the
 * stores. We never touch the production singleton.
 */

import {beforeEach, describe, expect, it, vi} from "vitest";

import {$jobs, $stats} from "../../store";
import {SseBus, applyJobUpdate, applySseToStore} from "../sse";
import type {ClientJob, SseEnvelope} from "../../types/api";

// ── Fake EventSource ──────────────────────────────────────

interface FakeListenerMap {
  [name: string]: Array<(ev: MessageEvent) => void>;
}

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  public closed = false;
  public listeners: FakeListenerMap = {};

  constructor(public url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(name: string, fn: (ev: MessageEvent) => void): void {
    (this.listeners[name] ??= []).push(fn);
  }

  close(): void {
    this.closed = true;
  }

  /** Test helper — synthesise a `MessageEvent` for the given name. */
  emit(name: string, data: unknown): void {
    const event = {data: typeof data === "string" ? data : JSON.stringify(data)} as MessageEvent;
    for (const fn of this.listeners[name] ?? []) fn(event);
  }
}

// ── Fake rAF ──────────────────────────────────────────────

interface FakeRaf {
  raf: (cb: FrameRequestCallback) => number;
  caf: (handle: number) => void;
  /** Drain pending callbacks — emulates one frame tick. */
  tick: () => void;
  /** How many callbacks are still queued. */
  pending: () => number;
}

const makeFakeRaf = (): FakeRaf => {
  const queue: Array<{handle: number; cb: FrameRequestCallback}> = [];
  let next = 1;
  return {
    raf: (cb) => {
      const handle = next++;
      queue.push({handle, cb});
      return handle;
    },
    caf: (handle) => {
      const i = queue.findIndex((q) => q.handle === handle);
      if (i !== -1) queue.splice(i, 1);
    },
    tick: () => {
      const drained = queue.splice(0, queue.length);
      for (const {cb} of drained) cb(performance.now());
    },
    pending: () => queue.length
  };
};

// ── Helpers ───────────────────────────────────────────────

const makeJob = (id: string, status: ClientJob["status"]): ClientJob => ({
  id,
  status,
  createdAt: "2026-04-25T00:00:00.000Z",
  updatedAt: "2026-04-25T00:00:00.000Z",
  request: {topic: "test", domainId: "senior-life"}
});

beforeEach(() => {
  $jobs.set({});
  $stats.set({pool: 0, generating: 0, review: 0, queue: 0, failed: 0});
  FakeEventSource.instances.length = 0;
  vi.useRealTimers();
});

// ── Cases ─────────────────────────────────────────────────

describe("SseBus", () => {
  it("rAF batching: multiple events in one queue tick flush together", () => {
    const fakeRaf = makeFakeRaf();
    const bus = new SseBus("/api/events", FakeEventSource as unknown as typeof EventSource, fakeRaf.raf, fakeRaf.caf);
    bus.connect();
    const es = FakeEventSource.instances[0];

    // 5 envelopes arrive before any rAF fires.
    es.emit("job.snapshot", {type: "job.snapshot", job: makeJob("a", "queued")});
    es.emit("job.snapshot", {type: "job.snapshot", job: makeJob("b", "queued")});
    es.emit("job.snapshot", {type: "job.snapshot", job: makeJob("c", "queued")});
    es.emit("stats", {type: "stats", totals: {pool: 1, generating: 2, review: 0, queue: 0, failed: 0}});
    es.emit("job.snapshot", {type: "job.snapshot", job: makeJob("d", "running")});

    // Pre-flush: queue should be sized 5; stores untouched (still empty).
    expect(bus._testQueueSize).toBe(5);
    expect(Object.keys($jobs.get())).toHaveLength(0);

    fakeRaf.tick();

    expect(bus._testQueueSize).toBe(0);
    expect(Object.keys($jobs.get()).sort()).toEqual(["a", "b", "c", "d"]);
    expect($stats.get().generating).toBe(2);

    bus.destroy();
  });

  it("R12: collapses multiple job.update patches for same id before store write", () => {
    const fakeRaf = makeFakeRaf();
    $jobs.set({foo: makeJob("foo", "queued")});
    const bus = new SseBus("/api/events", FakeEventSource as unknown as typeof EventSource, fakeRaf.raf, fakeRaf.caf);
    bus.connect();
    const es = FakeEventSource.instances[0];

    es.emit("job.update", {type: "job.update", jobId: "foo", patch: {status: "running"}});
    es.emit("job.update", {type: "job.update", jobId: "foo", patch: {updatedAt: "2026-04-25T00:00:01.000Z"}});
    es.emit("job.update", {type: "job.update", jobId: "foo", patch: {status: "review_ready"}});

    fakeRaf.tick();

    const after = $jobs.get().foo;
    // Status should be the LAST patch's value (review_ready), not the
    // intermediate "running" — the collapse picks the rightmost write
    // per key.
    expect(after.status).toBe("review_ready");
    expect(after.updatedAt).toBe("2026-04-25T00:00:01.000Z");
    bus.destroy();
  });

  it("connection state: connecting → open after EventSource open event", () => {
    const fakeRaf = makeFakeRaf();
    const bus = new SseBus("/api/events", FakeEventSource as unknown as typeof EventSource, fakeRaf.raf, fakeRaf.caf);
    bus.connect();
    const es = FakeEventSource.instances[0];

    // Pre-open we should be in `connecting`. We import the store
    // lazily to avoid hoisting confusion with the mocked stores
    // module.
    return import("../../store/sse").then(({$sseState}) => {
      expect($sseState.get()).toBe("connecting");

      // Synthesise the open event the FakeEventSource never emits
      // automatically.
      for (const fn of es.listeners.open ?? []) fn({} as MessageEvent);
      expect($sseState.get()).toBe("open");

      bus.destroy();
    });
  });

  it("disconnect: closes the EventSource, clears pending rAF, flips to closed", () => {
    const fakeRaf = makeFakeRaf();
    const bus = new SseBus("/api/events", FakeEventSource as unknown as typeof EventSource, fakeRaf.raf, fakeRaf.caf);
    bus.connect();
    const es = FakeEventSource.instances[0];

    es.emit("job.snapshot", {type: "job.snapshot", job: makeJob("a", "queued")});
    expect(fakeRaf.pending()).toBe(1);

    bus.disconnect();
    expect(es.closed).toBe(true);
    expect(fakeRaf.pending()).toBe(0);

    return import("../../store/sse").then(({$sseState}) => {
      expect($sseState.get()).toBe("closed");
    });
  });

  it("reconnect: error event triggers exponential backoff + new EventSource", () => {
    vi.useFakeTimers();
    const fakeRaf = makeFakeRaf();
    const bus = new SseBus("/api/events", FakeEventSource as unknown as typeof EventSource, fakeRaf.raf, fakeRaf.caf);
    bus.connect();
    const es1 = FakeEventSource.instances[0];

    expect(bus._testReconnectAttempt).toBe(0);
    for (const fn of es1.listeners.error ?? []) fn({} as MessageEvent);
    // attempt counter should now be 1 — the bus pre-increments after
    // computing the delay.
    expect(bus._testReconnectAttempt).toBe(1);

    return import("../../store/sse")
      .then(({$sseState}) => {
        expect($sseState.get()).toBe("reconnecting");
        // First retry delay = 1s. Advance fake time and assert a new
        // EventSource was constructed.
        vi.advanceTimersByTime(1_000);
        expect(FakeEventSource.instances).toHaveLength(2);
      })
      .finally(() => {
        bus.destroy();
        vi.useRealTimers();
      });
  });

  it("reconnect attempt counter resets to 0 after a successful open", () => {
    vi.useFakeTimers();
    const fakeRaf = makeFakeRaf();
    const bus = new SseBus("/api/events", FakeEventSource as unknown as typeof EventSource, fakeRaf.raf, fakeRaf.caf);
    bus.connect();

    const es1 = FakeEventSource.instances[0];
    for (const fn of es1.listeners.error ?? []) fn({} as MessageEvent);
    vi.advanceTimersByTime(1_000); // first reconnect fires

    const es2 = FakeEventSource.instances[1];
    expect(es2).toBeDefined();
    expect(bus._testReconnectAttempt).toBe(1);
    for (const fn of es2.listeners.open ?? []) fn({} as MessageEvent);
    expect(bus._testReconnectAttempt).toBe(0);

    bus.destroy();
    vi.useRealTimers();
  });

  it("malformed JSON on the wire is dropped silently (no throw, no store write)", () => {
    const fakeRaf = makeFakeRaf();
    const bus = new SseBus("/api/events", FakeEventSource as unknown as typeof EventSource, fakeRaf.raf, fakeRaf.caf);
    bus.connect();
    const es = FakeEventSource.instances[0];

    expect(() => es.emit("job.snapshot", "{not json")).not.toThrow();
    fakeRaf.tick();
    expect(Object.keys($jobs.get())).toHaveLength(0);
    bus.destroy();
  });

  it("destroy is idempotent and prevents subsequent connect", () => {
    const fakeRaf = makeFakeRaf();
    const bus = new SseBus("/api/events", FakeEventSource as unknown as typeof EventSource, fakeRaf.raf, fakeRaf.caf);
    bus.connect();
    bus.destroy();
    bus.destroy();
    bus.connect();
    // No new EventSource should have been created after destroy.
    expect(FakeEventSource.instances).toHaveLength(1);
  });
});

describe("applySseToStore (direct dispatcher)", () => {
  it("job.snapshot writes the full job into the store", () => {
    const job = makeJob("z", "running");
    applySseToStore({type: "job.snapshot", job});
    expect($jobs.get().z).toEqual(job);
  });

  it("stats updates $stats verbatim", () => {
    const totals = {pool: 5, generating: 3, review: 1, queue: 2, failed: 0};
    applySseToStore({type: "stats", totals});
    expect($stats.get()).toEqual(totals);
  });

  it("heartbeat is a no-op (does not touch any store)", () => {
    applySseToStore({type: "heartbeat", at: "2026-04-25T00:00:00.000Z"});
    expect(Object.keys($jobs.get())).toHaveLength(0);
  });
});

describe("applyJobUpdate (patch merge)", () => {
  it("synthesises a partial job when no snapshot has landed yet", () => {
    applyJobUpdate("ghost", {status: "running"});
    const job = $jobs.get().ghost;
    expect(job.id).toBe("ghost");
    expect(job.status).toBe("running");
    // Synthesised request defaults to {} so KanCard doesn't crash.
    expect(job.request).toEqual({});
  });

  it("merges into an existing job without overwriting unset patch fields", () => {
    const existing: ClientJob = {
      ...makeJob("merge", "queued"),
      request: {topic: "T-1", domainId: "family-cooking"}
    };
    $jobs.setKey("merge", existing);
    applyJobUpdate("merge", {status: "review_ready"});
    const after = $jobs.get().merge;
    expect(after.status).toBe("review_ready");
    expect(after.request.topic).toBe("T-1");
  });
});

// Vitest-imposed minimum: above we have 8 SseBus cases + 3 dispatcher
// + 2 patch-merge = 13. The day-1 spec asks for >=6 sse.test.ts cases.
const _envelopeShape: SseEnvelope = {type: "heartbeat", at: ""};
void _envelopeShape;
