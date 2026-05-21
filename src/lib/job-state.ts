/**
 * Typed job state machine with disk persistence.
 *
 * Every UI job moves through a fixed set of pipeline stages. Each stage has
 * its own independent state so the Command Center can light up nodes
 * individually and point the user at the blocker.
 *
 * Persistence: one directory per job under `out/jobs/<jobId>/` plus an
 * append-only `out/jobs/index.jsonl`. State is written atomically so a
 * server crash can never leave a half-written file.
 */

import {existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from "node:fs";
import {readdir} from "node:fs/promises";
import path from "node:path";

// ── Types ───────────────────────────────────────────────────

export const PIPELINE_STAGES = [
  "topic",
  "script",
  "voiceover",
  "images",
  "tts",
  "render",
  "review"
] as const;

export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export type StageState =
  | "pending"
  | "running"
  | "blocked"
  | "succeeded"
  | "failed"
  | "skipped"
  | "overridden";

export type JobStatus =
  | "queued"
  | "running"
  | "plan_ready"
  | "review_ready"
  | "succeeded"
  | "failed"
  | "cancelled";

export type StageRecord = {
  state: StageState;
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  message?: string;
  error?: string;
};

export type JobLog = {
  at: string;
  stage: PipelineStage | "system";
  message: string;
};

export type JobSnapshot = {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: JobStatus;
  currentStage: PipelineStage;
  stages: Record<PipelineStage, StageRecord>;
  logs: JobLog[];
  error?: string;
  request: Record<string, unknown>;
  artifacts?: {
    planPath?: string;
    manifestPath?: string;
    draftPath?: string;
    videoPath?: string;
    coverImagePath?: string;
    enrichedPlanPath?: string;
    tracePath?: string;
  };
};

// ── Storage paths ──────────────────────────────────────────

const JOBS_DIR = path.resolve("out", "jobs");
const INDEX_FILE = path.join(JOBS_DIR, "index.jsonl");
const MAX_LOGS_IN_MEMORY = 400;

const ensureJobsDir = (): void => {
  if (!existsSync(JOBS_DIR)) {
    mkdirSync(JOBS_DIR, {recursive: true});
  }
};

const jobDir = (id: string): string => path.join(JOBS_DIR, id);
const jobStateFile = (id: string): string => path.join(jobDir(id), "state.json");

// ── Factory ─────────────────────────────────────────────────

const emptyStage = (state: StageState = "pending"): StageRecord => ({state});

export const createJobSnapshot = (params: {
  id: string;
  request: Record<string, unknown>;
  initialStatus?: JobStatus;
}): JobSnapshot => {
  const now = new Date().toISOString();
  const stages = PIPELINE_STAGES.reduce<Record<PipelineStage, StageRecord>>(
    (acc, stage) => {
      acc[stage] = emptyStage();
      return acc;
    },
    {} as Record<PipelineStage, StageRecord>
  );
  // Topic stage is considered pre-satisfied for UI-submitted ideas
  stages.topic = {state: "succeeded", finishedAt: now, message: "用户已指定主题"};

  return {
    id: params.id,
    createdAt: now,
    updatedAt: now,
    status: params.initialStatus ?? "queued",
    currentStage: "script",
    stages,
    logs: [],
    request: params.request,
    artifacts: {}
  };
};

// ── Pure transition helpers (return new snapshot) ──────────

const cloneSnapshot = (snapshot: JobSnapshot): JobSnapshot => ({
  ...snapshot,
  stages: {...snapshot.stages},
  logs: [...snapshot.logs],
  artifacts: {...snapshot.artifacts},
  request: snapshot.request
});

const trimLogs = (logs: JobLog[]): JobLog[] =>
  logs.length <= MAX_LOGS_IN_MEMORY
    ? logs
    : logs.slice(logs.length - MAX_LOGS_IN_MEMORY);

export const withStage = (
  snapshot: JobSnapshot,
  stage: PipelineStage,
  patch: Partial<StageRecord>
): JobSnapshot => {
  const now = new Date().toISOString();
  const prev = snapshot.stages[stage];
  const next: StageRecord = {...prev, ...patch};

  if (patch.state === "running" && !prev.startedAt) {
    next.startedAt = now;
  }
  if (
    (patch.state === "succeeded" || patch.state === "failed" || patch.state === "skipped" || patch.state === "overridden") &&
    !next.finishedAt
  ) {
    next.finishedAt = now;
    if (next.startedAt) {
      next.durationMs = Date.parse(now) - Date.parse(next.startedAt);
    }
  }

  const clone = cloneSnapshot(snapshot);
  clone.stages[stage] = next;
  clone.updatedAt = now;
  if (patch.state === "running") {
    clone.currentStage = stage;
  }
  return clone;
};

export const withStatus = (
  snapshot: JobSnapshot,
  status: JobStatus,
  error?: string
): JobSnapshot => {
  const clone = cloneSnapshot(snapshot);
  clone.status = status;
  clone.updatedAt = new Date().toISOString();
  if (error !== undefined) {
    clone.error = error;
  }
  return clone;
};

export const withLog = (
  snapshot: JobSnapshot,
  stage: PipelineStage | "system",
  message: string
): JobSnapshot => {
  const clone = cloneSnapshot(snapshot);
  clone.logs = trimLogs([
    ...clone.logs,
    {at: new Date().toISOString(), stage, message}
  ]);
  clone.updatedAt = new Date().toISOString();
  return clone;
};

export const withArtifacts = (
  snapshot: JobSnapshot,
  artifacts: JobSnapshot["artifacts"]
): JobSnapshot => {
  const clone = cloneSnapshot(snapshot);
  clone.artifacts = {...clone.artifacts, ...artifacts};
  clone.updatedAt = new Date().toISOString();
  return clone;
};

// ── Stage classifier (maps progress strings back to stage) ─

/**
 * The existing producer.ts sends free-form Chinese progress strings via
 * onProgress callbacks. We classify each string back to a stage so the
 * Command Center can light up the right node.
 */
export const classifyProgressMessage = (message: string): PipelineStage => {
  const m = message.toLowerCase();
  if (/脚本|文案|plan|script|大纲/.test(message)) return "script";
  if (/配音|voiceover|台词/.test(message)) return "voiceover";
  if (/图片|图像|image|seedream|nano banana|封面/.test(message)) return "images";
  if (/tts|配音音频|音频|语音/.test(message)) return "tts";
  if (/渲染|合成|remotion|render|成片/.test(message)) return "render";
  if (/复核|审核|review|批注/.test(message)) return "review";
  if (m.includes("trace") || m.includes("checkpoint")) return "script";
  return "script";
};

// ── Disk persistence (atomic write) ────────────────────────

const atomicWriteJson = (filePath: string, data: unknown): void => {
  const dir = path.dirname(filePath);
  if (!existsSync(dir)) {
    mkdirSync(dir, {recursive: true});
  }
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
  renameSync(tmpPath, filePath);
};

export const persistJobSnapshot = (snapshot: JobSnapshot): void => {
  try {
    ensureJobsDir();
    atomicWriteJson(jobStateFile(snapshot.id), snapshot);
  } catch {
    // best-effort; avoid breaking the pipeline because of a disk hiccup
  }
};

export const loadJobSnapshot = (id: string): JobSnapshot | undefined => {
  try {
    const filePath = jobStateFile(id);
    if (!existsSync(filePath)) return undefined;
    const raw = readFileSync(filePath, "utf8");
    return JSON.parse(raw) as JobSnapshot;
  } catch {
    return undefined;
  }
};

/**
 * Fix #3: Delete the per-job state directory from disk. Pair this with the
 * ui-server DELETE /api/jobs handler so a deleted job does NOT resurrect
 * after restart via restoreJobs() + reconcileInterruptedJobs().
 *
 * Best-effort — never throws. Returns true if anything was actually removed.
 */
export const deleteJobSnapshot = (id: string): boolean => {
  try {
    const dir = jobDir(id);
    if (!existsSync(dir)) return false;
    rmSync(dir, {recursive: true, force: true});
    return true;
  } catch {
    return false;
  }
};

export const listPersistedJobs = async (): Promise<JobSnapshot[]> => {
  ensureJobsDir();
  let entries: string[];
  try {
    entries = await readdir(JOBS_DIR);
  } catch {
    return [];
  }

  const snapshots: JobSnapshot[] = [];
  for (const entry of entries) {
    const stateFile = path.join(JOBS_DIR, entry, "state.json");
    if (!existsSync(stateFile)) continue;
    try {
      const raw = readFileSync(stateFile, "utf8");
      snapshots.push(JSON.parse(raw) as JobSnapshot);
    } catch {
      // skip corrupted entries
    }
  }
  return snapshots.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
};

// ── Mark running jobs as interrupted on server boot ────────

/**
 * Any job that was `running` or `queued` when the server died cannot be
 * resumed automatically — we mark them as `failed` with a clear reason
 * so the UI can offer a resume/retry button. This prevents orphan
 * "running" rows from confusing the operator.
 */
export const reconcileInterruptedJobs = async (): Promise<JobSnapshot[]> => {
  const snapshots = await listPersistedJobs();
  const reconciled: JobSnapshot[] = [];

  for (const snap of snapshots) {
    if (snap.status !== "running" && snap.status !== "queued") {
      reconciled.push(snap);
      continue;
    }

    const next = withStatus(
      withLog(snap, "system", "服务器重启时任务中断，已标记为失败。使用「重跑」可从断点恢复。"),
      "failed",
      "服务器重启中断。"
    );

    for (const stage of PIPELINE_STAGES) {
      if (next.stages[stage].state === "running") {
        next.stages[stage] = {
          ...next.stages[stage],
          state: "failed",
          finishedAt: new Date().toISOString(),
          error: "中断"
        };
      }
    }

    persistJobSnapshot(next);
    reconciled.push(next);
  }

  return reconciled;
};

// ── Derived summaries for the Command Center header ───────

export type JobSummaryTotals = {
  running: number;
  blocked: number;
  succeeded: number;
  failed: number;
  today: number;
};

export const summarize = (snapshots: JobSnapshot[]): JobSummaryTotals => {
  const todayIso = new Date().toISOString().slice(0, 10);
  const totals: JobSummaryTotals = {
    running: 0,
    blocked: 0,
    succeeded: 0,
    failed: 0,
    today: 0
  };
  for (const snap of snapshots) {
    if (snap.status === "running" || snap.status === "queued") totals.running += 1;
    if (snap.status === "review_ready" || snap.status === "plan_ready") totals.blocked += 1;
    if (snap.status === "succeeded") totals.succeeded += 1;
    if (snap.status === "failed") totals.failed += 1;
    if (snap.createdAt.startsWith(todayIso)) totals.today += 1;
  }
  return totals;
};
