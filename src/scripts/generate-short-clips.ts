/**
 * Generate short clips (30s) from an existing full video plan.
 *
 * Each core scene becomes a standalone short clip with:
 * - Minimal intro (0.4s)
 * - Single scene content
 * - Abbreviated CTA outro (3s)
 *
 * Usage:
 *   npx tsx src/scripts/generate-short-clips.ts --plan out/portrait-plan.json
 *
 * Output:
 *   out/short-clips/scene-01.json
 *   out/short-clips/scene-02.json
 *   ...
 */

import {readFileSync, mkdirSync, writeFileSync} from "node:fs";
import path from "node:path";
import type {VideoPlan} from "../types";

const args = process.argv.slice(2);
const planFlag = args.indexOf("--plan");
if (planFlag === -1 || !args[planFlag + 1]) {
  console.error("Usage: npx tsx src/scripts/generate-short-clips.ts --plan <path-to-plan.json>");
  process.exit(1);
}

const planPath = path.resolve(args[planFlag + 1]);
let plan: VideoPlan;
try {
  plan = JSON.parse(readFileSync(planPath, "utf8")) as VideoPlan;
} catch (err) {
  console.error(`无法读取或解析计划文件: ${planPath}`);
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}

if (!Array.isArray(plan.scenes) || plan.scenes.length === 0) {
  console.error("计划文件中 scenes 数组为空或缺失。");
  process.exit(1);
}

const outputDir = path.resolve("out", "short-clips");
mkdirSync(outputDir, {recursive: true});

// Extract core scenes (skip hook scene 0 and CTA scene N-1)
const coreScenes = plan.scenes.slice(1, -1);
const hookScene = plan.scenes[0];
const ctaScene = plan.scenes.at(-1);

if (coreScenes.length === 0) {
  console.error("Plan has no core scenes to extract.");
  process.exit(1);
}

const clips: Array<{filename: string; title: string; duration: number}> = [];

for (let i = 0; i < coreScenes.length; i++) {
  const scene = coreScenes[i];

  // Build a mini-plan: abbreviated hook + core scene + abbreviated CTA
  const miniHook = hookScene
    ? {
        ...hookScene,
        voiceover: hookScene.voiceover.slice(0, 30) + "...",
        durationInSeconds: Math.min(hookScene.durationInSeconds, 4)
      }
    : undefined;

  const miniCta = ctaScene
    ? {
        ...ctaScene,
        voiceover: "记得收藏转发给家人哦。",
        durationInSeconds: 3
      }
    : undefined;

  const miniScenes = [
    ...(miniHook ? [miniHook] : []),
    scene,
    ...(miniCta ? [miniCta] : [])
  ];

  const clipPlan: VideoPlan = {
    ...plan,
    title: `${plan.title} | ${scene.title}`,
    subtitle: scene.summary,
    scenes: miniScenes
  };

  const totalDuration = miniScenes.reduce((sum, s) => sum + s.durationInSeconds, 0);
  const filename = `scene-${String(i + 1).padStart(2, "0")}.json`;
  const outputPath = path.join(outputDir, filename);

  writeFileSync(outputPath, JSON.stringify(clipPlan, null, 2), "utf8");
  clips.push({filename, title: scene.title, duration: totalDuration});
}

console.log(`Generated ${clips.length} short clips in ${outputDir}:`);
for (const clip of clips) {
  console.log(`  ${clip.filename} — ${clip.title} (${clip.duration.toFixed(1)}s)`);
}
console.log("\nTo render a clip:");
console.log(`  npm run render:video -- --plan ${outputDir}/scene-01.json --format portrait --output out/short-01.mp4`);
