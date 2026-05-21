/**
 * Print the weekly content calendar + up-next list.
 *
 * Usage:
 *   npm run schedule:view                         # current week
 *   npm run schedule:view -- --week 2026-04-20    # week containing that date
 *   npm run schedule:view -- --topics             # show topic pool instead
 */
import "../lib/env";
import {getArgValue} from "../lib/args";
import {createScheduleRepo} from "../lib/schedule/schedule-repo";
import {renderUpNext, renderWeekCalendar, weekStart} from "../lib/schedule/calendar-view";

const args = process.argv.slice(2);
const repo = createScheduleRepo();

if (args.includes("--topics")) {
  const unconsumed = repo.listTopics({consumed: false});
  console.log(`📦 选题池 (${unconsumed.length} 条待排期):\n`);
  for (const t of unconsumed) {
    const tier = t.tier ? `[${t.tier}]` : "[·]";
    console.log(`  ${tier} pri=${t.priority} ${t.source.padEnd(16)}  ${t.idea}`);
  }
  process.exit(0);
}

const weekArg = getArgValue(args, "--week");
const ref = weekArg ? new Date(weekArg) : new Date();
const monday = weekStart(ref);
const sunday = new Date(monday.getTime() + 7 * 86400000);

const entries = repo.listEntries({
  fromIso: monday.toISOString(),
  toIso: sunday.toISOString(),
});
console.log(renderWeekCalendar(entries, ref));
console.log("");
console.log(renderUpNext(repo.listEntries()));
