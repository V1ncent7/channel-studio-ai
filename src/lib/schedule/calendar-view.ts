/**
 * Render a week-view of the schedule to the terminal.
 *
 * Columns: 时段 × 周一~周日. Cells show status + short idea.
 * Status icons: ⏳ pending  ⚙️ generating  ✅ ready  📤 publishing
 *                🏁 published  ❌ failed
 */
import type {ScheduleEntry, ScheduleStatus, TimeSlot} from "./types";

const STATUS_ICON: Record<ScheduleStatus, string> = {
  pending: "⏳",
  generating: "⚙️",
  ready: "✅",
  scheduled: "🗓",
  publishing: "📤",
  published: "🏁",
  failed: "❌",
};

const TIMESLOT_LABELS: Record<TimeSlot, string> = {
  morning: "早 07:00",
  noon: "午 12:00",
  evening: "晚 20:00",
  custom: "自定义",
};

const DAY_NAMES = ["一", "二", "三", "四", "五", "六", "日"];

/** Get the Monday-start-of-week ISO date for a given date. */
export const weekStart = (date: Date): Date => {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day; // Mon = 1
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
};

interface CellGroup {
  slot: TimeSlot | "other";
  byDay: Map<number, ScheduleEntry[]>;
}

const groupByWeekAndSlot = (entries: ScheduleEntry[], monday: Date): CellGroup[] => {
  const slots: Array<TimeSlot | "other"> = ["morning", "noon", "evening", "other"];
  const groups: CellGroup[] = slots.map((slot) => ({slot, byDay: new Map()}));

  for (const e of entries) {
    const scheduled = new Date(e.scheduledAt);
    const dayOffset = Math.floor(
      (new Date(scheduled.toDateString()).getTime() - monday.getTime()) / 86400000
    );
    if (dayOffset < 0 || dayOffset > 6) continue;
    const slotKey = (e.timeslot ?? "other") as TimeSlot | "other";
    const bucket = groups.find((g) => g.slot === slotKey) ?? groups[3];
    const arr = bucket.byDay.get(dayOffset) ?? [];
    arr.push(e);
    bucket.byDay.set(dayOffset, arr);
  }
  return groups;
};

const truncate = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Render a Monday-Sunday week view. Uses ASCII table + status icons.
 */
export const renderWeekCalendar = (entries: ScheduleEntry[], refDate: Date): string => {
  const monday = weekStart(refDate);
  const groups = groupByWeekAndSlot(entries, monday);

  const weekRange = `${monday.toISOString().slice(0, 10)} ~ ${new Date(
    monday.getTime() + 6 * 86400000
  )
    .toISOString()
    .slice(0, 10)}`;

  const lines: string[] = [];
  lines.push(`📅 内容日历 — 周 ${weekRange}`);
  lines.push("");

  const dayHeader = DAY_NAMES.map((d, i) => {
    const day = new Date(monday.getTime() + i * 86400000);
    return `周${d} ${day.toISOString().slice(5, 10)}`;
  });

  const slotLabel = (s: TimeSlot | "other"): string =>
    s === "other" ? "其他" : TIMESLOT_LABELS[s];

  const colWidth = 18;
  lines.push(["时段".padEnd(8), ...dayHeader.map((h) => h.padEnd(colWidth))].join(" | "));
  lines.push("-".repeat(8 + (colWidth + 3) * 7));

  for (const group of groups) {
    const empty = Array.from(group.byDay.values()).every((v) => v.length === 0);
    if (empty && group.slot === "other") continue;

    const row: string[] = [slotLabel(group.slot).padEnd(8)];
    for (let d = 0; d < 7; d++) {
      const cell = group.byDay.get(d) ?? [];
      const content = cell
        .map((e) => `${STATUS_ICON[e.status]} ${truncate(e.idea, colWidth - 3)}`)
        .join("\n");
      row.push((content || "·").padEnd(colWidth));
    }
    lines.push(row.join(" | "));
  }

  lines.push("");
  lines.push("图例: ⏳ pending · ⚙️ generating · ✅ ready · 📤 publishing · 🏁 published · ❌ failed");
  return lines.join("\n");
};

/**
 * Render the immediate "what's next" list — the 5 nearest scheduled
 * entries that are still in flight (not published/failed). Used by
 * `schedule:next` CLI and by the Task 6 dashboard.
 */
export const renderUpNext = (entries: ScheduleEntry[], now = new Date()): string => {
  const active = entries
    .filter((e) => e.status !== "published" && e.status !== "failed")
    .filter((e) => new Date(e.scheduledAt) >= new Date(now.getTime() - 3600_000)) // allow 1h past
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    .slice(0, 5);

  if (active.length === 0) return "🌤  未来没有待发布任务";

  const lines = ["⏭  未来 5 条任务:"];
  for (const e of active) {
    const when = new Date(e.scheduledAt).toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    lines.push(`  ${STATUS_ICON[e.status]}  ${when}  ${truncate(e.idea, 28)}`);
  }
  return lines.join("\n");
};
