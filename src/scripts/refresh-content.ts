/**
 * Refresh copy, TTS voiceovers, BGM, video, cover image and description
 * for one or more existing UI jobs — without regenerating scene images.
 *
 * Usage:
 *   npx tsx src/scripts/refresh-content.ts <jobId> [jobId2 ...]
 *
 * Example:
 *   npx tsx src/scripts/refresh-content.ts ui-job-1776093125586-bq4czf
 */
import "../lib/env";
import {readFileSync, writeFileSync} from "fs";
import {writeFile} from "node:fs/promises";
import path from "path";
import {generateVideoPlan} from "../lib/openai";
import {synthesizeSpeechWithFallback} from "../lib/tts-engine";
import {resolveVoiceProfile, deriveScenePaddingConfig} from "../lib/voice-presets";
import {humanizeVoiceoverText} from "../lib/tts-humanizer";
import {getMediaDurationInSeconds} from "../lib/media";
import {generateManifestBackgroundMusic} from "../lib/assets";
import {renderPlanToVideo} from "../lib/render";
import {composeCoverImage} from "../lib/cover-composer";
import {generateVideoDescription} from "../lib/video-description";
import type {VideoDraft, VideoPlan} from "../types";

const jobIds = process.argv.slice(2).filter((a) => a.startsWith("ui-job-"));

if (jobIds.length === 0) {
  console.error("Usage: npx tsx src/scripts/refresh-content.ts <jobId> [jobId2 ...]");
  process.exit(1);
}

for (const jobId of jobIds) {
  await refreshJob(jobId);
}

async function refreshJob(jobId: string): Promise<void> {
  const draftPath = path.resolve("out", `${jobId}-draft.json`);
  const planWithAssetsPath = path.resolve("out", `${jobId}-plan-with-assets.json`);
  const outputVideoPath = path.resolve("out", `${jobId}.mp4`);

  console.log(`\n${"=".repeat(60)}`);
  console.log(`Refreshing job: ${jobId}`);
  console.log(`${"=".repeat(60)}`);

  // ── 1. Load existing draft ──────────────────────────────────────
  const draft: VideoDraft = JSON.parse(readFileSync(draftPath, "utf8"));
  const idea = draft.idea;
  const format = draft.format ?? "portrait";
  const voicePresetId = draft.voicePresetId;
  const contentPresetId = draft.contentPresetId;
  const topicTemplateId = draft.topicTemplateId;
  const assetOutputDir = draft.assetOutputDir;

  if (!assetOutputDir) {
    throw new Error(`No assetOutputDir found in draft for ${jobId}`);
  }

  console.log(`\nIdea: ${idea}`);
  console.log(`Scenes: ${draft.plan.scenes.length}, voice: ${voicePresetId ?? "default"}`);

  // ── 2. Re-generate plan (new copy / voiceover texts) ───────────
  console.log("\n[1/5] Regenerating copy via LLM...");
  const newPlan: VideoPlan = await generateVideoPlan(idea, {
    provider: draft.provider,
    contentPresetId,
    topicTemplateId
  });

  // Merge new voiceover texts into existing plan, preserving imageSrc/audioSrc
  const oldScenes = draft.plan.scenes;
  const newScenes = newPlan.scenes;
  const mergedScenes = oldScenes.map((oldScene, i) => {
    const newScene = newScenes[i] ?? newScenes[newScenes.length - 1];
    return {
      ...oldScene,
      // Update copy fields from new plan
      title: newScene.title,
      summary: newScene.summary,
      voiceover: newScene.voiceover,
      bullets: newScene.bullets,
      // Preserve existing image/audio assets
      imageSrc: oldScene.imageSrc,
      audioSrc: oldScene.audioSrc
    };
  });

  // Build merged plan (take structural fields from new plan, scenes from merge)
  const mergedPlan: VideoPlan = {
    ...draft.plan,
    title: newPlan.title,
    subtitle: newPlan.subtitle,
    hook: newPlan.hook,
    callToAction: newPlan.callToAction,
    commentHookQuestion: newPlan.commentHookQuestion,
    scenes: mergedScenes
  };

  draft.plan = mergedPlan;

  // ── 3. Re-synthesize TTS for all scenes ────────────────────────
  console.log("\n[2/5] Re-synthesizing TTS voiceovers...");
  const voiceProfile = resolveVoiceProfile(voicePresetId);
  const paddingConfig = deriveScenePaddingConfig(voiceProfile);

  for (let i = 0; i < draft.plan.scenes.length; i++) {
    const scene = draft.plan.scenes[i];
    if (!scene.audioSrc) {
      console.log(`  Scene ${i + 1}: no audioSrc, skipping`);
      continue;
    }
    const audioPath = path.resolve("public", scene.audioSrc);
    const text = humanizeVoiceoverText(scene.voiceover, {
      seed: scene.id.length + scene.id.charCodeAt(0)
    });

    process.stdout.write(`  Scene ${i + 1}: "${text.slice(0, 40)}..." `);

    const result = await synthesizeSpeechWithFallback(text, {voiceProfile});
    writeFileSync(audioPath, result.audioBuffer);

    const duration = await getMediaDurationInSeconds(audioPath);
    scene.actualAudioDurationInSeconds = Math.max(result.durationInSeconds, duration);
    scene.subtitleSegments = result.subtitleSegments;
    scene.durationInSeconds = Number(
      (scene.actualAudioDurationInSeconds + paddingConfig.audioTailBufferSec).toFixed(2)
    );

    console.log(`→ ${duration.toFixed(1)}s`);
  }

  // ── 4. Regenerate BGM ──────────────────────────────────────────
  console.log("\n[3/5] Regenerating BGM...");
  const bgmSrc = await generateManifestBackgroundMusic({
    plan: draft.plan,
    outputDir: assetOutputDir
  });
  draft.plan = {...draft.plan, bgmSrc};
  if (draft.manifest) {
    draft.manifest.bgmSrc = bgmSrc;
    draft.manifest.generatedAt = new Date().toISOString();
  }
  console.log(`  BGM: ${bgmSrc}`);

  // ── 5. Re-render video ─────────────────────────────────────────
  console.log("\n[4/5] Re-rendering video...");
  const videoPath = await renderPlanToVideo(draft.plan, format, outputVideoPath);
  console.log(`  Video: ${videoPath}`);

  // ── 6. Re-generate cover image + description ───────────────────
  console.log("\n[5/5] Re-generating cover image and description...");
  const stem = jobId;
  const coverOutputPath = path.resolve("out", `${stem}-cover.png`);
  const firstSceneImage = draft.plan.scenes.find((s) => s.imageSrc)?.imageSrc;

  const [coverResult, descResult] = await Promise.allSettled([
    firstSceneImage
      ? composeCoverImage({
          sourceImagePath: firstSceneImage,
          outputPath: coverOutputPath,
          title: draft.plan.title,
          subtitle: draft.plan.subtitle
        })
      : Promise.resolve(""),
    generateVideoDescription({plan: draft.plan})
  ]);

  const coverPath =
    coverResult.status === "fulfilled" && coverResult.value ? coverResult.value : undefined;
  const description =
    descResult.status === "fulfilled" && descResult.value ? descResult.value : undefined;

  if (coverPath) {
    console.log(`  Cover: ${coverPath}`);
  } else {
    console.log(`  Cover: failed (${coverResult.status === "rejected" ? coverResult.reason : "empty"})`);
  }
  if (description) {
    console.log(`  Description: ${description.slice(0, 60)}...`);
  }

  // ── 7. Persist updated artifacts ──────────────────────────────
  const planPath = path.resolve("out", `${jobId}-plan.json`);
  await writeFile(planPath, `${JSON.stringify(draft.plan, null, 2)}\n`, "utf8");
  await writeFile(planWithAssetsPath, `${JSON.stringify(draft.plan, null, 2)}\n`, "utf8");
  await writeFile(draftPath, `${JSON.stringify(draft, null, 2)}\n`, "utf8");

  console.log(`\n✓ ${jobId} refreshed`);
  console.log(`  Plan: ${planPath}`);
  console.log(`  Draft: ${draftPath}`);
  console.log(`  Video: ${outputVideoPath}`);
  if (coverPath) {
    console.log(`  Cover: ${coverPath}`);
  }
}
