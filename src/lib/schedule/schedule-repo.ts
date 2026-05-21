/**
 * Repository for topics + schedule entries + state-log.
 *
 * All write operations go through the state machine (state-machine.ts) so
 * invalid transitions are rejected before touching the DB.
 */
import type {Database as Db} from "better-sqlite3";
import {getDb} from "./db";
import {assertTransition} from "./state-machine";
import type {
  CreateScheduleEntryInput,
  CreateTopicInput,
  ScheduleEntry,
  ScheduleStatus,
  StateLogEntry,
  Topic,
} from "./types";

const nowIso = (): string => new Date().toISOString();
const newId = (prefix: string): string =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

/** A2: Cap on automatic retries for a failed entry. After this many failed
 *  attempts the entry stays in `failed` permanently — a human must
 *  investigate. Exposed for tests. */
export const MAX_RETRIES = 3;

/** A2: Exponential backoff in seconds for retry attempts #1 / #2 / #3.
 *  Callers beyond index 2 should treat the entry as exhausted. */
const RETRY_BACKOFF_SECONDS: readonly number[] = [60, 300, 900];

// ── Row mappers ───────────────────────────────────────────────

interface TopicRow {
  id: string;
  idea: string;
  source: string;
  tier: string | null;
  priority: number;
  metadata: string | null;
  consumed_at: string | null;
  created_at: string;
  updated_at: string;
}

interface EntryRow {
  id: string;
  topic_id: string;
  idea: string;
  scheduled_at: string;
  timeslot: string | null;
  status: string;
  run_id: string | null;
  bundle_dir: string | null;
  feed_id: string | null;
  wechat_title: string | null;
  published_at: string | null;
  failure_reason: string | null;
  retry_count: number;
  next_retry_at: string | null;
  created_at: string;
  updated_at: string;
}

const mapTopic = (r: TopicRow): Topic => ({
  id: r.id,
  idea: r.idea,
  source: r.source as Topic["source"],
  tier: r.tier as Topic["tier"],
  priority: r.priority,
  metadata: r.metadata ? (JSON.parse(r.metadata) as Record<string, unknown>) : null,
  consumedAt: r.consumed_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const mapEntry = (r: EntryRow): ScheduleEntry => ({
  id: r.id,
  topicId: r.topic_id,
  idea: r.idea,
  scheduledAt: r.scheduled_at,
  timeslot: r.timeslot as ScheduleEntry["timeslot"],
  status: r.status as ScheduleStatus,
  runId: r.run_id,
  bundleDir: r.bundle_dir,
  feedId: r.feed_id,
  wechatTitle: r.wechat_title,
  publishedAt: r.published_at,
  failureReason: r.failure_reason,
  retryCount: r.retry_count,
  nextRetryAt: r.next_retry_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

// ── Topic CRUD ────────────────────────────────────────────────

export interface ScheduleRepo {
  createTopic(input: CreateTopicInput): Topic;
  listTopics(filter?: {consumed?: boolean}): Topic[];
  getTopic(id: string): Topic | null;
  markTopicConsumed(id: string): void;
  /**
   * Hard-delete a topic from the pool. Refuses if the topic has an active
   * (non-final) schedule entry — the user should cancel/fail the entry first
   * so we never orphan an in-flight pipeline.
   */
  deleteTopic(id: string): void;

  createEntry(input: CreateScheduleEntryInput): ScheduleEntry;
  getEntry(id: string): ScheduleEntry | null;
  findActiveEntryByTopicId(topicId: string): ScheduleEntry | null;
  listEntries(filter?: {status?: ScheduleStatus; fromIso?: string; toIso?: string}): ScheduleEntry[];
  transition(entryId: string, to: ScheduleStatus, patch?: Partial<ScheduleEntry>, reason?: string): ScheduleEntry;
  /** Attach a runId without changing status (used by A4 Hero→Entry unification). */
  setEntryRunId(entryId: string, runId: string): void;
  /**
   * A2: Mark a failed entry for retry. Increments retry_count and stamps
   * next_retry_at using exponential backoff (1m / 5m / 15m). Does nothing
   * when retry_count has already hit MAX_RETRIES.
   *
   * Callers should invoke this right after transitioning to `failed` — the
   * AutoScheduler watches for `status=failed AND next_retry_at <= now` to
   * drive the retry back through `pending → generating`.
   */
  scheduleRetry(entryId: string): {scheduled: boolean; nextRetryAt: string | null; retryCount: number};
  /**
   * A2: Requeue an entry whose retry deadline has arrived. Atomic so the
   * AutoScheduler can safely pick entries without racing other callers.
   * Transitions `failed → pending`, clears `runId` + `failureReason` + `nextRetryAt`.
   */
  requeueForRetry(entryId: string, reason?: string): ScheduleEntry;
  /**
   * BP-1 急救 sprint — requeue an entry that failed for *infrastructure*
   * reasons (server restart, network blip, process kill) **without
   * incrementing retry_count**. This is the explicit acknowledgment that
   * infra failures aren't the operator's content fault and shouldn't
   * burn their retry budget. Behaviorally identical to `requeueForRetry`
   * minus the implicit "increment-on-failure" accounting.
   */
  requeueForInfraFailure(entryId: string, reason?: string): ScheduleEntry;
  /**
   * BP-8 急救 sprint — operator-driven "再给 3 次重试" button. Resets the
   * retry counter to 0 and transitions failed → pending. Used when an
   * exhausted entry is worth another try (e.g. the underlying flake has
   * been fixed). Distinct from `requeueForRetry` (which just continues
   * the existing budget).
   */
  reviveEntry(entryId: string, reason?: string): ScheduleEntry;
  /**
   * BP-8 急救 sprint — operator-driven "永久放弃" button. Keeps the entry
   * in failed status but parks it past AutoScheduler reach: retry_count
   * forced to MAX, next_retry_at cleared. A subsequent reviveEntry()
   * call can still bring it back manually.
   */
  abandonEntry(entryId: string, reason?: string): ScheduleEntry;
  deleteEntry(id: string): void;
  listStateLog(entryId: string): StateLogEntry[];
}

export const createScheduleRepo = (dbPath?: string): ScheduleRepo => {
  const db: Db = getDb(dbPath);

  return {
    createTopic(input) {
      const id = newId("topic");
      const now = nowIso();
      db.prepare(
        `INSERT INTO topics (id, idea, source, tier, priority, metadata, consumed_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`
      ).run(
        id,
        input.idea,
        input.source,
        input.tier ?? null,
        input.priority ?? 0,
        input.metadata ? JSON.stringify(input.metadata) : null,
        now,
        now
      );
      return mapTopic(db.prepare("SELECT * FROM topics WHERE id = ?").get(id) as TopicRow);
    },

    listTopics(filter) {
      const rows = (
        filter?.consumed === true
          ? db.prepare("SELECT * FROM topics WHERE consumed_at IS NOT NULL ORDER BY consumed_at DESC").all()
          : filter?.consumed === false
            ? db.prepare("SELECT * FROM topics WHERE consumed_at IS NULL ORDER BY priority DESC, created_at DESC").all()
            : db.prepare("SELECT * FROM topics ORDER BY created_at DESC").all()
      ) as TopicRow[];
      return rows.map(mapTopic);
    },

    getTopic(id) {
      const r = db.prepare("SELECT * FROM topics WHERE id = ?").get(id) as TopicRow | undefined;
      return r ? mapTopic(r) : null;
    },

    markTopicConsumed(id) {
      const now = nowIso();
      db.prepare("UPDATE topics SET consumed_at = ?, updated_at = ? WHERE id = ?").run(now, now, id);
    },

    deleteTopic(id) {
      // Guard: refuse if a non-final schedule entry still points at this topic.
      // Without this check we'd leave a FK-dangling entry that would crash
      // every `listEntries` join downstream.
      const activeEntry = db
        .prepare(
          "SELECT id, status FROM schedule_entries WHERE topic_id = ? AND status NOT IN ('published', 'failed')"
        )
        .get(id) as {id: string; status: string} | undefined;
      if (activeEntry) {
        throw new Error(
          `Cannot delete topic ${id}: linked schedule entry ${activeEntry.id} is still ${activeEntry.status}. ` +
            `Delete the schedule entry first or wait for it to finish.`
        );
      }
      db.prepare("DELETE FROM topics WHERE id = ?").run(id);
    },

    createEntry(input) {
      const id = newId("sched");
      const now = nowIso();
      const existing = db
        .prepare("SELECT id FROM schedule_entries WHERE topic_id = ? AND status NOT IN ('published', 'failed')")
        .get(input.topicId);
      if (existing) {
        throw new Error(`Topic ${input.topicId} already has an active schedule entry.`);
      }
      db.prepare(
        `INSERT INTO schedule_entries
           (id, topic_id, idea, scheduled_at, timeslot, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`
      ).run(id, input.topicId, input.idea, input.scheduledAt, input.timeslot ?? null, now, now);

      db.prepare(
        "INSERT INTO schedule_state_log (entry_id, from_status, to_status, reason, at) VALUES (?, NULL, 'pending', 'created', ?)"
      ).run(id, now);

      return mapEntry(db.prepare("SELECT * FROM schedule_entries WHERE id = ?").get(id) as EntryRow);
    },

    getEntry(id) {
      const r = db.prepare("SELECT * FROM schedule_entries WHERE id = ?").get(id) as EntryRow | undefined;
      return r ? mapEntry(r) : null;
    },

    findActiveEntryByTopicId(topicId) {
      const r = db
        .prepare(
          "SELECT * FROM schedule_entries WHERE topic_id = ? AND status NOT IN ('published', 'failed') ORDER BY created_at DESC LIMIT 1"
        )
        .get(topicId) as EntryRow | undefined;
      return r ? mapEntry(r) : null;
    },

    listEntries(filter = {}) {
      const clauses: string[] = [];
      const params: Array<string> = [];
      if (filter.status) {
        clauses.push("status = ?");
        params.push(filter.status);
      }
      if (filter.fromIso) {
        clauses.push("scheduled_at >= ?");
        params.push(filter.fromIso);
      }
      if (filter.toIso) {
        clauses.push("scheduled_at <= ?");
        params.push(filter.toIso);
      }
      const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
      const rows = db
        .prepare(`SELECT * FROM schedule_entries ${where} ORDER BY scheduled_at ASC`)
        .all(...params) as EntryRow[];
      return rows.map(mapEntry);
    },

    transition(entryId, to, patch = {}, reason) {
      const current = db.prepare("SELECT * FROM schedule_entries WHERE id = ?").get(entryId) as EntryRow | undefined;
      if (!current) throw new Error(`Entry not found: ${entryId}`);
      const from = current.status as ScheduleStatus;
      assertTransition(from, to);

      const now = nowIso();
      const nextRow: EntryRow = {
        ...current,
        ...mapPatchToRow(patch, current),
        status: to,
        updated_at: now,
      };

      db.prepare(
        `UPDATE schedule_entries
           SET status = ?, run_id = ?, bundle_dir = ?, feed_id = ?,
               wechat_title = ?, published_at = ?, failure_reason = ?,
               scheduled_at = ?, retry_count = ?, next_retry_at = ?,
               updated_at = ?
         WHERE id = ?`
      ).run(
        nextRow.status,
        nextRow.run_id,
        nextRow.bundle_dir,
        nextRow.feed_id,
        nextRow.wechat_title,
        nextRow.published_at,
        nextRow.failure_reason,
        nextRow.scheduled_at,
        nextRow.retry_count,
        nextRow.next_retry_at,
        now,
        entryId
      );

      db.prepare(
        "INSERT INTO schedule_state_log (entry_id, from_status, to_status, reason, at) VALUES (?, ?, ?, ?, ?)"
      ).run(entryId, from, to, reason ?? null, now);

      return mapEntry(nextRow);
    },

    setEntryRunId(entryId, runId) {
      const now = nowIso();
      db.prepare("UPDATE schedule_entries SET run_id = ?, updated_at = ? WHERE id = ?").run(runId, now, entryId);
    },

    scheduleRetry(entryId) {
      const current = db.prepare("SELECT * FROM schedule_entries WHERE id = ?").get(entryId) as EntryRow | undefined;
      if (!current) throw new Error(`Entry not found: ${entryId}`);
      const used = current.retry_count;
      if (used >= MAX_RETRIES) {
        return {scheduled: false, nextRetryAt: null, retryCount: used};
      }
      const delaySec = RETRY_BACKOFF_SECONDS[used] ?? RETRY_BACKOFF_SECONDS[RETRY_BACKOFF_SECONDS.length - 1];
      const next = new Date(Date.now() + delaySec * 1000).toISOString();
      const nextCount = used + 1;
      const now = nowIso();
      db.prepare(
        "UPDATE schedule_entries SET retry_count = ?, next_retry_at = ?, updated_at = ? WHERE id = ?"
      ).run(nextCount, next, now, entryId);
      return {scheduled: true, nextRetryAt: next, retryCount: nextCount};
    },

    requeueForRetry(entryId, reason) {
      const current = db.prepare("SELECT * FROM schedule_entries WHERE id = ?").get(entryId) as EntryRow | undefined;
      if (!current) throw new Error(`Entry not found: ${entryId}`);
      if (current.status !== "failed") {
        throw new Error(`Cannot requeue entry ${entryId}: expected status=failed, got ${current.status}`);
      }
      const from = current.status as ScheduleStatus;
      assertTransition(from, "pending");
      const now = nowIso();
      db.prepare(
        `UPDATE schedule_entries
           SET status = 'pending', run_id = NULL, failure_reason = NULL,
               next_retry_at = NULL, updated_at = ?
         WHERE id = ?`
      ).run(now, entryId);
      db.prepare(
        "INSERT INTO schedule_state_log (entry_id, from_status, to_status, reason, at) VALUES (?, 'failed', 'pending', ?, ?)"
      ).run(entryId, reason ?? "retry", now);
      return mapEntry(db.prepare("SELECT * FROM schedule_entries WHERE id = ?").get(entryId) as EntryRow);
    },

    /**
     * BP-1: infra failures don't burn retry budget. Identical to
     * requeueForRetry but the `failed → pending` transition is logged
     * with an "infra" tag so downstream analytics can distinguish.
     * retry_count is left untouched so the operator gets the same N
     * attempts they had before the infra blip.
     */
    requeueForInfraFailure(entryId, reason) {
      const current = db.prepare("SELECT * FROM schedule_entries WHERE id = ?").get(entryId) as EntryRow | undefined;
      if (!current) throw new Error(`Entry not found: ${entryId}`);
      if (current.status !== "failed") {
        throw new Error(`Cannot requeue entry ${entryId}: expected status=failed, got ${current.status}`);
      }
      const from = current.status as ScheduleStatus;
      assertTransition(from, "pending");
      const now = nowIso();
      db.prepare(
        `UPDATE schedule_entries
           SET status = 'pending', run_id = NULL, failure_reason = NULL,
               next_retry_at = NULL, updated_at = ?
         WHERE id = ?`
      ).run(now, entryId);
      const taggedReason = `[infra-no-cost] ${reason ?? "infrastructure failure — not charged to retry budget"}`;
      db.prepare(
        "INSERT INTO schedule_state_log (entry_id, from_status, to_status, reason, at) VALUES (?, 'failed', 'pending', ?, ?)"
      ).run(entryId, taggedReason, now);
      return mapEntry(db.prepare("SELECT * FROM schedule_entries WHERE id = ?").get(entryId) as EntryRow);
    },

    /**
     * BP-8: operator's "再给 3 次重试" — resets retry_count to 0 and
     * transitions failed → pending. Logged with a distinct reason so
     * audit replay can show "operator manually revived this entry".
     */
    reviveEntry(entryId, reason) {
      const current = db.prepare("SELECT * FROM schedule_entries WHERE id = ?").get(entryId) as EntryRow | undefined;
      if (!current) throw new Error(`Entry not found: ${entryId}`);
      if (current.status !== "failed") {
        throw new Error(`Cannot revive entry ${entryId}: expected status=failed, got ${current.status}`);
      }
      const from = current.status as ScheduleStatus;
      assertTransition(from, "pending");
      const now = nowIso();
      db.prepare(
        `UPDATE schedule_entries
           SET status = 'pending', run_id = NULL, failure_reason = NULL,
               next_retry_at = NULL, retry_count = 0, updated_at = ?
         WHERE id = ?`
      ).run(now, entryId);
      const taggedReason = `[operator-revive] ${reason ?? "manual revive — retry counter reset"}`;
      db.prepare(
        "INSERT INTO schedule_state_log (entry_id, from_status, to_status, reason, at) VALUES (?, 'failed', 'pending', ?, ?)"
      ).run(entryId, taggedReason, now);
      return mapEntry(db.prepare("SELECT * FROM schedule_entries WHERE id = ?").get(entryId) as EntryRow);
    },

    /**
     * BP-8: operator's "永久放弃". Keeps failed status, parks the entry
     * past AutoScheduler reach (retry_count = MAX, next_retry_at = null).
     * A subsequent reviveEntry() can still bring it back. The audit log
     * carries an "operator-abandon" tag so the entry is filterable from
     * legitimate auto-failures.
     */
    abandonEntry(entryId, reason) {
      const current = db.prepare("SELECT * FROM schedule_entries WHERE id = ?").get(entryId) as EntryRow | undefined;
      if (!current) throw new Error(`Entry not found: ${entryId}`);
      if (current.status !== "failed") {
        throw new Error(`Cannot abandon entry ${entryId}: expected status=failed, got ${current.status}`);
      }
      const now = nowIso();
      db.prepare(
        `UPDATE schedule_entries
           SET retry_count = ?, next_retry_at = NULL, updated_at = ?
         WHERE id = ?`
      ).run(MAX_RETRIES, now, entryId);
      const taggedReason = `[operator-abandon] ${reason ?? "manual abandon — auto-retry blocked"}`;
      db.prepare(
        "INSERT INTO schedule_state_log (entry_id, from_status, to_status, reason, at) VALUES (?, 'failed', 'failed', ?, ?)"
      ).run(entryId, taggedReason, now);
      return mapEntry(db.prepare("SELECT * FROM schedule_entries WHERE id = ?").get(entryId) as EntryRow);
    },

    deleteEntry(id) {
      // Only refuse the states where async work is actively running.
      // `IN_FLIGHT_STATUSES` (generating/ready/scheduled/publishing) exists
      // for re-scheduling conflict detection — using it here was too strict.
      //   generating → producer.ts is spending API credits, can't strand it
      //   publishing → Playwright upload is mid-flight, can't strand it
      //   ready      → bundle done, waiting for human approval; no async work → OK to delete
      //   scheduled  → bundle approved, parked until publish window; no async work → OK to delete
      //   pending/failed/published → obviously safe
      const BLOCK_DELETE: ReadonlySet<ScheduleStatus> = new Set(["generating", "publishing"]);
      const cur = db.prepare("SELECT status FROM schedule_entries WHERE id = ?").get(id) as {status: string} | undefined;
      if (cur && BLOCK_DELETE.has(cur.status as ScheduleStatus)) {
        throw new Error(`Cannot delete in-flight entry (status=${cur.status}). Transition to failed first.`);
      }
      db.prepare("DELETE FROM schedule_state_log WHERE entry_id = ?").run(id);
      db.prepare("DELETE FROM schedule_entries WHERE id = ?").run(id);
    },

    listStateLog(entryId) {
      const rows = db
        .prepare("SELECT * FROM schedule_state_log WHERE entry_id = ? ORDER BY id ASC")
        .all(entryId) as Array<{
          id: number;
          entry_id: string;
          from_status: string | null;
          to_status: string;
          reason: string | null;
          at: string;
        }>;
      return rows.map((r) => ({
        id: r.id,
        entryId: r.entry_id,
        fromStatus: r.from_status as ScheduleStatus | null,
        toStatus: r.to_status as ScheduleStatus,
        reason: r.reason,
        at: r.at,
      }));
    },
  };
};

const mapPatchToRow = (patch: Partial<ScheduleEntry>, current: EntryRow): Partial<EntryRow> => ({
  run_id: patch.runId !== undefined ? patch.runId : current.run_id,
  bundle_dir: patch.bundleDir !== undefined ? patch.bundleDir : current.bundle_dir,
  feed_id: patch.feedId !== undefined ? patch.feedId : current.feed_id,
  wechat_title: patch.wechatTitle !== undefined ? patch.wechatTitle : current.wechat_title,
  published_at: patch.publishedAt !== undefined ? patch.publishedAt : current.published_at,
  failure_reason: patch.failureReason !== undefined ? patch.failureReason : current.failure_reason,
  scheduled_at: patch.scheduledAt !== undefined ? patch.scheduledAt : current.scheduled_at,
  retry_count: patch.retryCount !== undefined ? patch.retryCount : current.retry_count,
  next_retry_at: patch.nextRetryAt !== undefined ? patch.nextRetryAt : current.next_retry_at,
});
