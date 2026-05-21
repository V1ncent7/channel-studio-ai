/**
 * Front-end view of the backend HTTP/SSE API contracts.
 *
 * Why these types live in `web/src/types/api.ts` instead of being
 * imported from `src/...`:
 *   1. Bundle hygiene. Importing from the backend tree would pull
 *      `JobRecord` (which transitively touches Node-only types like
 *      `AbortController` field shapes) into the client bundle. Those
 *      types break Vite's tree-shake heuristics and bloat `app.js`.
 *   2. Wire-shape, not implementation-shape. The SPA only ever sees the
 *      JSON the server SERIALISES — never the live `JobRecord` with its
 *      `trace` / `abortController` properties stripped by `toClientJob`.
 *      Modelling the wire shape directly lets us narrow each field to
 *      what we actually need (e.g. `unknown`-typed `result` because we
 *      only deep-read it in the drawer, not in the kanban hot path).
 *   3. Decoupling. If backend renames a field (`runId` → `jobId`), TS
 *      will scream at the wire layer ONLY, and we can add an adapter
 *      instead of cascading the rename through every component.
 *
 * The shapes here are deliberately permissive (`unknown` for nested
 * objects we don't need to traverse client-side). Day-2 will narrow
 * them as KanCard / SplitDrawer pull specific fields.
 */

import type {DomainId, StateId} from "./index";

/**
 * A topic in the hot pool. Mirrors `Topic` from
 * `src/lib/schedule/schedule-repo.ts` — fields the kanban actually
 * reads (priority + createdAt for sort, metadata for domain resolution).
 */
export interface ClientTopic {
  id: string;
  title: string;
  priority: number;
  consumed: boolean;
  createdAt: string;
  /** Full Topic.metadata bag — typed loose; we only inspect domainId. */
  metadata?: Record<string, unknown> | null;
}

/**
 * A schedule entry — one row in the schedule_entries SQLite table,
 * post-`toClientJob`-style serialisation. `status` drives the kanban
 * column mapping in `column-logic.ts` (was `dashboard.js` ENTRY_COL).
 */
export interface ClientEntry {
  id: string;
  topicId: string;
  status: ClientEntryStatus;
  /** ISO-8601. Used by sort + kan-card subtitle. */
  scheduledAt?: string | null;
  /** ISO-8601. Sort fallback when scheduledAt is null. */
  updatedAt: string;
  /** Linked job id — null for unrun entries (pool / scheduled). */
  runId?: string | null;
  /** Optional metadata bag — domainId may live here for legacy rows. */
  metadata?: Record<string, unknown> | null;
}

/**
 * Entry status enum. Distinct from `StateId` because the BACKEND
 * schedule-entry status set is a strict subset (no `running` /
 * `succeeded` — those live on jobs). Keeping it separate here means
 * the column-mapping table only handles real entry states.
 */
export type ClientEntryStatus =
  | "pending"
  | "generating"
  | "ready"
  | "scheduled"
  | "publishing"
  | "published"
  | "failed";

/**
 * A job — output of `toClientJob` in `src/scripts/ui-server.ts`.
 *
 * Field names match the wire JSON. We type `result` as `unknown` here
 * because the kanban only checks `result?.manifestPath` for the
 * has-real-bundle heuristic; the SplitDrawer (day-3) will narrow it
 * with a separate type.
 */
export interface ClientJob {
  id: string;
  status: ClientJobStatus;
  /** ISO-8601. */
  createdAt: string;
  /** ISO-8601. May lag createdAt. */
  updatedAt: string;
  /** Job request payload — domainId lives here when set explicitly. */
  request: ClientJobRequest;
  /** Pipeline result — present once the job clears `running`. */
  result?: ClientJobResult | null;
  /** Mid-flight stage snapshot mirrored from `JobRecord.snapshot`. */
  snapshot?: unknown;
  /** Free-form error message when status === "failed". */
  errorMessage?: string | null;
}

/**
 * The `JobStatus` enum from `src/scripts/ui-server.ts`. This is wider
 * than `ClientEntryStatus` because jobs have explicit lifecycle stages
 * (queued → running → review_ready → succeeded). The column-mapping
 * table in `column-logic.ts` collapses them into the 5 visible columns.
 */
export type ClientJobStatus =
  | "queued"
  | "running"
  | "plan_ready"
  | "review_ready"
  | "succeeded"
  | "failed"
  | "cancelled";

export interface ClientJobRequest {
  topic?: string;
  domainId?: DomainId | string;
  /** Other fields not consumed by the kanban. */
  [k: string]: unknown;
}

export interface ClientJobResult {
  /** Path to the publish manifest — used by `hasRealBundle` heuristic. */
  manifestPath?: string;
  manifestUrl?: string;
  planPath?: string;
  planUrl?: string;
  videoPath?: string;
  videoUrl?: string;
  /** Anything else the drawer reads. */
  [k: string]: unknown;
}

/**
 * Domain catalog row — output of `GET /api/domains`. Subset of
 * `DomainProfile` exposed to the UI. `capabilities` drives Compose
 * placeholders + the AI-suggest button visibility.
 */
export interface ClientDomainInfo {
  id: DomainId | string;
  label: string;
  englishLabel?: string;
  description?: string;
  topicTemplateCount: number;
  safeTopicCount: number;
  blockedTopicCount: number;
  complianceRuleCount: number;
  hashtagExamples?: readonly string[];
  defaultTopicTemplateId?: string;
  capabilities: {
    redoFromData: boolean;
    hasAnalyticsDashboard: boolean;
    aiTopicSuggestion: boolean;
    llmTopicClassifier: boolean;
    /** BP-12 M3+ rollout (产品决定 ③): published sample count for the
     *  growth-path chip. Optional on the wire — backend may omit if the
     *  domain hasn't been audited yet. */
    publishedSampleCount?: number;
    /** BP-12: enum derived from publishedSampleCount thresholds.
     *  "cold-start" 0-9 / "warming-up" 10-29 / "production" 30+. */
    growthTier?: "cold-start" | "warming-up" | "production";
  };
}

/**
 * Pipeline-wide totals — output of `GET /api/jobs/stats` (and the
 * `stats` SSE event). Counts are kanban-column oriented; the topbar
 * sticky-counts component reads `pool/generating/review` from here.
 */
export interface ClientStatsTotals {
  pool: number;
  generating: number;
  review: number;
  queue: number;
  failed: number;
  /** Optional totals the topbar might surface later. */
  total?: number;
}

// ── HTTP response envelopes ─────────────────────────────────

export interface ScheduleResponse {
  entries: ClientEntry[];
  topics: ClientTopic[];
  domainId?: string | null;
}

export interface JobsResponse {
  jobs: ClientJob[];
  domainId?: string | null;
}

export interface DomainsResponse {
  domains: ClientDomainInfo[];
}

// ── SSE envelopes ───────────────────────────────────────────

/**
 * Wire shape of the events the backend emits via `/api/events`.
 *
 * Maps 1:1 to `BusEvent` in `src/lib/event-bus.ts`. We re-declare the
 * union here (instead of importing) for the same bundle-hygiene
 * reasons spelled out at the top of this file.
 *
 * Note that the backend emits `job.stage` (per-stage transitions),
 * NOT a generic `job.update`. SseBus DOES support `job.update` via a
 * client-side merge path so future backend additions are forward
 * compatible — but no current emitter writes that envelope.
 */
export type SseEnvelope =
  | {type: "job.snapshot"; job: ClientJob}
  | {
      type: "job.stage";
      jobId: string;
      stage: string;
      state: string;
      message?: string;
    }
  | {
      type: "job.update";
      jobId: string;
      patch: Partial<ClientJob>;
    }
  | {
      type: "job.log";
      jobId: string;
      stage: string;
      at: string;
      message: string;
    }
  | {type: "job.removed"; jobId: string}
  | {type: "stats"; totals: ClientStatsTotals}
  | {type: "heartbeat"; at: string}
  | {
      type: "job.compliance";
      jobId: string;
      payload: ClientCompliancePayload;
    };

export interface ClientCompliancePayload {
  softenCount: number;
  blockCount: number;
  warnCount: number;
  driftCount: number;
  /** Full ComplianceDelta array — narrow type lives in the drawer. */
  deltas: ReadonlyArray<unknown>;
}

/**
 * SSE connection state, surfaced via `$sseState`. The topbar dot reads
 * this directly to drive its colour. `reconnecting` is distinct from
 * `closed` because the latter implies "we gave up" while reconnecting
 * is the visible "trying again, hold on" state.
 */
export type SseConnectionState =
  | "connecting"
  | "open"
  | "closed"
  | "reconnecting";

// Re-export ergonomic aliases so callsites can `import { StateId }
// from "../types/api"` without juggling two files.
export type {DomainId, StateId};
