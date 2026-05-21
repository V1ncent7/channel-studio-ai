/**
 * ui-server.ts — job persistence + startup reconciliation.
 *
 * Extracted from the monolith so lifecycle / routes can import a narrow
 * API instead of navigating a 3000-line file. Three responsibilities:
 *
 *   1. `persistJobs()` — writes the completed/review_ready/failed slice
 *      of the in-memory jobs Map to `out/ui-jobs-cache.json` so the
 *      operator doesn't lose history when the server restarts.
 *   2. `restoreJobs()` — on startup, reads that cache back AND hydrates
 *      the per-job state.json snapshots (or back-fills one from the
 *      terminal status when missing).
 *   3. `reconcileAndBackfill()` — also on startup, closes three
 *      data-integrity gaps:
 *        • reconcileInterruptedJobs flips mid-flight jobs to `failed`
 *        • orphan jobs with real bundles get ScheduleEntries backfilled
 *          (fixes M1-D2: 审核 button had no entry to approve against)
 *        • entries stuck in generating/pending whose linked job is
 *          already failed get transitioned to failed explicitly
 *
 * Factory pattern: the caller passes the shared `jobs` Map in once, and
 * gets back a small API bound to it. This keeps the Map ownership in the
 * main ui-server module while letting persistence live here.
 */

import {existsSync, readFileSync} from "node:fs";
import {writeFile} from "node:fs/promises";
import path from "node:path";
import {
  createJobSnapshot,
  loadJobSnapshot,
  persistJobSnapshot,
  PIPELINE_STAGES,
  reconcileInterruptedJobs,
  withStage,
  withStatus,
  type JobSnapshot,
  type JobStatus as SnapshotJobStatus
} from "../../lib/job-state";
import {
  deleteCheckpoint,
  listCheckpoints,
  type JobCheckpoint,
  type Milestone
} from "../../lib/job-checkpoint";
import type {JobRecord, JobStatus, PersistedJob} from "./types";

/**
 * Restart-resume hook — called by `reconcileAndBackfill` for each
 * checkpoint that maps to a job that died on infrastructure failure.
 * The caller (ui-server.ts) wires this to `pipelineRunners.runJob(job,
 * resumeFrom)` so the next stage takes over without burning retry
 * budget.
 *
 * Optional — if unset, reconcileAndBackfill still detects checkpoints,
 * restores `job.result`, and resets status to "queued", but no further
 * action is taken (operator must hit "重跑" manually).
 */
export type ResumeFromCheckpoint = (
  job: JobRecord,
  resumeFrom: Milestone
) => void;

export type PersistenceDeps = {
  jobs: Map<string, JobRecord>;
  outRoot: string;
  onResume?: ResumeFromCheckpoint;
};

export type PersistenceApi = {
  JOB_CACHE_PATH: string;
  persistJobs: () => Promise<void>;
  restoreJobs: () => void;
  reconcileAndBackfill: () => Promise<void>;
};

const nowIso = (): string => new Date().toISOString();

/** Back-fill snapshot stages for a legacy restored job based on its
 *  terminal status. Private to this module — callers just get a fresh
 *  snapshot out of restoreJobs. */
const hydrateLegacySnapshot = (job: PersistedJob): JobSnapshot => {
  const fresh = createJobSnapshot({
    id: job.id,
    request: job.request as unknown as Record<string, unknown>,
    initialStatus: job.status as SnapshotJobStatus
  });
  let snap = withStatus(fresh, job.status as SnapshotJobStatus, job.error);

  if (job.status === "succeeded") {
    for (const stage of PIPELINE_STAGES) {
      snap = withStage(snap, stage, {state: "succeeded"});
    }
  } else if (job.status === "review_ready" || job.status === "plan_ready") {
    snap = withStage(snap, "script", {state: "succeeded"});
    snap = withStage(snap, "voiceover", {state: "succeeded"});
    if (job.status === "review_ready") {
      snap = withStage(snap, "images", {state: "succeeded"});
      snap = withStage(snap, "tts", {state: "succeeded"});
      snap = withStage(snap, "review", {state: "blocked"});
    }
  } else if (job.status === "failed") {
    snap = withStage(snap, "script", {state: "failed", error: job.error});
  }

  return snap;
};

export const createPersistence = (deps: PersistenceDeps): PersistenceApi => {
  const {jobs, outRoot, onResume} = deps;
  const JOB_CACHE_PATH = path.resolve(outRoot, "ui-jobs-cache.json");

  const persistJobs = async (): Promise<void> => {
    try {
      const persistable = [...jobs.values()]
        .filter(
          (j) =>
            j.status === "succeeded" ||
            j.status === "failed" ||
            j.status === "cancelled" ||
            j.status === "plan_ready" ||
            j.status === "review_ready"
        )
        .map(
          ({trace: _trace, abortController: _ac, ...rest}): PersistedJob => ({
            ...rest,
            trace: undefined
          })
        );
      await writeFile(JOB_CACHE_PATH, JSON.stringify(persistable, null, 2), "utf8");
    } catch {
      // Non-fatal — persistence is best-effort
    }
  };

  const restoreJobs = (): void => {
    try {
      if (!existsSync(JOB_CACHE_PATH)) return;
      const raw = readFileSync(JOB_CACHE_PATH, "utf8");
      const restored: PersistedJob[] = JSON.parse(raw);
      for (const job of restored) {
        if (!jobs.has(job.id)) {
          const snapshot = loadJobSnapshot(job.id) ?? hydrateLegacySnapshot(job);
          persistJobSnapshot(snapshot);
          jobs.set(job.id, {...job, trace: undefined, snapshot});
        }
      }
      console.log(`Restored ${restored.length} jobs from cache.`);
    } catch (err) {
      console.warn("Failed to restore jobs from cache:", err);
    }
  };

  const reconcileAndBackfill = async (): Promise<void> => {
    const reconciled = await reconcileInterruptedJobs();
    for (const snap of reconciled) {
      const existing = jobs.get(snap.id);
      if (existing) {
        existing.snapshot = snap;
        if (
          snap.status === "failed" &&
          (existing.status === "running" || existing.status === "queued")
        ) {
          existing.status = "failed";
          existing.error = existing.error ?? snap.error;
        }
      } else {
        // Rehydrate jobs that only exist in per-job state.json (not in
        // the legacy cache).
        jobs.set(snap.id, {
          id: snap.id,
          createdAt: snap.createdAt,
          updatedAt: snap.updatedAt,
          status: snap.status as JobStatus,
          request: snap.request as unknown as JobRecord["request"],
          logs: snap.logs.map((l) => ({at: l.at, message: l.message})),
          error: snap.error,
          snapshot: snap
        });
      }
    }

    // M1-D2 (Case 2): backfill entries for legacy orphan jobs. Pre-
    // refactor jobs don't carry entryId; when they reach
    // review_ready/succeeded with a real bundle, the Kanban shows a job
    // card with 审核 button but approve/reject (entry-keyed) can't
    // route to it. Create an Entry now so the review flow is uniform.
    // Idempotent — skip jobs that already have an entry linked by runId.
    try {
      const {createScheduleRepo} = await import("../../lib/schedule/schedule-repo");
      const repo = createScheduleRepo();
      let backfilled = 0;
      for (const job of jobs.values()) {
        if (job.entryId) continue;
        if (job.status !== "review_ready" && job.status !== "succeeded") continue;
        const mp = job.result?.manifestPath;
        const isRealBundle = typeof mp === "string" && path.basename(mp) === "manifest.json";
        if (!isRealBundle) continue;
        const existingByRun = repo.listEntries().find((e) => e.runId === job.id) ?? null;
        if (existingByRun) {
          job.entryId = existingByRun.id;
          if (
            existingByRun.status === "generating" ||
            existingByRun.status === "pending"
          ) {
            try {
              repo.transition(
                existingByRun.id,
                "ready",
                {bundleDir: path.dirname(mp)},
                `backfill ready-from-bundle for job ${job.id}`
              );
            } catch (err) {
              console.warn(
                "backfill transition failed:",
                err instanceof Error ? err.message : err
              );
            }
          }
          continue;
        }
        try {
          const topic = repo.createTopic({idea: job.request.idea, source: "manual"});
          repo.markTopicConsumed(topic.id);
          const entry = repo.createEntry({
            topicId: topic.id,
            idea: job.request.idea,
            scheduledAt: nowIso()
          });
          repo.setEntryRunId(entry.id, job.id);
          repo.transition(
            entry.id,
            "ready",
            {bundleDir: path.dirname(mp)},
            `backfill entry for orphan job ${job.id}`
          );
          job.entryId = entry.id;
          backfilled += 1;
        } catch (err) {
          console.warn(
            `orphan backfill failed for ${job.id}:`,
            err instanceof Error ? err.message : err
          );
        }
      }
      if (backfilled > 0) {
        console.log(
          `[startup-sync] backfilled ${backfilled} entries for orphan review_ready/succeeded jobs`
        );
      }
    } catch (err) {
      console.warn(
        "startup orphan backfill failed (non-fatal):",
        err instanceof Error ? err.message : err
      );
    }

    // A3 follow-up: job reconcile can flip a job to failed without ever
    // going through setJobStatus (which is the path that mirrors to
    // entries). Scan for entries whose runId points to a now-failed job
    // and transition them explicitly. Otherwise the Kanban shows "生成中"
    // forever while the underlying job is already dead.
    try {
      const {createScheduleRepo} = await import("../../lib/schedule/schedule-repo");
      const repo = createScheduleRepo();
      const stuck = [
        ...repo.listEntries({status: "generating"}),
        ...repo.listEntries({status: "pending"})
      ];
      let synced = 0;
      for (const entry of stuck) {
        if (!entry.runId) continue;
        const linked = jobs.get(entry.runId);
        if (!linked) continue;
        if (linked.status === "failed") {
          try {
            repo.transition(
              entry.id,
              "failed",
              {
                failureReason:
                  linked.error ?? "linked job failed during restart reconcile"
              },
              `sync from job ${linked.id} failure`
            );
            // BP-1 急救 sprint: restart reconcile is BY DEFINITION an
            // infrastructure failure — the only reason these entries are
            // being touched here is that the server died mid-flight. So
            // they get an infra-free requeue, no retry budget burned.
            // Job's `errorCode` may be missing (set on a fresh restart);
            // we still treat reconcile-driven failures as infra.
            const isInfra =
              linked.errorCode === "INFRASTRUCTURE" ||
              (linked.error ?? "").includes("服务器重启中断") ||
              (linked.error ?? "").includes("crash-recovery");
            if (isInfra) {
              repo.requeueForInfraFailure(
                entry.id,
                linked.error ?? "restart reconcile"
              );
            } else {
              repo.scheduleRetry(entry.id);
            }
            synced += 1;
          } catch (err) {
            console.warn(
              `entry sync failed for ${entry.id}:`,
              err instanceof Error ? err.message : err
            );
          }
        }
      }
      if (synced > 0) {
        console.log(
          `[startup-sync] reconciled ${synced} entries to failed state (linked job was dead)`
        );
      }
    } catch (err) {
      console.warn(
        "startup entry sync failed (non-fatal):",
        err instanceof Error ? err.message : err
      );
    }

    // BP-1 完整修复 — checkpoint resume scan.
    // Pipeline.ts writes a per-job checkpoint on every milestone
    // (plan_done / assets_done / render_done). If a job died on
    // INFRASTRUCTURE failure (server restart / SIGKILL) and a
    // checkpoint exists, we restore job.result and re-queue it from
    // the next stage. Operator never sees the partial work; retry
    // budget stays intact.
    //
    // This block is intentionally last in reconcileAndBackfill so
    // earlier sync steps (failed-state propagation, entry backfill)
    // commit first. Whole function is invoked via `void
    // reconcileAndBackfill()` so it never blocks ui-server boot.
    try {
      const checkpoints = listCheckpoints();
      let resumed = 0;
      let dropped = 0;
      for (const cp of checkpoints) {
        const result = tryResumeCheckpoint(cp, jobs, onResume);
        if (result === "resumed") resumed += 1;
        else if (result === "dropped") dropped += 1;
      }
      if (resumed > 0 || dropped > 0) {
        console.log(
          `[checkpoint-resume] resumed=${resumed}, dropped=${dropped} (total checkpoints: ${checkpoints.length})`
        );
      }
    } catch (err) {
      console.warn(
        "checkpoint resume scan failed (non-fatal):",
        err instanceof Error ? err.message : err
      );
    }
  };

  return {JOB_CACHE_PATH, persistJobs, restoreJobs, reconcileAndBackfill};
};

// ── Checkpoint resume helpers ─────────────────────────────

type ResumeOutcome = "resumed" | "dropped" | "skipped";

/**
 * Inspect one checkpoint and decide what to do:
 *   • job missing in Map (trimmed) → delete checkpoint, return "dropped"
 *   • job still running on a fresh process → leave alone, return "skipped"
 *   • job failed with INFRASTRUCTURE code → restore result, reset to
 *     "queued", invoke onResume, return "resumed"
 *   • anything else (failed for content reasons, succeeded already) →
 *     leave checkpoint in place (operator may want to inspect) and
 *     return "skipped"
 *
 * Pure-ish (mutates the JobRecord in `jobs`, but no I/O beyond the
 * checkpoint delete). Exported so tests can exercise the decision
 * matrix directly.
 */
export const tryResumeCheckpoint = (
  cp: JobCheckpoint,
  jobs: Map<string, JobRecord>,
  onResume: ResumeFromCheckpoint | undefined
): ResumeOutcome => {
  const job = jobs.get(cp.jobId);
  if (!job) {
    // Job was trimmed from history; checkpoint is now garbage.
    deleteCheckpoint(cp.jobId);
    return "dropped";
  }

  if (job.status !== "failed") {
    // Either still running (different process took over) or already
    // finished — both cases: do nothing.
    return "skipped";
  }

  if (job.errorCode !== "INFRASTRUCTURE") {
    // Content failure (LLM_SCHEMA, COMPLIANCE_BLOCK, etc.). Operator
    // needs to fix the content, not auto-resume.
    return "skipped";
  }

  // Restore the mid-flight result and re-queue.
  job.result = cp.result;
  job.status = "queued";
  job.error = undefined;
  job.errorCode = undefined;
  job.errorHint = undefined;
  job.updatedAt = new Date().toISOString();
  job.logs = [
    ...job.logs,
    {
      at: job.updatedAt,
      message: `[checkpoint-resume] 从 ${cp.milestone} 节点续跑`
    }
  ];

  if (onResume) {
    onResume(job, cp.milestone);
  }

  return "resumed";
};
