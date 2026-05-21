/**
 * Jobs store — the in-memory `jobs` Map from `ui-server.ts` mirrored
 * to the client.
 *
 * Classification: server truth. Boot loads via `GET /api/jobs`;
 * runtime updates arrive via three SSE envelopes:
 *   - `job.snapshot` → full row replacement (`$jobs.setKey`)
 *   - `job.update`   → patch merge (R12 — see SseBus.flush logic)
 *   - `job.removed`  → key delete (defensive — backend currently never
 *                      emits but the type union allows it).
 *
 * Logs live in a SEPARATE `$jobLogs` map so a chatty pipeline doesn't
 * trigger re-renders of components that only care about job status —
 * KanCard reads from `$jobs`, the trace-tab reads from `$jobLogs`.
 */

import {map} from "nanostores";

import type {ClientJob} from "../types/api";

/** Wire shape of an appended log line. Mirrors `BusEvent[type=job.log]`. */
export interface JobLogEntry {
  jobId: string;
  stage: string;
  at: string;
  message: string;
}

/**
 * All known jobs, keyed by `job.id`. The map's value is the full
 * `ClientJob` so KanCard can read status + result.manifestPath without
 * a second store lookup.
 */
export const $jobs = map<Record<string, ClientJob>>({});

/**
 * Append-only log buffer per job. Bounded at 500 lines per job to keep
 * a stuck pipeline from leaking unbounded memory — the trace tab
 * surfaces "older lines truncated" UX when this fires (day-3 wiring).
 */
export const $jobLogs = map<Record<string, JobLogEntry[]>>({});

/** Per-job log cap. Tuned against the producer.ts emit rate (~30/min
 *  during heavy script generation) so a 16-hour run still fits. */
export const JOB_LOG_CAP = 500;

/** Atomic full replacement — used at boot when fetching `/api/jobs`. */
export const replaceJobs = (jobs: ReadonlyArray<ClientJob>): void => {
  const next: Record<string, ClientJob> = {};
  for (const j of jobs) {
    next[j.id] = j;
  }
  $jobs.set(next);
};

/**
 * Append a log line to the buffer for a job. Rotates oldest lines off
 * once the cap is exceeded. Returns the new buffer length so SseBus
 * can emit telemetry without a second `get`.
 */
export const appendJobLog = (entry: JobLogEntry): number => {
  const existing = $jobLogs.get()[entry.jobId] ?? [];
  const next = existing.length >= JOB_LOG_CAP
    ? [...existing.slice(existing.length - JOB_LOG_CAP + 1), entry]
    : [...existing, entry];
  $jobLogs.setKey(entry.jobId, next);
  return next.length;
};
