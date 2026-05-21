import "../lib/env";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import path from "node:path";
import {getArgValue, getPlainTextArg} from "../lib/args";
import {generateAssetsForPlan} from "../lib/assets";
import {generateVideoPlan} from "../lib/openai";
import {createRunLogger, newRunId} from "../lib/generation-logger";
import {videoPlanSchema} from "../schema";
import type {RenderFormat} from "../types";

const args = process.argv.slice(2);
const planPathArg = getArgValue(args, "--plan");
const outputArg = getArgValue(args, "--output");
const format = (getArgValue(args, "--format") ?? "portrait") as RenderFormat;
const plainIdea = getPlainTextArg(args, ["--plan", "--output", "--format", "--video-scenes"]);
const enableVideo = args.includes("--with-seedance");
const videoSceneLimit = Number(getArgValue(args, "--video-scenes") ?? "2");

if (!planPathArg && !plainIdea) {
  console.error("Usage: npm run assets -- <idea> [--format portrait] [--output out/assets.json]");
  process.exit(1);
}

const outputPath = path.resolve(outputArg ?? path.join("out", `${format}-assets.json`));
await mkdir(path.dirname(outputPath), {recursive: true});

// Reuse the plan's runId if available so telemetry stays in one file per run.
const loadedPlan = planPathArg
  ? videoPlanSchema.parse(JSON.parse(await readFile(path.resolve(planPathArg), "utf8")))
  : undefined;

const runId = loadedPlan?.generationLineage?.runId ?? newRunId();
const log = createRunLogger(runId);
const startMs = Date.now();

log.event({
  step: "topic.resolved",
  status: "completed",
  input: {planPathArg, idea: plainIdea, format, enableVideo}
});

const plan =
  loadedPlan ??
  (await log.timed("plan.generating", {idea: plainIdea}, () => generateVideoPlan(plainIdea)));

if (!loadedPlan) {
  log.event({
    step: "plan.completed",
    status: "completed",
    output: {title: plan.title, sceneCount: plan.scenes.length}
  });
}

const manifest = await log.timed(
  "assets.generating",
  {format, enableVideo, videoSceneLimit, sceneCount: plan.scenes.length},
  () =>
    generateAssetsForPlan(plan, format, {
      enableVideo,
      videoSceneLimit
    })
);

log.event({
  step: "assets.completed",
  status: "completed",
  output: {sceneCount: manifest.assets.length}
});

await writeFile(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

log.finalize({
  totalSteps: 3,
  totalLatencyMs: Date.now() - startMs,
  failed: 0
});

console.log(`Saved assets manifest to ${outputPath}`);
console.log(`Telemetry: ${log.filePath}`);
