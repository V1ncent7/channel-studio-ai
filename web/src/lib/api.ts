/**
 * API client — thin typed wrappers over the backend REST routes.
 *
 * Why this exists:
 *   1. Single source of truth for endpoint paths. If the backend
 *      renames `/api/schedule` to `/api/v2/schedule`, exactly ONE file
 *      changes here. No "find all callsites" treasure hunt.
 *   2. Typed wire shapes. Callers receive `ScheduleResponse` /
 *      `JobsResponse` / `DomainsResponse`, not `unknown`. The
 *      narrowing happens at the network boundary.
 *   3. Consistent error surface. Every failure flows through the
 *      same `ApiError` type so retry logic / toast wiring is uniform.
 *
 * Day-1 scope: read-only fetchers + the boot orchestrator
 * `fetchInitialData`. POST routes (create job, approve, reject,
 * publish) land in day-3 alongside the action UI.
 *
 * Why immutable response handling:
 *   We `await r.json()` and pass it straight to the store's
 *   `replaceX(...)` helper. The store treats the array as readonly
 *   from that point. Components NEVER mutate response data — they
 *   read fields directly from the store and emit actions back through
 *   the action API (day-3).
 */

import {$domainCatalog} from "../store/domain";
import {replaceEntries} from "../store/entries";
import {replaceJobs} from "../store/jobs";
import {replaceTopics} from "../store/topics";
import type {
  ClientJob,
  DomainsResponse,
  JobsResponse,
  ScheduleResponse
} from "../types/api";
import type {DomainId} from "../types/index";

/**
 * Error thrown by the api wrappers when an HTTP call doesn't return
 * 2xx OR returns invalid JSON. Components can `instanceof ApiError` to
 * decide between a retry-toast and a log-only path.
 */
export class ApiError extends Error {
  override readonly name = "ApiError";
  /**
   * Optional structured error code from the backend response body. Used
   * by Compose to differentiate the `__all__` read-only block (`code:
   * "READONLY_OVERVIEW"`) from a generic 400. Null when the response was
   * not JSON or didn't carry a `code` field.
   */
  constructor(
    message: string,
    public readonly status: number,
    public readonly url: string,
    public readonly code: string | null = null
  ) {
    super(message);
  }
}

/**
 * Common JSON-fetch helper. Centralises:
 *   - HTTP status check (throws ApiError on non-2xx).
 *   - JSON parse with explicit failure mode.
 *   - Same-origin credentials (the SPA + API share an origin in
 *     localhost:3210; Vite dev proxies preserve credentials).
 */
const fetchJson = async <T>(path: string, init?: RequestInit): Promise<T> => {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        ...(init?.headers ?? {})
      }
    });
  } catch (cause) {
    // Network-level failure (DNS, offline, CORS preflight). Surface
    // the same ApiError shape so callers don't branch.
    const message = cause instanceof Error ? cause.message : "网络请求失败";
    throw new ApiError(message, 0, path);
  }
  if (!response.ok) {
    // Try to extract `{error, code}` from the backend body so callers
    // can distinguish READONLY_OVERVIEW from other 400s. We tolerate a
    // non-JSON body (e.g. a 502 from the dev proxy) by falling back to
    // the HTTP status text.
    let bodyMessage: string | null = null;
    let bodyCode: string | null = null;
    try {
      const cloned = response.clone();
      const parsed = (await cloned.json()) as {error?: unknown; code?: unknown};
      if (typeof parsed?.error === "string") bodyMessage = parsed.error;
      if (typeof parsed?.code === "string") bodyCode = parsed.code;
    } catch {
      // Non-JSON body — fall through.
    }
    throw new ApiError(
      bodyMessage ?? `HTTP ${response.status} ${response.statusText}`,
      response.status,
      path,
      bodyCode
    );
  }
  try {
    return (await response.json()) as T;
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "返回值非合法 JSON";
    throw new ApiError(message, response.status, path);
  }
};

/**
 * Build a query string from a record. Empty / null / undefined values
 * are skipped so `{domainId: undefined}` doesn't emit `?domainId=`.
 */
const qs = (params: Record<string, string | undefined | null>): string => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    search.set(key, value);
  }
  const str = search.toString();
  return str ? `?${str}` : "";
};

/**
 * Public API surface — every backend route the SPA reads. Day-3 will
 * extend this with POST helpers (createJob, approve, reject, publish).
 */
/**
 * Backend response for `POST /api/jobs`. Mirrors the ui-server.ts handler
 * (lines ~1289-1417): on success returns 202 with `{job, domainInference,
 * domainMismatch}`; on `__all__` rejects with 400 + `code:
 * "READONLY_OVERVIEW"`; on the 3-job concurrent cap rejects with 409.
 *
 * `domainInference.used` is the domain id the backend actually filed the
 * job under (after inference / explicit override). `domainMismatch` is
 * present when the inference engine disagreed strongly with the explicit
 * domainId — Compose surfaces this as a soft warn toast.
 */
export interface PostJobRequest {
  idea: string;
  /** Active domain — server requires a concrete domain (not `__all__`). */
  domainId: DomainId | undefined;
  /** Optional: when called from a "promote topic" flow, consumes the topic. */
  consumeTopicId?: string;
}

export interface PostJobResponse {
  job: ClientJob;
  domainInference?: {
    used: string;
    confidence?: number;
    reason?: string;
  };
  domainMismatch?: {
    suggested: string;
    confidence?: number;
  } | null;
}

/**
 * Backend response for `POST /api/topics/suggest-ai`. The handler
 * generates `limit` topics for `domainId` using either the LLM
 * (`mode: "llm"`) or rule-based (`mode: "rule"`) topic suggester, then
 * pushes them straight into the topic queue. The kanban surfaces them
 * via the next `/api/schedule` poll or the `topic.added` SSE.
 */
export interface PostSuggestAiResponse {
  created: number;
  count: number;
  mode: "llm" | "rule";
  domainId: string;
  /** Set when the LLM path failed and we fell back to rule-based. */
  fallbackReason?: string;
  /** Set when the request was skipped (e.g. capability gate failed). */
  skipReason?: string;
}

export const api = {
  fetchSchedule: (domainId: string): Promise<ScheduleResponse> =>
    fetchJson<ScheduleResponse>(`/api/schedule${qs({domainId})}`),
  fetchJobs: (domainId: string): Promise<JobsResponse> =>
    fetchJson<JobsResponse>(`/api/jobs${qs({domainId})}`),
  fetchDomains: (): Promise<DomainsResponse> =>
    fetchJson<DomainsResponse>("/api/domains"),

  /**
   * Submit a new generation job. Throws `ApiError` with `code ===
   * "READONLY_OVERVIEW"` when called while the active domain is `__all__`
   * (Compose blocks this client-side, but the backend defends in depth).
   *
   * Throws `ApiError` with `status === 409` when the 3-job concurrent
   * cap is hit. Compose translates that into an info-toast asking the
   * user to wait.
   */
  postJob: (payload: PostJobRequest): Promise<PostJobResponse> =>
    fetchJson<PostJobResponse>("/api/jobs", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify(payload)
    }),

  /**
   * Trigger an AI topic-suggestion run for the given domain. Optional
   * `mode` overrides the default "llm" path; `limit` clamps to [1, 20]
   * server-side. Returns the count of topics actually created.
   *
   * Compose's ✨ button is gated on the active domain's
   * `capabilities.aiTopicSuggestion` flag — the server also rejects
   * Tier-2 domains so the gate is defence in depth.
   */
  postSuggestAi: (
    domainId: DomainId,
    opts: {limit?: number; mode?: "llm" | "rule"} = {}
  ): Promise<PostSuggestAiResponse> =>
    fetchJson<PostSuggestAiResponse>("/api/topics/suggest-ai", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({domainId, ...opts})
    })
};

/**
 * Boot orchestrator. Fetches the three read-only datasets the kanban
 * needs to render its first frame, then writes them into the matching
 * stores. Returns once every store is populated.
 *
 * Why parallel `Promise.all`:
 *   The three endpoints are independent — no waterfall. Sequential
 *   would add ~150ms on cold cache (3× round-trip). Parallel pays
 *   one round-trip's worth.
 *
 * Domain catalog is loaded ALWAYS — even if the schedule/jobs fetch
 * fails (which would happen on a brand-new install with no rows yet),
 * the topbar's domain selector still needs the list to render.
 *
 * Errors are NOT silenced. Callers wrap in try/catch and decide
 * (toast? retry? give up?). Day-3 boot sequence wraps with retry-once
 * + persistent error toast.
 */
export const fetchInitialData = async (domainId: string): Promise<void> => {
  const [domains, schedule, jobs] = await Promise.all([
    api.fetchDomains(),
    api.fetchSchedule(domainId),
    api.fetchJobs(domainId)
  ]);

  // Domain catalog → keyed map for O(1) lookup.
  const catalog: Record<string, (typeof domains.domains)[number]> = {};
  for (const d of domains.domains) {
    catalog[d.id] = d;
  }
  $domainCatalog.set(catalog);

  replaceTopics(schedule.topics);
  replaceEntries(schedule.entries);
  replaceJobs(jobs.jobs);
};
