/**
 * A1 AutoScheduler — background loop that auto-spawns jobs for due entries.
 *
 * Why: In pre-production flow (A6 calendar picker) the user can queue entries
 * for future dates. Without this loop, nothing would pick them up. With A4 in
 * place, all Hero submissions already come in linked (status=pending, runId set)
 * so this loop only needs to handle the `runId IS NULL` case — entries the user
 * created without immediately generating.
 *
 * Concurrency: bounded by MAX_CONCURRENT_JOBS (checked via caller-provided
 * `getRunningCount` so it shares the same counter as POST /api/jobs).
 *
 * Error handling: every tick is wrapped — a repo failure logs a warning but
 * never crashes the loop.
 */
import {existsSync} from "node:fs";
import path from "node:path";
import type {ScheduleEntry} from "./types";
import {createScheduleRepo} from "./schedule-repo";

/**
 * A3: Crash-recovery sweep. Run once at server startup to reset entries that
 * were mid-flight when the previous process died.
 *
 * Staleness threshold: `staleMs` (default 60 min). The whole pipeline
 * (LLM plan → images → TTS → Remotion render, plus optional Seedance) can
 * legitimately take 30-60 min — so 15 min was too aggressive and killed
 * still-running child jobs whose parent ui-server had just restarted.
 *
 * Bundle-adoption: BEFORE marking a stale `generating` entry as failed,
 * probe `out/publish/<runId>/` for `video.mp4` + `manifest.json`. If both
 * exist the child process actually succeeded while the parent wasn't
 * watching — adopt the bundle (transition → ready) instead of retrying
 * from scratch. This is the fix for the ysyxur-style orphan-bundle bug.
 *
 * Stale `generating` with no bundle → failed (A2 retry picks it up).
 * Stale `generating` with valid bundle → ready (adopted).
 * Stale `publishing`  → failed (re-run assist-upload from the UI).
 */
export const recoverStaleEntries = (opts: {
  staleMs?: number;
  log?: AutoSchedulerOptions["log"];
  publishRoot?: string;
} = {}): {
  resetGenerating: number;
  resetPublishing: number;
  adoptedBundles: number;
} => {
  const staleMs = opts.staleMs ?? 60 * 60 * 1000;
  const log = opts.log ?? defaultLog;
  const publishRoot = opts.publishRoot ?? path.resolve("out/publish");
  const repo = createScheduleRepo();
  const threshold = new Date(Date.now() - staleMs).toISOString();
  let resetGenerating = 0;
  let resetPublishing = 0;
  let adoptedBundles = 0;

  const findValidBundle = (runId: string | null): string | null => {
    if (!runId) return null;
    // runIds come in two shapes: raw "job-XXX" and "ui-job-XXX" (ui-server
    // prefixes the folder). Probe both.
    const candidates = [
      path.join(publishRoot, runId),
      path.join(publishRoot, `ui-${runId}`),
    ];
    for (const dir of candidates) {
      if (existsSync(path.join(dir, "video.mp4")) && existsSync(path.join(dir, "manifest.json"))) {
        return dir;
      }
    }
    return null;
  };

  for (const entry of repo.listEntries({status: "generating"})) {
    if (entry.updatedAt > threshold) continue;
    const adoptableBundle = findValidBundle(entry.runId);
    if (adoptableBundle) {
      try {
        repo.transition(
          entry.id,
          "ready",
          {bundleDir: adoptableBundle, failureReason: null},
          "crash-recovery-adopt"
        );
        adoptedBundles += 1;
        log("info", `crash-recovery: adopted bundle for ${entry.id} at ${adoptableBundle} (child finished while parent slept)`);
      } catch (err) {
        log("warn", `crash-recovery: failed to adopt bundle for ${entry.id}: ${err instanceof Error ? err.message : String(err)}`);
      }
      continue;
    }
    try {
      repo.transition(
        entry.id,
        "failed",
        {failureReason: `crash-recovery: generating > ${Math.round(staleMs / 60000)}min with no bundle on disk`},
        "crash-recovery"
      );
      repo.scheduleRetry(entry.id);
      resetGenerating += 1;
      log("info", `crash-recovery: reset generating entry ${entry.id} (stuck since ${entry.updatedAt}, no bundle)`);
    } catch (err) {
      log("warn", `crash-recovery: failed to reset ${entry.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  for (const entry of repo.listEntries({status: "publishing"})) {
    if (entry.updatedAt > threshold) continue;
    try {
      repo.transition(
        entry.id,
        "failed",
        {failureReason: "crash-recovery: publishing stalled — re-run assist-upload"},
        "crash-recovery"
      );
      resetPublishing += 1;
      log("info", `crash-recovery: reset publishing entry ${entry.id} (stuck since ${entry.updatedAt})`);
    } catch (err) {
      log("warn", `crash-recovery: failed to reset ${entry.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return {resetGenerating, resetPublishing, adoptedBundles};
};

/**
 * Reality-check pass. Ground-truth any entry that claims to be ready/scheduled
 * against the actual filesystem: if there is no `manifest.json` in bundleDir,
 * the entry has been lying to the UI. Transition it to `failed` so the
 * operator sees the truth and A2 retry can fix it automatically.
 *
 * This is separate from `recoverStaleEntries` which handles mid-flight stuck
 * entries by timestamp. Some entries were flipped to `ready` by code paths
 * that never verified the bundle exists (legacy flows, sync mirrors, etc.),
 * so a startup reality pass cleans those up idempotently.
 */
export const reconcileFakeReady = (opts: {log?: AutoSchedulerOptions["log"]} = {}): {resetReady: number; resetScheduled: number} => {
  const log = opts.log ?? defaultLog;
  const repo = createScheduleRepo();
  let resetReady = 0;
  let resetScheduled = 0;

  const check = (entry: ScheduleEntry): {ok: boolean; reason: string} => {
    if (!entry.bundleDir) return {ok: false, reason: "bundleDir is null"};
    const manifestPath = path.join(entry.bundleDir, "manifest.json");
    if (!existsSync(manifestPath)) return {ok: false, reason: `missing manifest.json at ${entry.bundleDir}`};
    return {ok: true, reason: ""};
  };

  for (const entry of repo.listEntries({status: "ready"})) {
    const verdict = check(entry);
    if (verdict.ok) continue;
    try {
      repo.transition(
        entry.id,
        "failed",
        {failureReason: `reality-check: ${verdict.reason} — entry was in ready but has no usable bundle`},
        "reality-check"
      );
      repo.scheduleRetry(entry.id);
      resetReady += 1;
      log("info", `reality-check: reset ready entry ${entry.id} — ${verdict.reason}`);
    } catch (err) {
      log("warn", `reality-check: failed to reset ${entry.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  for (const entry of repo.listEntries({status: "scheduled"})) {
    const verdict = check(entry);
    if (verdict.ok) continue;
    try {
      repo.transition(
        entry.id,
        "failed",
        {failureReason: `reality-check: ${verdict.reason} — entry was scheduled but has no usable bundle`},
        "reality-check"
      );
      repo.scheduleRetry(entry.id);
      resetScheduled += 1;
      log("info", `reality-check: reset scheduled entry ${entry.id} — ${verdict.reason}`);
    } catch (err) {
      log("warn", `reality-check: failed to reset ${entry.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return {resetReady, resetScheduled};
};

export interface AutoSchedulerOptions {
  /** Tick interval in milliseconds. Default 60_000 (60s). */
  intervalMs?: number;
  /** Hard cap of concurrent jobs the loop will spawn. */
  maxConcurrent: number;
  /** Callback returning the current running-job count (shared counter). */
  getRunningCount: () => number;
  /** Called per due entry to actually spawn a job and link runId. */
  spawnJob: (entry: ScheduleEntry) => Promise<void> | void;
  /** Optional logger (defaults to console). */
  log?: (level: "info" | "warn", message: string, data?: unknown) => void;
}

export interface AutoScheduler {
  stop: () => void;
  /** Exposed for tests and crash-recovery invocations. */
  tick: () => Promise<void>;
}

const defaultLog = (level: "info" | "warn", message: string, data?: unknown): void => {
  const prefix = `[auto-scheduler] ${level}:`;
  if (data === undefined) {
    (level === "warn" ? console.warn : console.log)(prefix, message);
  } else {
    (level === "warn" ? console.warn : console.log)(prefix, message, data);
  }
};

export const startAutoScheduler = (opts: AutoSchedulerOptions): AutoScheduler => {
  const intervalMs = opts.intervalMs ?? 60_000;
  const log = opts.log ?? defaultLog;
  let stopped = false;

  const tick = async (): Promise<void> => {
    if (stopped) return;
    try {
      const repo = createScheduleRepo();
      const nowIso = new Date().toISOString();

      // A2 first: requeue failed entries whose retry deadline has arrived.
      // Do this BEFORE the pending sweep so a requeued entry can be spawned
      // in the same tick (single round-trip UX for short-lived failures).
      const failed = repo.listEntries({status: "failed"});
      for (const e of failed) {
        if (stopped) break;
        if (!e.nextRetryAt || e.nextRetryAt > nowIso) continue;
        try {
          repo.requeueForRetry(e.id, `retry #${e.retryCount}`);
          log("info", `requeued failed entry ${e.id} for retry #${e.retryCount}`);
        } catch (err) {
          log("warn", `requeue failed for ${e.id}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      const pending = repo.listEntries({status: "pending"});
      // Only pick entries that are (a) due and (b) not yet linked to any job.
      // Entries already holding a runId either have a job in flight (soon to
      // flip to generating via syncEntryForJob) or have been orphaned — the
      // latter is A3's crash-recovery responsibility, not ours.
      const due = pending.filter((e) => e.scheduledAt <= nowIso && !e.runId);
      if (due.length === 0) return;

      for (const entry of due) {
        if (stopped) break;
        if (opts.getRunningCount() >= opts.maxConcurrent) {
          log("info", `slot cap reached (${opts.maxConcurrent}), deferring ${due.length - 1} entries to next tick`);
          break;
        }
        try {
          await opts.spawnJob(entry);
          log("info", `spawned job for entry ${entry.id} (${entry.idea.slice(0, 40)})`);
        } catch (err) {
          log("warn", `spawnJob failed for ${entry.id}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    } catch (err) {
      log("warn", `tick failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const timer = setInterval(() => { void tick(); }, intervalMs);
  timer.unref?.();
  // Kick once immediately so cold start isn't delayed a full interval.
  void tick();

  return {
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
    tick,
  };
};
