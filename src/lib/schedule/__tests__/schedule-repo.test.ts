import {describe, it, expect, beforeEach, afterEach} from "vitest";
import {mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {createScheduleRepo} from "../schedule-repo";
import {closeDb} from "../db";

let dbDir: string;
let dbPath: string;

beforeEach(() => {
  dbDir = mkdtempSync(path.join(tmpdir(), "schedb-"));
  dbPath = path.join(dbDir, "test.db");
  process.env.SCHEDULE_DB_PATH = dbPath;
  closeDb(); // reset singleton
});

afterEach(() => {
  closeDb();
  rmSync(dbDir, {recursive: true, force: true});
  delete process.env.SCHEDULE_DB_PATH;
});

describe("ScheduleRepo", () => {
  it("creates a topic and an entry", () => {
    const repo = createScheduleRepo(dbPath);
    const topic = repo.createTopic({idea: "散步护膝", source: "manual", tier: "S", priority: 7});
    expect(topic.idea).toBe("散步护膝");
    expect(topic.tier).toBe("S");

    const entry = repo.createEntry({
      topicId: topic.id,
      idea: topic.idea,
      scheduledAt: "2026-04-20T07:00:00.000Z",
      timeslot: "morning",
    });
    expect(entry.status).toBe("pending");
    expect(entry.timeslot).toBe("morning");
  });

  it("enforces valid status transitions", () => {
    const repo = createScheduleRepo(dbPath);
    const topic = repo.createTopic({idea: "a", source: "manual"});
    const entry = repo.createEntry({topicId: topic.id, idea: "a", scheduledAt: "2026-04-20T07:00:00Z"});

    repo.transition(entry.id, "generating");
    repo.transition(entry.id, "ready", {runId: "r1", bundleDir: "/tmp/b"});
    repo.transition(entry.id, "publishing");
    repo.transition(entry.id, "published", {feedId: "14900000000000000000"});

    const after = repo.getEntry(entry.id);
    expect(after?.status).toBe("published");
    expect(after?.feedId).toBe("14900000000000000000");
  });

  it("rejects illegal transitions", () => {
    const repo = createScheduleRepo(dbPath);
    const topic = repo.createTopic({idea: "a", source: "manual"});
    const entry = repo.createEntry({topicId: topic.id, idea: "a", scheduledAt: "2026-04-20T07:00:00Z"});
    expect(() => repo.transition(entry.id, "published")).toThrow(/Invalid status transition/);
  });

  it("logs every transition", () => {
    const repo = createScheduleRepo(dbPath);
    const topic = repo.createTopic({idea: "a", source: "manual"});
    const entry = repo.createEntry({topicId: topic.id, idea: "a", scheduledAt: "2026-04-20T07:00:00Z"});
    repo.transition(entry.id, "generating");
    repo.transition(entry.id, "failed", {failureReason: "test"});
    const log = repo.listStateLog(entry.id);
    expect(log.length).toBe(3); // created, generating, failed
    expect(log[0].toStatus).toBe("pending");
    expect(log[2].toStatus).toBe("failed");
  });

  it("prevents duplicate active entries per topic", () => {
    const repo = createScheduleRepo(dbPath);
    const topic = repo.createTopic({idea: "a", source: "manual"});
    repo.createEntry({topicId: topic.id, idea: "a", scheduledAt: "2026-04-20T07:00:00Z"});
    expect(() =>
      repo.createEntry({topicId: topic.id, idea: "a", scheduledAt: "2026-04-21T07:00:00Z"})
    ).toThrow(/already has an active schedule/);
  });

  it("filters entries by status + date range", () => {
    const repo = createScheduleRepo(dbPath);
    const t1 = repo.createTopic({idea: "a", source: "manual"});
    const t2 = repo.createTopic({idea: "b", source: "manual"});
    repo.createEntry({topicId: t1.id, idea: "a", scheduledAt: "2026-04-20T07:00:00Z"});
    const e2 = repo.createEntry({topicId: t2.id, idea: "b", scheduledAt: "2026-04-25T07:00:00Z"});
    repo.transition(e2.id, "generating");

    const pending = repo.listEntries({status: "pending"});
    expect(pending.length).toBe(1);

    const thisWeek = repo.listEntries({fromIso: "2026-04-20", toIso: "2026-04-22"});
    expect(thisWeek.length).toBe(1);
  });

  it("scheduleRetry increments count and stamps nextRetryAt with exponential backoff", () => {
    const repo = createScheduleRepo(dbPath);
    const topic = repo.createTopic({idea: "a", source: "manual"});
    const entry = repo.createEntry({topicId: topic.id, idea: "a", scheduledAt: "2026-04-20T07:00:00Z"});
    repo.transition(entry.id, "generating");
    repo.transition(entry.id, "failed", {failureReason: "boom"});

    const first = repo.scheduleRetry(entry.id);
    expect(first.scheduled).toBe(true);
    expect(first.retryCount).toBe(1);
    expect(first.nextRetryAt).not.toBeNull();

    const after1 = repo.getEntry(entry.id)!;
    expect(after1.retryCount).toBe(1);
    expect(after1.nextRetryAt).toBe(first.nextRetryAt);

    const second = repo.scheduleRetry(entry.id);
    expect(second.retryCount).toBe(2);

    const third = repo.scheduleRetry(entry.id);
    expect(third.retryCount).toBe(3);

    const fourth = repo.scheduleRetry(entry.id);
    expect(fourth.scheduled).toBe(false);
    expect(fourth.retryCount).toBe(3);
  });

  it("requeueForRetry resets a failed entry to pending and clears runId", () => {
    const repo = createScheduleRepo(dbPath);
    const topic = repo.createTopic({idea: "a", source: "manual"});
    const entry = repo.createEntry({topicId: topic.id, idea: "a", scheduledAt: "2026-04-20T07:00:00Z"});
    repo.setEntryRunId(entry.id, "job-X");
    repo.transition(entry.id, "generating");
    repo.transition(entry.id, "failed", {failureReason: "boom"});
    repo.scheduleRetry(entry.id);

    const requeued = repo.requeueForRetry(entry.id, "test");
    expect(requeued.status).toBe("pending");
    expect(requeued.runId).toBeNull();
    expect(requeued.failureReason).toBeNull();
    expect(requeued.nextRetryAt).toBeNull();
    // retryCount is preserved across requeue so the next failure knows attempts-so-far
    expect(requeued.retryCount).toBe(1);
  });

  it("requeueForRetry refuses non-failed entries", () => {
    const repo = createScheduleRepo(dbPath);
    const topic = repo.createTopic({idea: "a", source: "manual"});
    const entry = repo.createEntry({topicId: topic.id, idea: "a", scheduledAt: "2026-04-20T07:00:00Z"});
    expect(() => repo.requeueForRetry(entry.id)).toThrow(/expected status=failed/);
  });

  // BP-1 急救 sprint — infra failures don't burn retry budget.
  it("requeueForInfraFailure keeps retry_count untouched", () => {
    const repo = createScheduleRepo(dbPath);
    const topic = repo.createTopic({idea: "infra", source: "manual"});
    const entry = repo.createEntry({topicId: topic.id, idea: "infra", scheduledAt: "2026-04-20T07:00:00Z"});
    repo.transition(entry.id, "generating");
    repo.transition(entry.id, "failed", {failureReason: "服务器重启中断"});
    repo.scheduleRetry(entry.id); // simulate one content-side retry already burned
    const before = repo.getEntry(entry.id)!.retryCount;
    expect(before).toBe(1);

    const after = repo.requeueForInfraFailure(entry.id, "server restart");
    expect(after.status).toBe("pending");
    expect(after.retryCount).toBe(before); // unchanged
    expect(after.runId).toBeNull();
    expect(after.failureReason).toBeNull();
    expect(after.nextRetryAt).toBeNull();

    // State log carries the [infra-no-cost] tag for analytics
    const log = repo.listStateLog(entry.id);
    expect(log.some((r) => r.reason?.includes("infra-no-cost"))).toBe(true);
  });

  // BP-8 急救 sprint — operator manually revives an exhausted entry.
  it("reviveEntry resets retry_count to 0 and transitions failed → pending", () => {
    const repo = createScheduleRepo(dbPath);
    const topic = repo.createTopic({idea: "revive me", source: "manual"});
    const entry = repo.createEntry({topicId: topic.id, idea: "revive me", scheduledAt: "2026-04-20T07:00:00Z"});
    repo.transition(entry.id, "generating");
    repo.transition(entry.id, "failed", {failureReason: "exhausted"});
    // Exhaust the budget
    repo.scheduleRetry(entry.id);
    repo.scheduleRetry(entry.id);
    repo.scheduleRetry(entry.id);
    expect(repo.scheduleRetry(entry.id).scheduled).toBe(false);

    const revived = repo.reviveEntry(entry.id);
    expect(revived.status).toBe("pending");
    expect(revived.retryCount).toBe(0);
    expect(revived.runId).toBeNull();
    expect(revived.failureReason).toBeNull();

    // Audit trail tagged so analytics can distinguish operator revives
    const log = repo.listStateLog(entry.id);
    expect(log.some((r) => r.reason?.includes("operator-revive"))).toBe(true);

    // After revival, scheduleRetry works again (fresh 3-attempt budget)
    expect(repo.scheduleRetry(entry.id).scheduled).toBe(true);
  });

  it("reviveEntry refuses non-failed entries", () => {
    const repo = createScheduleRepo(dbPath);
    const topic = repo.createTopic({idea: "x", source: "manual"});
    const entry = repo.createEntry({topicId: topic.id, idea: "x", scheduledAt: "2026-04-20T07:00:00Z"});
    expect(() => repo.reviveEntry(entry.id)).toThrow(/expected status=failed/);
  });

  // BP-8 急救 sprint — operator parks an entry past AutoScheduler reach.
  it("abandonEntry blocks AutoScheduler retry pickup", () => {
    const repo = createScheduleRepo(dbPath);
    const topic = repo.createTopic({idea: "abandon", source: "manual"});
    const entry = repo.createEntry({topicId: topic.id, idea: "abandon", scheduledAt: "2026-04-20T07:00:00Z"});
    repo.transition(entry.id, "generating");
    repo.transition(entry.id, "failed", {failureReason: "boom"});

    const abandoned = repo.abandonEntry(entry.id, "manual park");
    expect(abandoned.status).toBe("failed"); // stays failed
    expect(abandoned.retryCount).toBeGreaterThanOrEqual(3); // forced to MAX
    expect(abandoned.nextRetryAt).toBeNull();

    // scheduleRetry should now refuse — budget exhausted on purpose
    const result = repo.scheduleRetry(entry.id);
    expect(result.scheduled).toBe(false);

    // But reviveEntry can still rescue it
    const revived = repo.reviveEntry(entry.id);
    expect(revived.status).toBe("pending");
    expect(revived.retryCount).toBe(0);
  });

  it("abandonEntry refuses non-failed entries", () => {
    const repo = createScheduleRepo(dbPath);
    const topic = repo.createTopic({idea: "y", source: "manual"});
    const entry = repo.createEntry({topicId: topic.id, idea: "y", scheduledAt: "2026-04-20T07:00:00Z"});
    expect(() => repo.abandonEntry(entry.id)).toThrow(/expected status=failed/);
  });

  it("findActiveEntryByTopicId returns null after entry is published", () => {
    const repo = createScheduleRepo(dbPath);
    const topic = repo.createTopic({idea: "a", source: "manual"});
    const entry = repo.createEntry({topicId: topic.id, idea: "a", scheduledAt: "2026-04-20T07:00:00Z"});
    expect(repo.findActiveEntryByTopicId(topic.id)?.id).toBe(entry.id);
    repo.transition(entry.id, "generating");
    repo.transition(entry.id, "ready");
    repo.transition(entry.id, "publishing");
    repo.transition(entry.id, "published");
    expect(repo.findActiveEntryByTopicId(topic.id)).toBeNull();
  });
});
