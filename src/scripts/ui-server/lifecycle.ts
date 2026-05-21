/**
 * ui-server.ts — job lifecycle.
 *
 * Owns the job state machine + its side effects:
 *
 *   setJobStatus       — mutates job.status + snapshot, persists, emits
 *                        SSE, mirrors to schedule entry.
 *   appendLog          — appends a log line, nudges stage state, emits
 *                        `job.log` + fresh snapshot.
 *   finalizeAsBundle   — post-render: promote the assets manifest into a
 *                        real publish bundle (buildPublishBundle).
 *   emitJobSnapshot    — SSE broadcast helper; callers never touch the
 *                        bus directly.
 *   syncEntryForJob    — A4 mirror of job state → ScheduleEntry.
 *   stageForStatus     — pure mapping of JobStatus → pipeline stage.
 *
 * These were previously module-level in ui-server.ts, tangled with every
 * other concern. Extracting them behind `createLifecycle({deps})` means:
 *   • The pipeline runners (already extracted) can compose these without
 *     re-implementing them.
 *   • Routes that mutate job state call the same functions the pipeline
 *     does — no silent drift.
 *   • Future tests can stub `bus.emit` / `persistJobs` in isolation.
 *
 * Dependencies that naturally belong elsewhere (persistence's persistJobs,
 * the shared `bus`, and the caller-supplied `toClientJob` / `buildPublishBundle`)
 * are injected via the factory.
 */

import path from "node:path";
import {
  classifyProgressMessage,
  persistJobSnapshot,
  PIPELINE_STAGES,
  summarize,
  withArtifacts,
  withLog as snapshotWithLog,
  withStage,
  withStatus,
  type JobSnapshot,
  type JobStatus as SnapshotJobStatus,
  type PipelineStage
} from "../../lib/job-state";
import type {buildPublishBundle as BuildPublishBundleFn} from "../../lib/publishing/build-bundle";
import type {bus as BusSingleton} from "../../lib/event-bus";
import type {JobRecord, JobStatus} from "./types";

const nowIso = (): string => new Date().toISOString();

export type LifecycleDeps = {
  jobs: Map<string, JobRecord>;
  bus: typeof BusSingleton;
  persistJobs: () => Promise<void>;
  toClientJob: (job: JobRecord) => Record<string, unknown>;
  buildPublishBundle: typeof BuildPublishBundleFn;
};

export type LifecycleApi = {
  setJobStatus: (job: JobRecord, status: JobStatus, error?: string) => void;
  appendLog: (job: JobRecord, message: string, stage?: PipelineStage | "system") => void;
  finalizeAsBundle: (job: JobRecord) => Promise<void>;
  emitJobSnapshot: (job: JobRecord) => void;
  snapshotWithArtifacts: (job: JobRecord) => JobSnapshot;
  stageForStatus: (status: JobStatus) => {
    stage: PipelineStage;
    state: "running" | "succeeded" | "failed" | "blocked";
  } | null;
  syncEntryForJob: (job: JobRecord, status: JobStatus) => void;
};

/** Pure — map legacy top-level JobStatus onto a stage transition. */
const stageForStatus: LifecycleApi["stageForStatus"] = (status) => {
  switch (status) {
    case "running":
      return {stage: "script", state: "running"};
    case "plan_ready":
      return {stage: "script", state: "succeeded"};
    case "review_ready":
      return {stage: "review", state: "blocked"};
    case "succeeded":
      return {stage: "render", state: "succeeded"};
    case "failed":
      return {stage: "script", state: "failed"};
    case "cancelled":
      return {stage: "script", state: "failed"};
    default:
      return null;
  }
};

export const createLifecycle = (deps: LifecycleDeps): LifecycleApi => {
  const {jobs, bus, persistJobs, toClientJob, buildPublishBundle} = deps;

  const snapshotWithArtifacts = (job: JobRecord): JobSnapshot => {
    if (!job.result) return job.snapshot;
    const next = withArtifacts(job.snapshot, {
      planPath: job.result.planPath,
      manifestPath: job.result.manifestPath,
      draftPath: job.result.draftPath,
      videoPath: job.result.videoPath,
      coverImagePath: job.result.coverImagePath,
      enrichedPlanPath: job.result.enrichedPlanPath,
      tracePath: job.result.tracePath
    });
    job.snapshot = next;
    return next;
  };

  const emitJobSnapshot = (job: JobRecord): void => {
    snapshotWithArtifacts(job);
    bus.emit({type: "job.snapshot", job: toClientJob(job)});
  };

  const appendLog: LifecycleApi["appendLog"] = (job, message, stage) => {
    job.logs.push({at: nowIso(), message});
    job.updatedAt = nowIso();

    const resolvedStage: PipelineStage | "system" = stage ?? classifyProgressMessage(message);
    job.snapshot = snapshotWithLog(job.snapshot, resolvedStage, message);

    // Progress messages also nudge stage state to "running" so the Command
    // Center lights up the right node.
    if (resolvedStage !== "system") {
      const current = job.snapshot.stages[resolvedStage];
      if (current.state === "pending" || current.state === "skipped") {
        job.snapshot = withStage(job.snapshot, resolvedStage, {state: "running", message});
      }
    }

    persistJobSnapshot(job.snapshot);
    bus.emit({
      type: "job.log",
      jobId: job.id,
      stage: resolvedStage,
      at: job.logs[job.logs.length - 1].at,
      message
    });
    emitJobSnapshot(job);
  };

  const finalizeAsBundle = async (job: JobRecord): Promise<void> => {
    if (!job.result?.videoPath) return;
    const runId = job.request.outputName || job.id;
    try {
      const {bundleDir, manifestPath} = await buildPublishBundle({
        result: job.result,
        runId,
        idea: job.request.idea
      });
      // Replace the manifestPath pointer so hasRealBundle() / syncEntryForJob
      // / assist-upload all see a proper bundle directory going forward.
      job.result = {...job.result, manifestPath};
      appendLog(job, `发布包已生成：${bundleDir}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      appendLog(job, `⚠️ 发布包构建失败（渲染仍成功）：${msg}`);
      console.warn("finalizeAsBundle failed:", msg);
    }
  };

  /**
   * A4: Mirror job lifecycle into the linked ScheduleEntry so Kanban /
   * Publish views get consistent state without polling jobs separately.
   *
   * Transitions are best-effort (wrapped in try/catch) — a repo failure
   * must never block the job.
   */
  const syncEntryForJob: LifecycleApi["syncEntryForJob"] = (job, status) => {
    if (
      status !== "running" &&
      status !== "review_ready" &&
      status !== "succeeded" &&
      status !== "failed"
    ) {
      return;
    }

    void (async () => {
      try {
        const {createScheduleRepo} = await import("../../lib/schedule/schedule-repo");
        const repo = createScheduleRepo();

        // M1-D2 (Case 2): if a Job reaches review_ready / succeeded with a
        // real bundle but has NO entryId, auto-create an Entry on the fly.
        // Closes the gap for orphan jobs so approve/reject always has an
        // entry to target.
        const mp = job.result?.manifestPath;
        const isRealBundle = typeof mp === "string" && path.basename(mp) === "manifest.json";
        if (!job.entryId && (status === "review_ready" || status === "succeeded") && isRealBundle) {
          try {
            const topic = repo.createTopic({
              idea: job.request.idea,
              source: "manual"
            });
            repo.markTopicConsumed(topic.id);
            const entry = repo.createEntry({
              topicId: topic.id,
              idea: job.request.idea,
              scheduledAt: nowIso()
            });
            repo.setEntryRunId(entry.id, job.id);
            job.entryId = entry.id;
          } catch (err) {
            console.warn(
              "auto-entry-create failed (non-fatal):",
              err instanceof Error ? err.message : err
            );
          }
        }

        if (!job.entryId) return;
        const entry = repo.getEntry(job.entryId);
        if (!entry) return;

        if (status === "running" && entry.status === "pending") {
          repo.transition(entry.id, "generating", {}, `job ${job.id} started`);
          return;
        }

        // Flip entry → ready when we have a publish bundle on disk. Accept
        // entry in EITHER "pending" or "generating" — some orphan paths skip
        // the running transition.
        if (
          (status === "review_ready" || status === "succeeded") &&
          (entry.status === "generating" || entry.status === "pending")
        ) {
          if (isRealBundle && typeof mp === "string") {
            const bundleDir = path.dirname(mp);
            repo.transition(entry.id, "ready", {bundleDir}, `job ${job.id} produced bundle`);
          }
          return;
        }

        if (status === "failed" && entry.status !== "failed" && entry.status !== "published") {
          repo.transition(
            entry.id,
            "failed",
            {failureReason: job.error ?? "job failed"},
            `job ${job.id} failed`
          );
          // BP-1 急救 sprint: infra failures don't burn retry budget.
          // The classifier on job.errorCode tells us whether this is a
          // content-side error (operator should review) or an infra-side
          // one (server restart, network blip, process kill) that the
          // operator had no agency over.
          if (job.errorCode === "INFRASTRUCTURE") {
            console.log(
              `[retry] entry ${entry.id} hit infra failure — not counted against retry budget`
            );
            // Defer the re-queue by one tick so the failed-state write
            // above commits to disk first (sqlite is sync in WAL mode
            // but this keeps the audit log readable as "failed → pending"
            // rather than overlapping).
            setImmediate(() => {
              try {
                repo.requeueForInfraFailure(
                  entry.id,
                  job.error ?? "infrastructure failure"
                );
              } catch (err) {
                console.warn(
                  "infra requeue failed:",
                  err instanceof Error ? err.message : err
                );
              }
            });
            return;
          }
          // Default: content-side failure — A2 retry budget applies.
          const retry = repo.scheduleRetry(entry.id);
          if (retry.scheduled) {
            console.log(
              `[retry] entry ${entry.id} queued for retry #${retry.retryCount} at ${retry.nextRetryAt}`
            );
          } else {
            console.log(
              `[retry] entry ${entry.id} exhausted after ${retry.retryCount} attempts — manual intervention required (use POST /api/schedule/${entry.id}/revive)`
            );
          }
          return;
        }
      } catch (err) {
        console.warn(
          "syncEntryForJob failed (non-fatal):",
          err instanceof Error ? err.message : err
        );
      }
    })();
  };

  /** Update job status, sync the stage snapshot, and broadcast to SSE. */
  const setJobStatus: LifecycleApi["setJobStatus"] = (job, status, error) => {
    job.status = status;
    job.updatedAt = nowIso();
    // Fall back to job.error so legacy callers that set it separately then
    // call setJobStatus still produce a complete snapshot.
    const effectiveError = error ?? job.error;
    job.snapshot = withStatus(job.snapshot, status as SnapshotJobStatus, effectiveError);

    const transition = stageForStatus(status);
    if (transition) {
      job.snapshot = withStage(job.snapshot, transition.stage, {
        state: transition.state,
        error: status === "failed" ? effectiveError : undefined
      });
      // Auto-succeed upstream stages when we reach a terminal state so the
      // pipeline view shows a contiguous completed prefix.
      if (status === "succeeded") {
        for (const upstream of PIPELINE_STAGES) {
          if (upstream === "review") continue;
          const current = job.snapshot.stages[upstream];
          if (current.state === "pending" || current.state === "running") {
            job.snapshot = withStage(job.snapshot, upstream, {state: "succeeded"});
          }
        }
      }
    }

    persistJobSnapshot(job.snapshot);
    if (
      status === "succeeded" ||
      status === "failed" ||
      status === "plan_ready" ||
      status === "review_ready"
    ) {
      void persistJobs();
    }

    emitJobSnapshot(job);
    bus.emit({type: "stats", totals: summarize([...jobs.values()].map((j) => j.snapshot))});

    syncEntryForJob(job, status);
  };

  return {
    setJobStatus,
    appendLog,
    finalizeAsBundle,
    emitJobSnapshot,
    snapshotWithArtifacts,
    stageForStatus,
    syncEntryForJob
  };
};
