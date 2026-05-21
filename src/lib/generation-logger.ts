/**
 * Generation Logger — structured pipeline telemetry for the Silver-Age
 * video-generation pipeline.
 *
 * Each run writes a JSONL event stream to `out/telemetry/<runId>.jsonl`,
 * plus a one-line summary in `out/telemetry/_index.jsonl` on finalize.
 * Events are truncated to ~2KB snapshots and never throw from the
 * logging path — errors go to stderr so the pipeline keeps running.
 *
 * Later analysis via jq/duckdb/pandas can correlate step-level decisions
 * (hook variant, voice preset, model used) to retention outcomes.
 */

import {appendFileSync, existsSync, mkdirSync} from "node:fs";
import path from "node:path";

// ── Types ───────────────────────────────────────────────────

export type TelemetryStatus = "started" | "completed" | "failed" | "retried";

export interface TelemetryEvent {
  runId: string;
  ts: string;
  step: string;
  status: TelemetryStatus;
  latencyMs?: number;
  model?: string;
  promptVersion?: string;
  tokenUsage?: {input: number; output: number};
  input?: unknown;
  output?: unknown;
  error?: string;
  meta?: Record<string, unknown>;
}

export interface RunSummary {
  totalSteps: number;
  totalLatencyMs: number;
  failed: number;
}

export interface RunLogger {
  readonly runId: string;
  readonly filePath: string;
  event(partial: Omit<TelemetryEvent, "runId" | "ts">): void;
  timed<T>(
    step: string,
    meta: Record<string, unknown> | undefined,
    fn: () => Promise<T>
  ): Promise<T>;
  finalize(summary: RunSummary): void;
}

// ── Internal helpers ────────────────────────────────────────

const TELEMETRY_DIR = path.resolve("out", "telemetry");
const MAX_SNAPSHOT_BYTES = 2048;
const INDEX_FILENAME = "_index.jsonl";

/**
 * Best-effort snapshot serializer. Truncates strings/objects to keep each
 * event lean. Never throws — falls back to "<unserializable>" on error.
 */
const snapshot = (value: unknown): unknown => {
  if (value === undefined || value === null) {
    return value;
  }

  try {
    const serialized = typeof value === "string" ? value : JSON.stringify(value);
    if (serialized === undefined) {
      return "<unserializable>";
    }
    if (serialized.length <= MAX_SNAPSHOT_BYTES) {
      return typeof value === "string" ? value : value;
    }
    const truncated = serialized.slice(0, MAX_SNAPSHOT_BYTES);
    return `${truncated}\u2026[truncated ${serialized.length - MAX_SNAPSHOT_BYTES}b]`;
  } catch {
    return "<unserializable>";
  }
};

const ensureDir = (): void => {
  try {
    if (!existsSync(TELEMETRY_DIR)) {
      mkdirSync(TELEMETRY_DIR, {recursive: true});
    }
  } catch (err) {
    process.stderr.write(
      `[telemetry] failed to create ${TELEMETRY_DIR}: ${String(err)}\n`
    );
  }
};

const writeJsonLine = (filePath: string, obj: unknown): void => {
  try {
    appendFileSync(filePath, `${JSON.stringify(obj)}\n`, "utf8");
  } catch (err) {
    process.stderr.write(
      `[telemetry] failed to write ${filePath}: ${String(err)}\n`
    );
  }
};

const nowIso = (): string => new Date().toISOString();

// ── Public API ──────────────────────────────────────────────

/**
 * Generate a new run id: "run-<unixMs>-<6char>".
 * Deterministic format for later `grep run-` queries.
 */
export const newRunId = (): string => {
  const ts = Date.now();
  const rand = Math.random().toString(36).slice(2, 8).padEnd(6, "0");
  return `run-${ts}-${rand}`;
};

/**
 * Create a RunLogger bound to a runId. Immediately ensures the telemetry
 * directory exists and writes a synthetic "run.started" event so the file
 * is never empty on inspection.
 */
export const createRunLogger = (runId: string): RunLogger => {
  ensureDir();
  const filePath = path.join(TELEMETRY_DIR, `${runId}.jsonl`);
  const startedAt = Date.now();
  let finalized = false;

  const writeEvent = (partial: Omit<TelemetryEvent, "runId" | "ts">): void => {
    const evt: TelemetryEvent = {
      runId,
      ts: nowIso(),
      ...partial,
      input: partial.input !== undefined ? snapshot(partial.input) : undefined,
      output: partial.output !== undefined ? snapshot(partial.output) : undefined
    };
    writeJsonLine(filePath, evt);
  };

  // Kick off with a run-level started event (not counted in finalize summary).
  writeEvent({step: "run.started", status: "started", meta: {startedAt}});

  return {
    runId,
    filePath,

    event(partial) {
      writeEvent(partial);
    },

    async timed<T>(
      step: string,
      meta: Record<string, unknown> | undefined,
      fn: () => Promise<T>
    ): Promise<T> {
      const startMs = Date.now();
      writeEvent({step, status: "started", meta});
      try {
        const result = await fn();
        writeEvent({
          step,
          status: "completed",
          latencyMs: Date.now() - startMs,
          meta
        });
        return result;
      } catch (err) {
        writeEvent({
          step,
          status: "failed",
          latencyMs: Date.now() - startMs,
          error: err instanceof Error ? err.message : String(err),
          meta
        });
        throw err;
      }
    },

    finalize(summary) {
      if (finalized) {
        return;
      }
      finalized = true;
      const endedAt = Date.now();
      writeEvent({
        step: "run.completed",
        status: "completed",
        latencyMs: endedAt - startedAt,
        meta: {...summary, endedAt}
      });

      // Append a single-line run summary to _index.jsonl for fleet queries.
      const indexPath = path.join(TELEMETRY_DIR, INDEX_FILENAME);
      writeJsonLine(indexPath, {
        runId,
        startedAt: new Date(startedAt).toISOString(),
        endedAt: new Date(endedAt).toISOString(),
        totalLatencyMs: summary.totalLatencyMs,
        totalSteps: summary.totalSteps,
        failed: summary.failed,
        filePath
      });
    }
  };
};

/**
 * Convenience helper: build a "no-op" logger when telemetry is disabled
 * or when a library function is called outside a run context. Keeps the
 * shape compatible so callers can use the same API unconditionally.
 */
export const createNoopRunLogger = (runId = "run-noop"): RunLogger => {
  return {
    runId,
    filePath: "",
    event() {
      /* no-op */
    },
    async timed(_step, _meta, fn) {
      return fn();
    },
    finalize() {
      /* no-op */
    }
  };
};
