/**
 * Run the schedule — pick the earliest due `pending` entry, produce its
 * video, move it to `ready`, then hand off to the uploader (Phase A or B).
 *
 * Single-shot by default. Pass `--daemon` to loop every 5 minutes.
 *
 * Usage:
 *   npm run schedule:run                      # process next due, once
 *   npm run schedule:run -- --id sched_xxx    # force-run a specific entry
 *   npm run schedule:run -- --daemon          # poll loop (dev-only)
 *   npm run schedule:run -- --dry-run         # don't call produce, just advance status
 */
import "../lib/env";
import {getArgValue} from "../lib/args";
import {createScheduleRepo} from "../lib/schedule/schedule-repo";
import {resolveUploader} from "../lib/schedule/uploader-interface";
import type {ScheduleEntry} from "../lib/schedule/types";

const args = process.argv.slice(2);
const forcedId = getArgValue(args, "--id");
const dryRun = args.includes("--dry-run");
const daemon = args.includes("--daemon");
const now = (): Date => new Date();

const repo = createScheduleRepo();
const uploader = resolveUploader();

const pickDueEntry = (): ScheduleEntry | null => {
  if (forcedId) {
    const e = repo.getEntry(forcedId);
    if (!e) throw new Error(`Entry not found: ${forcedId}`);
    return e;
  }
  const pending = repo.listEntries({status: "pending"});
  return pending.find((e) => new Date(e.scheduledAt) <= now()) ?? null;
};

const runProduceForEntry = async (entry: ScheduleEntry): Promise<{runId: string; bundleDir: string; videoPath?: string}> => {
  // Keep subprocess call lightweight — spawn `npm run produce` so we re-use
  // the exact invocation path users know. For dry-run, fabricate a fake id.
  if (dryRun) {
    const runId = `dryrun-${Date.now()}`;
    return {runId, bundleDir: `out/publish/${runId}`, videoPath: undefined};
  }
  const {spawn} = await import("node:child_process");
  const child = spawn("npm", ["run", "produce", "--", entry.idea, "--format", "portrait"], {
    stdio: "inherit",
    env: process.env,
  });
  const exit: number = await new Promise((resolve) => child.on("close", (code) => resolve(code ?? 1)));
  if (exit !== 0) throw new Error(`produce exited ${exit}`);

  // Find newest bundle dir — produce writes to out/publish/<runId>
  const {readdirSync, statSync} = await import("node:fs");
  const base = "out/publish";
  const runs = readdirSync(base)
    .map((name) => ({name, mtime: statSync(`${base}/${name}`).mtimeMs}))
    .sort((a, b) => b.mtime - a.mtime);
  if (runs.length === 0) throw new Error("No publish bundle produced.");
  const runId = runs[0].name;
  return {runId, bundleDir: `${base}/${runId}`, videoPath: `${base}/${runId}/video.mp4`};
};

const processOne = async (entry: ScheduleEntry): Promise<void> => {
  console.log(`\n🚀 处理条目 ${entry.id}: ${entry.idea}`);

  // pending → generating
  repo.transition(entry.id, "generating", {}, "schedule-run picked up");

  let produced: {runId: string; bundleDir: string; videoPath?: string};
  try {
    produced = await runProduceForEntry(entry);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    repo.transition(entry.id, "failed", {failureReason: msg}, "produce step failed");
    console.error(`❌ 生成失败: ${msg}`);
    return;
  }

  // generating → ready
  repo.transition(
    entry.id,
    "ready",
    {runId: produced.runId, bundleDir: produced.bundleDir},
    "produce completed"
  );
  console.log(`  ✓ 生成完成: ${produced.bundleDir}`);

  // ready → publishing → (published in Phase B, or ready for manual in Phase A)
  repo.transition(entry.id, "publishing", {}, "handoff to uploader");
  try {
    const result = await uploader.upload({bundleDir: produced.bundleDir});
    if (uploader.kind === "manual-assist") {
      // Phase A: leave status at publishing; the human will run schedule:publish
      // to transition to published with feedId.
      console.log(`\n${result.guide ?? ""}\n`);
      console.log(`⏸  条目 ${entry.id} 现在是 "publishing" 状态，等你手动发布后回填 feedId:`);
      console.log(`   npm run schedule:publish -- --id ${entry.id} --feed-id <feedId>\n`);
    } else {
      // Phase B: automated uploader returned final state
      if (result.success && result.feedId) {
        repo.transition(
          entry.id,
          "published",
          {feedId: result.feedId, wechatTitle: result.wechatTitle, publishedAt: new Date().toISOString()},
          "automated upload completed"
        );
        console.log(`🏁 自动发布成功: feedId=${result.feedId}`);
      } else {
        repo.transition(entry.id, "failed", {failureReason: result.message}, "automated upload failed");
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    repo.transition(entry.id, "failed", {failureReason: msg}, "uploader threw");
    console.error(`❌ 上传失败: ${msg}`);
  }
};

const runOnce = async (): Promise<boolean> => {
  const entry = pickDueEntry();
  if (!entry) {
    console.log("🌤  当前没有到期的 pending 条目");
    return false;
  }
  await processOne(entry);
  return true;
};

const main = async (): Promise<void> => {
  if (!daemon) {
    await runOnce();
    return;
  }
  console.log("🔁 daemon 模式启动，每 5 分钟轮询一次");
  // simple polling loop — fine for solo operator
  /* eslint-disable no-constant-condition */
  while (true) {
    try {
      await runOnce();
    } catch (err) {
      console.error("daemon 周期异常:", err);
    }
    await new Promise((r) => setTimeout(r, 5 * 60 * 1000));
  }
};

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
