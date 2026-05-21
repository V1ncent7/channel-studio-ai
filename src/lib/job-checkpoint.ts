/**
 * BP-1 完整修复 — Per-job checkpoint persistence for restart resume.
 *
 * When the ui-server pipeline crosses a milestone (plan_done /
 * assets_done / render_done) we write a JSON file under
 * `out/job-state/<jobId>-checkpoint.json` snapshotting the latest
 * `DraftVideoResult`. On server restart, `reconcileAndBackfill` reads
 * these and resumes the next stage instead of forcing the operator to
 * re-run from scratch.
 *
 * Design constraints:
 *   • Atomic write — tmp file + rename so a crash in the middle of a
 *     write never leaves a partial checkpoint on disk.
 *   • Path safety — `jobId` is white-listed against `/^[A-Za-z0-9_-]+$/`
 *     so a malicious value can't traverse the filesystem via "..".
 *   • Best-effort — disk hiccups MUST NOT break the pipeline; all
 *     errors are swallowed with a warning.
 *   • Cleanup — `render_done` checkpoints get deleted right after the
 *     terminal state is committed so the directory doesn't grow.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import type {DraftVideoResult} from "./producer";

// ── Types ───────────────────────────────────────────────────

export type Milestone = "plan_done" | "assets_done" | "render_done";

export interface JobCheckpoint {
  jobId: string;
  milestone: Milestone;
  /** ISO timestamp when the checkpoint was written. */
  ts: string;
  /** Frozen snapshot of `job.result` at the moment of the milestone. */
  result: DraftVideoResult;
  /** Used to derive the output mp4 path when resuming the render stage. */
  outputName: string;
  /** Optional — the domain id picked for the job (so the resumed
   *  pipeline can re-resolve domain assets if it ever needs to). */
  domainId?: string;
}

// ── Storage paths ──────────────────────────────────────────

const CHECKPOINT_SUFFIX = "-checkpoint.json";
const SAFE_JOB_ID = /^[A-Za-z0-9_-]+$/;

/**
 * Resolved at call-time, not import-time, so tests that swap cwd
 * (via `process.chdir`) get the right directory. Production callers
 * always launch the ui-server from the repo root so the result is
 * stable.
 */
const checkpointDir = (): string => path.resolve("out", "job-state");

const ensureDir = (): void => {
  const dir = checkpointDir();
  if (!existsSync(dir)) {
    mkdirSync(dir, {recursive: true});
  }
};

/**
 * Reject anything other than the simple alphanumeric / dash / underscore
 * pattern. This blocks ".." path traversal, absolute paths, and any
 * filesystem-meta character. Throws so the caller fails loudly — a
 * silent skip would mask a programming error.
 */
const assertSafeJobId = (jobId: string): void => {
  if (!jobId || typeof jobId !== "string" || !SAFE_JOB_ID.test(jobId)) {
    throw new Error(
      `[job-checkpoint] unsafe jobId rejected: ${JSON.stringify(jobId)}`
    );
  }
};

const checkpointPath = (jobId: string): string => {
  assertSafeJobId(jobId);
  return path.join(checkpointDir(), `${jobId}${CHECKPOINT_SUFFIX}`);
};

// ── Atomic write ───────────────────────────────────────────

/**
 * Atomic JSON write: serialise → write to `.tmp-<pid>-<ts>` → rename
 * over the target. If the write step throws, no rename happens and the
 * original (or nothing) is left untouched.
 */
const atomicWriteJson = (filePath: string, data: unknown): void => {
  ensureDir();
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
  renameSync(tmpPath, filePath);
};

// ── Public API ─────────────────────────────────────────────

/**
 * Persist a checkpoint for `cp.jobId`. Best-effort: a disk error is
 * logged and swallowed so the pipeline can keep going (the worst case
 * is the operator loses resume on the *next* restart, not the current
 * run).
 */
export const writeCheckpoint = async (cp: JobCheckpoint): Promise<void> => {
  try {
    assertSafeJobId(cp.jobId);
    atomicWriteJson(checkpointPath(cp.jobId), cp);
  } catch (err) {
    console.warn(
      "[job-checkpoint] writeCheckpoint failed (non-fatal):",
      err instanceof Error ? err.message : err
    );
  }
};

/**
 * Read the checkpoint for `jobId`, or null if no file exists / parse
 * fails. Never throws.
 */
export const readCheckpoint = (jobId: string): JobCheckpoint | null => {
  try {
    const p = checkpointPath(jobId);
    if (!existsSync(p)) return null;
    const raw = readFileSync(p, "utf8");
    return JSON.parse(raw) as JobCheckpoint;
  } catch (err) {
    console.warn(
      "[job-checkpoint] readCheckpoint failed (non-fatal):",
      err instanceof Error ? err.message : err
    );
    return null;
  }
};

/** Best-effort delete; silent no-op when the file is missing. */
export const deleteCheckpoint = (jobId: string): void => {
  try {
    const p = checkpointPath(jobId);
    if (existsSync(p)) {
      unlinkSync(p);
    }
  } catch (err) {
    console.warn(
      "[job-checkpoint] deleteCheckpoint failed (non-fatal):",
      err instanceof Error ? err.message : err
    );
  }
};

/**
 * Enumerate every valid checkpoint on disk. Skips corrupted JSON
 * silently — those entries are effectively unrecoverable. Sorted by
 * `ts` descending so the freshest checkpoint comes first.
 */
export const listCheckpoints = (): JobCheckpoint[] => {
  try {
    ensureDir();
    const dir = checkpointDir();
    const entries = readdirSync(dir);
    const out: JobCheckpoint[] = [];
    for (const name of entries) {
      if (!name.endsWith(CHECKPOINT_SUFFIX)) continue;
      try {
        const raw = readFileSync(path.join(dir, name), "utf8");
        out.push(JSON.parse(raw) as JobCheckpoint);
      } catch {
        // skip corrupted entries
      }
    }
    return out.sort((a, b) => (b.ts ?? "").localeCompare(a.ts ?? ""));
  } catch (err) {
    console.warn(
      "[job-checkpoint] listCheckpoints failed (non-fatal):",
      err instanceof Error ? err.message : err
    );
    return [];
  }
};
