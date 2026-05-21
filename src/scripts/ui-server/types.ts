/**
 * ui-server.ts — shared types.
 *
 * Extracted so the main 3000-line ui-server.ts can start shedding weight.
 * These types describe the wire-format payloads the UI sends and the
 * in-memory job record the server tracks. They are pure types — no
 * runtime behaviour lives here.
 *
 * Keep this file MIME-neutral: no imports from Node built-ins, no
 * imports from lib/*. It should be the lowest-coupled piece of the
 * ui-server module so we can freely move things in and out.
 */

import type {DraftVideoResult, ScenePatch} from "../../lib/producer";
import type {TraceWriter} from "../../lib/trace";
import type {ScriptQualityMode} from "../../lib/openai";
import type {JobSnapshot} from "../../lib/job-state";
import type {ErrorCode} from "../../lib/error-codes";
import type {RenderFormat, VisualStyle} from "../../types";

export type CreateJobPayload = {
  idea: string;
  format?: RenderFormat;
  qualityMode?: ScriptQualityMode;
  generateAssets?: boolean;
  enableVideo?: boolean;
  videoSceneLimit?: number;
  outputName?: string;
  voicePresetId?: string;
  contentPresetId?: string;
  topicTemplateId?: string;
  presenterPresetId?: string;
  visualStyle?: VisualStyle;
  /** Channel Studio — target domain for this job. When set, overrides
   *  content/topic/presenter defaults with the domain's own picks and runs
   *  the domain's compliance profile on the generated plan. Defaults to
   *  senior-life for backward compatibility. */
  domainId?: string;
  /** If set, the matching topic row is marked consumed atomically after the job record is created. */
  consumeTopicId?: string;
  /** If set, reuse this existing ScheduleEntry instead of creating a new topic+entry. */
  existingEntryId?: string;
  /** Future-dated schedule time for the auto-created entry (A6). Defaults to now. */
  scheduledAt?: string;
};

export type BatchJobPayload = {
  ideas: string[];
  format?: RenderFormat;
  qualityMode?: ScriptQualityMode;
  generateAssets?: boolean;
  voicePresetId?: string;
  contentPresetId?: string;
  topicTemplateId?: string;
  presenterPresetId?: string;
  visualStyle?: VisualStyle;
  domainId?: string;
};

export type ScenePatchPayload = ScenePatch;

export type JobStatus =
  | "queued"
  | "running"
  | "plan_ready"
  | "review_ready"
  | "succeeded"
  | "failed"
  | "cancelled";

export type JobLog = {
  at: string;
  message: string;
};

export type JobRecord = {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: JobStatus;
  request: Required<Omit<CreateJobPayload, "outputName" | "visualStyle" | "consumeTopicId" | "existingEntryId" | "scheduledAt" | "domainId">> & {
    outputName: string;
    visualStyle?: VisualStyle;
    domainId: string;
  };
  logs: JobLog[];
  error?: string;
  /** BP-5 急救 sprint — taxonomy code for the most recent failure. The
   *  raw `error` string remains for diagnostics; this code is what the UI
   *  switches on to render an actionable Chinese hint. */
  errorCode?: ErrorCode;
  /** BP-5 — operator-facing Chinese sentence with a next-action.
   *  Derived from `errorCode` via `error-codes.ts:classifyError`. */
  errorHint?: string;
  result?: DraftVideoResult;
  trace?: TraceWriter;
  abortController?: AbortController;
  /** Structured state-machine snapshot, persisted to disk per job. */
  snapshot: JobSnapshot;
  /** A4: linked ScheduleEntry id for state mirroring (null when repo unavailable). */
  entryId?: string;
};

/** On-disk shape of a persisted job — identical to JobRecord minus the
 *  non-serializable trace + abort handles. */
export type PersistedJob = Omit<JobRecord, "trace"> & {trace?: undefined};
