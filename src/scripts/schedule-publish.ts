/**
 * Phase A companion — mark a `publishing` entry as `published` with the
 * feedId returned by manual upload, or as `failed` with a reason.
 *
 * Usage:
 *   npm run schedule:publish -- --id sched_xxx --feed-id 149xxxxxxxxxxxxxxxx [--wechat-title "..."]
 *   npm run schedule:publish -- --id sched_xxx --fail "理由"
 */
import "../lib/env";
import {getArgValue} from "../lib/args";
import {createScheduleRepo} from "../lib/schedule/schedule-repo";

const args = process.argv.slice(2);
const id = getArgValue(args, "--id");
if (!id) {
  console.error("缺少 --id <entryId>");
  process.exit(1);
}

const repo = createScheduleRepo();
const entry = repo.getEntry(id);
if (!entry) {
  console.error(`条目不存在: ${id}`);
  process.exit(1);
}

const failReason = getArgValue(args, "--fail");
if (failReason) {
  repo.transition(id, "failed", {failureReason: failReason}, "manual fail");
  console.log(`❌ ${id} → failed: ${failReason}`);
  process.exit(0);
}

const feedId = getArgValue(args, "--feed-id");
if (!feedId) {
  console.error("缺少 --feed-id <feedId> 或 --fail <reason>");
  process.exit(1);
}
const wechatTitle = getArgValue(args, "--wechat-title") ?? null;

const updated = repo.transition(
  id,
  "published",
  {feedId, wechatTitle, publishedAt: new Date().toISOString()},
  "manual publish confirmed"
);
console.log(`🏁 ${updated.id} → published`);
console.log(`  feedId  ${updated.feedId}`);
console.log(`  title   ${updated.wechatTitle ?? "(未提供)"}`);
console.log(`  at      ${updated.publishedAt}`);
