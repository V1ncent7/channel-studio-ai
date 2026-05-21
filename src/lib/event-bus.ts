/**
 * Typed in-process event bus + SSE response helper.
 *
 * The Command Center receives a single multiplexed event stream so that
 * closing/reopening the page never loses state — the server is the source
 * of truth and simply re-emits a snapshot on reconnect.
 */

import type {IncomingMessage, ServerResponse} from "node:http";
import type {JobSummaryTotals, PipelineStage, StageState} from "./job-state";
import type {ComplianceDelta} from "./compliance/compliance-delta";

export type BusEvent =
  | {
      type: "job.snapshot";
      /** Client-shaped job (from ui-server's toClientJob) — typed loose to
       *  avoid coupling this pure-utility module to ui-server internals. */
      job: Record<string, unknown>;
    }
  | {
      type: "job.stage";
      jobId: string;
      stage: PipelineStage;
      state: StageState;
      message?: string;
    }
  | {
      type: "job.log";
      jobId: string;
      stage: PipelineStage | "system";
      at: string;
      message: string;
    }
  | {
      type: "job.removed";
      jobId: string;
    }
  | {
      type: "stats";
      totals: JobSummaryTotals;
    }
  | {
      type: "heartbeat";
      at: string;
    }
  | {
      /**
       * Emitted by producer.ts immediately after aggregateComplianceDeltas()
       * returns. Carries the full delta list so the UI audit drawer can render
       * without waiting for a job.snapshot replay.
       */
      type: "job.compliance";
      jobId: string;
      payload: {
        softenCount: number;
        blockCount: number;
        warnCount: number;
        driftCount: number;
        /** Full ComplianceDelta array — UI consumes directly. */
        deltas: ComplianceDelta[];
      };
    };

type Listener = (event: BusEvent) => void;

class EventBus {
  private readonly listeners = new Set<Listener>();

  emit(event: BusEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // a faulty listener should never crash the pipeline
      }
    }
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  size(): number {
    return this.listeners.size;
  }
}

export const bus = new EventBus();

// ── SSE helper ─────────────────────────────────────────────

const HEARTBEAT_INTERVAL_MS = 15_000;

export const attachSSEClient = (
  request: IncomingMessage,
  response: ServerResponse,
  options: {replay?: () => BusEvent[]} = {}
): void => {
  response.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no"
  });
  response.write("retry: 2000\n\n");

  const send = (event: BusEvent): void => {
    try {
      response.write(`event: ${event.type}\n`);
      response.write(`data: ${JSON.stringify(event)}\n\n`);
    } catch {
      // socket closed mid-write — cleanup will fire
    }
  };

  // Replay current state so the client always boots with the full picture.
  const initial = options.replay?.() ?? [];
  for (const event of initial) {
    send(event);
  }

  const unsubscribe = bus.subscribe(send);
  const heartbeat = setInterval(() => {
    send({type: "heartbeat", at: new Date().toISOString()});
  }, HEARTBEAT_INTERVAL_MS);

  const cleanup = (): void => {
    clearInterval(heartbeat);
    unsubscribe();
    try {
      response.end();
    } catch {
      // already closed
    }
  };

  request.on("close", cleanup);
  request.on("error", cleanup);
  response.on("close", cleanup);
};
