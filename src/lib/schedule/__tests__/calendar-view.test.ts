import {describe, it, expect} from "vitest";
import {renderUpNext, renderWeekCalendar, weekStart} from "../calendar-view";
import type {ScheduleEntry} from "../types";

const entry = (overrides: Partial<ScheduleEntry>): ScheduleEntry => ({
  id: "id1",
  topicId: "t1",
  idea: "散步护膝三件事",
  scheduledAt: "2026-04-20T07:00:00.000Z",
  timeslot: "morning",
  status: "pending",
  runId: null,
  bundleDir: null,
  feedId: null,
  wechatTitle: null,
  publishedAt: null,
  failureReason: null,
  retryCount: 0,
  nextRetryAt: null,
  createdAt: "2026-04-18T00:00:00.000Z",
  updatedAt: "2026-04-18T00:00:00.000Z",
  ...overrides,
});

describe("weekStart", () => {
  it("returns Monday 00:00 for a mid-week date", () => {
    // 2026-04-18 is a Saturday
    const result = weekStart(new Date("2026-04-18T15:00:00Z"));
    expect(result.getDay()).toBe(1); // Monday
  });
});

describe("renderWeekCalendar", () => {
  it("contains each scheduled entry's status icon", () => {
    const entries = [
      entry({id: "a", scheduledAt: "2026-04-20T07:00:00Z", status: "pending"}),
      entry({id: "b", scheduledAt: "2026-04-22T12:00:00Z", status: "published", timeslot: "noon"}),
    ];
    const out = renderWeekCalendar(entries, new Date("2026-04-20T00:00:00Z"));
    expect(out).toContain("📅 内容日历");
    expect(out).toContain("⏳");
    expect(out).toContain("🏁");
  });
});

describe("renderUpNext", () => {
  it("lists upcoming non-terminal entries", () => {
    const now = new Date("2026-04-18T00:00:00Z");
    const entries = [
      entry({id: "a", scheduledAt: "2026-04-18T07:00:00Z", status: "pending"}),
      entry({id: "b", scheduledAt: "2026-04-25T07:00:00Z", status: "published"}),
    ];
    const out = renderUpNext(entries, now);
    expect(out).toContain("未来 5 条任务");
    expect(out).toContain("⏳");
    expect(out).not.toContain("🏁");
  });

  it("returns friendly message when empty", () => {
    expect(renderUpNext([], new Date("2026-04-18T00:00:00Z"))).toContain("未来没有");
  });
});
