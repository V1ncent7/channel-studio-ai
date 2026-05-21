import "../lib/env";
import {readFile} from "node:fs/promises";
import path from "node:path";
import {getArgValue, getPlainTextArg} from "../lib/args";
import {mergePlanWithAssets} from "../lib/assets";
import {generateVideoPlan} from "../lib/openai";
import {renderPlanToVideo} from "../lib/render";
import {deriveScenePaddingConfig, resolveVoiceProfile} from "../lib/voice-presets";
import {videoPlanSchema} from "../schema";
import type {AssetManifest, RenderFormat} from "../types";

const args = process.argv.slice(2);
const planPathArg = getArgValue(args, "--plan");
const assetsPathArg = getArgValue(args, "--assets");
const outputArg = getArgValue(args, "--output");
const format: RenderFormat = "portrait";
const plainIdea = getPlainTextArg(args, ["--output", "--plan", "--assets"]);

if (!planPathArg && !plainIdea) {
  console.error(
    "Usage: npm run render:video -- <idea> [--format portrait] [--assets out/assets.json] [--output out/video.mp4]"
  );
  process.exit(1);
}

const basePlan = planPathArg
  ? videoPlanSchema.parse(JSON.parse(await readFile(path.resolve(planPathArg), "utf8")))
  : await generateVideoPlan(plainIdea);

const finalPlan = assetsPathArg
  ? mergePlanWithAssets(
      basePlan,
      JSON.parse(await readFile(path.resolve(assetsPathArg), "utf8")) as AssetManifest,
      deriveScenePaddingConfig(resolveVoiceProfile())
    )
  : basePlan;

const renderedPath = await renderPlanToVideo(finalPlan, format, outputArg);
console.log(`Rendered video to ${renderedPath}`);
