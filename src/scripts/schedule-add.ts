/**
 * Schedule a topic for publication.
 *
 * Usage:
 *   npm run schedule:add -- "主题文本" --at 2026-04-20T07:00:00 --slot morning [--priority 8] [--tier S]
 *   npm run schedule:add -- --ai-topics     # generate 5 AI-suggested topics (unscheduled)
 *   npm run schedule:add -- --redo          # propose 3 redo-from-data topics (unscheduled)
 */
import "../lib/env";
import {getArgValue, getPlainTextArg} from "../lib/args";
import {createScheduleRepo} from "../lib/schedule/schedule-repo";
import {addManualTopic, proposeRedoFromData, suggestAiTopics} from "../lib/schedule/topic-queue";
import type {TimeSlot, TopicTier} from "../lib/schedule/types";

const args = process.argv.slice(2);
const aiMode = args.includes("--ai-topics");
const redoMode = args.includes("--redo");

const repo = createScheduleRepo();

if (aiMode) {
  const topics = suggestAiTopics(repo, Number(getArgValue(args, "--limit") ?? "5"));
  console.log(`🤖 已生成 ${topics.length} 条 AI 推荐选题:`);
  for (const t of topics) {
    console.log(`  [${t.tier}] ${t.idea}   (id=${t.id})`);
  }
  process.exit(0);
}

if (redoMode) {
  const topics = proposeRedoFromData(repo, Number(getArgValue(args, "--limit") ?? "3"));
  console.log(`🔁 已生成 ${topics.length} 条复盘重做选题:`);
  for (const t of topics) {
    console.log(`  [${t.tier}] ${t.idea}   (id=${t.id})`);
  }
  process.exit(0);
}

// Manual mode
const idea = getPlainTextArg(args, ["--at", "--slot", "--priority", "--tier"]);
if (!idea) {
  console.error("Usage: npm run schedule:add -- \"主题\" --at 2026-04-20T07:00:00 --slot morning");
  console.error("       npm run schedule:add -- --ai-topics [--limit 5]");
  console.error("       npm run schedule:add -- --redo [--limit 3]");
  process.exit(1);
}

const at = getArgValue(args, "--at");
if (!at) {
  console.error("缺少 --at <ISO时间>");
  process.exit(1);
}

const slot = (getArgValue(args, "--slot") ?? "custom") as TimeSlot;
const priority = Number(getArgValue(args, "--priority") ?? "5");
const tier = getArgValue(args, "--tier") as TopicTier | undefined;

const topic = addManualTopic(repo, idea, {priority, tier: tier ?? null});
const entry = repo.createEntry({
  topicId: topic.id,
  idea,
  scheduledAt: new Date(at).toISOString(),
  timeslot: slot,
});

console.log(`✅ 已排期:`);
console.log(`  topic   ${topic.id}`);
console.log(`  entry   ${entry.id}`);
console.log(`  idea    ${entry.idea}`);
console.log(`  at      ${entry.scheduledAt}`);
console.log(`  slot    ${entry.timeslot}`);
console.log(`  status  ${entry.status}`);
