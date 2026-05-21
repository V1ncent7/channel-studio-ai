/**
 * Kanban column derivation — the pure function that turns
 * (entries, jobs, topics, activeDomainId) into the 5-column view the
 * renderer paints.
 *
 * Ported from `web/dashboard.js columnItems()` to TypeScript. The
 * behaviour is intentionally identical — every dedup heuristic, every
 * "force show job because entry is hidden" branch, every demote-on-no-bundle
 * rule. Day-2 will diff against the legacy fixture to verify.
 *
 * Why this is a pure function (not an inline subscriber):
 *   1. Trivially testable — feed three plain objects, assert the
 *      shape. No DOM, no SSE, no fetch.
 *   2. Computed-friendly — `nanostores.computed` re-runs whenever any
 *      input atom changes, and only re-runs when it has to (referential
 *      equality on inputs).
 *   3. Cross-domain comparison — we can run the same fn over a
 *      __all__-merged input set and over per-domain inputs without
 *      special-casing the renderer.
 */

import {computed} from "nanostores";

import type {ClientEntry, ClientJob, ClientTopic, DomainId} from "../types/api";
import type {ColumnSnapshot, ColumnTotals} from "../types/columns";

import {$activeDomain} from "./domain";
import {$entries} from "./entries";
import {$jobs} from "./jobs";
import {$topics} from "./topics";

/** Empty snapshot — used as the starting accumulator and as the public
 *  empty value (e.g. before the first fetch lands). */
export const EMPTY_COLUMN_SNAPSHOT: ColumnSnapshot = {
  pool: [],
  generating: [],
  review: [],
  queue: [],
  failed: []
};

/**
 * Entry status → column key. Same table as `dashboard.js ENTRY_COL`.
 * `failed` gets its own column so 异常 doesn't pollute 发布排期.
 */
const ENTRY_COL: Record<string, keyof ColumnSnapshot> = {
  pending: "generating",
  generating: "generating",
  ready: "review",
  scheduled: "queue",
  publishing: "queue",
  published: "queue",
  failed: "failed"
};

/**
 * Job status → column key. Same table as `dashboard.js JOB_COL`.
 * `succeeded` lands in `review` because review-but-not-yet-published
 * jobs surface their "渲染成片" / "审核" affordance there.
 */
const JOB_COL: Record<string, keyof ColumnSnapshot> = {
  queued: "generating",
  running: "generating",
  plan_ready: "generating",
  review_ready: "review",
  succeeded: "review",
  failed: "failed",
  cancelled: "failed"
};

/** "Passive" entry statuses — the user has nothing to click here. */
const ENTRY_PASSIVE = new Set<string>(["pending", "generating"]);
/** Job statuses that DO need a human click to advance. */
const JOB_ACTIONABLE = new Set<string>(["review_ready", "plan_ready"]);

/**
 * Domain resolution — replicates the precedence rules from
 * `/api/schedule` and `/api/jobs` so the client can re-filter without
 * a server round-trip when the active domain changes.
 *
 * Precedence:
 *   1. Explicit `topic.metadata.domainId`.
 *   2. Linked job's `request.domainId`.
 *   3. Fallback to `senior-life`.
 *
 * Note: `__all__` short-circuits (no filtering) at the buildColumns
 * call site, not here.
 */
const resolveTopicDomain = (t: ClientTopic): string => {
  const md = t.metadata as Record<string, unknown> | null | undefined;
  return typeof md?.domainId === "string" ? md.domainId : "senior-life";
};

const resolveEntryDomain = (
  e: ClientEntry,
  topicDomainById: Map<string, string>,
  jobsById: Map<string, ClientJob>
): string => {
  const fromTopic = topicDomainById.get(e.topicId);
  if (fromTopic) return fromTopic;
  if (e.runId) {
    const job = jobsById.get(e.runId);
    const fromJob = job?.request?.domainId;
    if (typeof fromJob === "string") return fromJob;
  }
  return "senior-life";
};

const resolveJobDomain = (
  j: ClientJob,
  entryTopicByRunId: Map<string, string>,
  topicDomainById: Map<string, string>
): string => {
  const linkedTopicId = entryTopicByRunId.get(j.id);
  const fromTopic = linkedTopicId ? topicDomainById.get(linkedTopicId) : undefined;
  if (fromTopic) return fromTopic;
  const fromReq = j.request?.domainId;
  return typeof fromReq === "string" ? fromReq : "senior-life";
};

/**
 * `result.manifestPath` ending in `/manifest.json` ⇒ "real publish
 * bundle". Legacy jobs whose result.manifestPath points at
 * `assets.json` are draft snapshots and can't be published — the
 * column rules demote them so they don't pretend to be actionable.
 */
const hasRealBundle = (j: ClientJob): boolean => {
  const p = j.result?.manifestPath;
  return typeof p === "string" && p.endsWith("/manifest.json");
};

/**
 * Pure column builder. Given the raw stores + active domain, return a
 * `ColumnSnapshot` ready to render. Sort orders match dashboard.js:
 *   - topics: priority desc, then createdAt desc
 *   - entries: scheduledAt asc (fallback updatedAt) — earliest first
 *   - jobs: createdAt desc — newest first
 *
 * `__all__` skips domain filtering entirely. Otherwise an item must
 * resolve to the active domain via the precedence rules above.
 */
export const buildColumns = (
  topics: Record<string, ClientTopic>,
  entries: Record<string, ClientEntry>,
  jobs: Record<string, ClientJob>,
  activeDomainId: DomainId | string
): ColumnSnapshot => {
  // Pre-build lookup tables once — used by all three resolver
  // functions and by the cross-card dedup pass below.
  const topicList = Object.values(topics);
  const entryList = Object.values(entries);
  const jobList = Object.values(jobs);

  const topicDomainById = new Map<string, string>();
  for (const t of topicList) {
    const md = t.metadata as Record<string, unknown> | null | undefined;
    if (typeof md?.domainId === "string") {
      topicDomainById.set(t.id, md.domainId);
    }
  }
  const jobsById = new Map(jobList.map((j) => [j.id, j]));
  const entryTopicByRunId = new Map<string, string>();
  for (const e of entryList) {
    if (e.runId) entryTopicByRunId.set(e.runId, e.topicId);
  }

  const matchesDomain = (resolved: string): boolean =>
    activeDomainId === "__all__" || resolved === activeDomainId;

  const cols: ColumnSnapshot = {
    pool: [],
    generating: [],
    review: [],
    queue: [],
    failed: []
  };

  // ── Pool: un-consumed topics, sorted by priority desc + createdAt desc.
  const filteredTopics = topicList
    .filter((t) => !t.consumed)
    .filter((t) => matchesDomain(resolveTopicDomain(t)))
    .sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return b.createdAt.localeCompare(a.createdAt);
    });
  for (const t of filteredTopics) {
    cols.pool.push({kind: "topic", data: t, domainId: resolveTopicDomain(t)});
  }

  // ── Entries: sort by scheduledAt asc (updatedAt fallback).
  const filteredEntries = entryList
    .filter((e) => matchesDomain(resolveEntryDomain(e, topicDomainById, jobsById)))
    .slice()
    .sort((a, b) => {
      const aKey = a.scheduledAt || a.updatedAt;
      const bKey = b.scheduledAt || b.updatedAt;
      return aKey.localeCompare(bKey);
    });

  // Cross-card dedup pass: hide passive entries when their linked job
  // is actionable (so the human sees the "审核" / "渲染成片" button).
  const hiddenEntryIds = new Set<string>();
  const forceShowJobIds = new Set<string>();
  for (const e of filteredEntries) {
    if (!e.runId) continue;
    if (!ENTRY_PASSIVE.has(e.status)) continue;
    const job = jobsById.get(e.runId);
    if (!job) continue;
    if (!JOB_ACTIONABLE.has(job.status)) continue;
    hiddenEntryIds.add(e.id);
    forceShowJobIds.add(job.id);
  }

  const entryRunIds = new Set<string>();
  for (const e of filteredEntries) {
    if (hiddenEntryIds.has(e.id)) {
      if (e.runId) entryRunIds.add(e.runId);
      continue;
    }
    const col = ENTRY_COL[e.status] ?? "queue";
    cols[col].push({
      kind: "entry",
      data: e,
      domainId: resolveEntryDomain(e, topicDomainById, jobsById)
    });
    if (e.runId) entryRunIds.add(e.runId);
  }

  // ── Jobs: not linked (or force-show), sorted by createdAt desc.
  const filteredJobs = jobList
    .filter((j) => matchesDomain(resolveJobDomain(j, entryTopicByRunId, topicDomainById)))
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  for (const j of filteredJobs) {
    if (entryRunIds.has(j.id) && !forceShowJobIds.has(j.id)) continue;
    let col: keyof ColumnSnapshot = JOB_COL[j.status] ?? "generating";
    // review_ready without a real bundle — keep in 生成管线 so the
    // 渲染成片 action stays discoverable.
    if (j.status === "review_ready" && !hasRealBundle(j)) {
      col = "generating";
    }
    // succeeded without a real bundle — legacy draft, demote to failed.
    if (j.status === "succeeded" && !hasRealBundle(j)) {
      col = "failed";
    }
    cols[col].push({
      kind: "job",
      data: j,
      domainId: resolveJobDomain(j, entryTopicByRunId, topicDomainById)
    });
  }

  return cols;
};

/**
 * Reactive snapshot — recomputed whenever any of the four input stores
 * changes. Components that paint columns subscribe to THIS, not to the
 * underlying maps directly.
 */
export const $columns = computed(
  [$topics, $entries, $jobs, $activeDomain],
  (topics, entries, jobs, activeDomainId) =>
    buildColumns(topics, entries, jobs, activeDomainId)
);

/**
 * Per-column item counts. Topbar sticky-counts subscribes to this.
 * Cheaper than recomputing in every consumer because nanostores
 * memoises computed outputs.
 */
export const $columnTotals = computed([$columns], (snapshot): ColumnTotals => ({
  pool: snapshot.pool.length,
  generating: snapshot.generating.length,
  review: snapshot.review.length,
  queue: snapshot.queue.length,
  failed: snapshot.failed.length
}));
