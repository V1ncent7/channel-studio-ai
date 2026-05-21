/**
 * Regenerate voiceovers for existing UI jobs without regenerating images.
 *
 * For each job:
 * 1. Calls LLM to enrich voiceovers (80-130 chars each, knowledge-backed)
 * 2. Re-runs TTS for each scene
 * 3. Regenerates BGM
 * 4. Re-renders video via Remotion
 * 5. Re-generates cover image + WeChat description
 * 6. Updates draft JSON + UI jobs cache
 *
 * Usage:
 *   npx tsx src/scripts/regenerate-voiceover.ts --jobs <jobId1> <jobId2> ...
 */
import "../lib/env";
import {existsSync, readFileSync, writeFileSync} from "node:fs";
import {readFile, writeFile} from "node:fs/promises";
import path from "node:path";
import OpenAI from "openai";
import {synthesizeSpeechWithFallback} from "../lib/tts-engine";
import {humanizeVoiceoverText} from "../lib/tts-humanizer";
import {resolveVoiceProfile} from "../lib/voice-presets";
import {getMediaDurationInSeconds} from "../lib/media";
import {generateManifestBackgroundMusic} from "../lib/assets";
import {renderPlanToVideo} from "../lib/render";
import {composeCoverImage} from "../lib/cover-composer";
import {generateVideoDescription} from "../lib/video-description";
import {buildKnowledgeBrief} from "../lib/knowledge-base";
import type {VideoPlan, VideoScene} from "../types";
import type {DraftVideoResult} from "../lib/producer";

const JOB_CACHE_PATH = path.resolve("out", "ui-jobs-cache.json");

const args = process.argv.slice(2);
const jobsArgIdx = args.indexOf("--jobs");
const jobIds = jobsArgIdx >= 0 ? args.slice(jobsArgIdx + 1) : [];

if (jobIds.length === 0) {
  console.error("Usage: npx tsx src/scripts/regenerate-voiceover.ts --jobs <jobId1> <jobId2> ...");
  process.exit(1);
}

const createArkClient = (): {client: OpenAI; model: string} => {
  const apiKey = process.env.ARK_API_KEY;
  if (!apiKey) throw new Error("Missing ARK_API_KEY");
  const baseURL = process.env.ARK_BASE_URL ?? "https://ark.cn-beijing.volces.com/api/v3";
  const model = process.env.ARK_MODEL ?? "doubao-1-5-pro-256k-250115";
  return {client: new OpenAI({apiKey, baseURL}), model};
};

const enrichVoiceovers = async (plan: VideoPlan, topic: string): Promise<VideoPlan> => {
  const {client, model} = createArkClient();
  const knowledgeBrief = buildKnowledgeBrief(topic);
  const knowledgeClause = knowledgeBrief
    ? `\n\nKNOWLEDGE BASE (use as authoritative reference):\n${knowledgeBrief}`
    : "";

  const sceneSummaries = plan.scenes.map((s, i) =>
    `Scene ${i + 1} (id="${s.id}"): title="${s.title}", current voiceover="${s.voiceover}", imagePrompt="${s.imagePrompt.slice(0, 60)}..."`
  ).join("\n");

  const prompt = `You are a Chinese elderly wellness video scriptwriter. Rewrite the voiceovers for each scene to be SUBSTANTIALLY richer and longer, while keeping the same scene structure and meaning.

TOPIC: ${topic}
TITLE: ${plan.title}
${knowledgeClause}

CURRENT SCENES:
${sceneSummaries}

REQUIREMENTS:
- Each core scene voiceover MUST be 80-130 Chinese characters (currently they are only 18-32 chars — far too short!)
- Hook scene (scene 1): 40-60 chars, punchy and attention-grabbing
- CTA/closing scene (last scene): 40-60 chars, warm and action-oriented
- Core scenes (2 through N-1): 80-130 chars each with DEPTH:
  * Include a factual claim + a common misconception correction ("很多人以为……其实……")
  * Add a concrete daily-life example or anecdote
  * End with an actionable tip ("今晚就可以试试：……")
- Keep the language warm, conversational, elderly-friendly (no jargon)
- Each sentence should be under 25 chars with commas for natural pauses
- Do NOT change the scene IDs, titles, or number of scenes

Return ONLY a JSON array of objects: [{"id": "scene-id", "voiceover": "new voiceover text"}, ...]
No markdown, no explanation, just the JSON array.`;

  const response = await client.chat.completions.create({
    model,
    messages: [{role: "user", content: prompt}],
    temperature: 0.8,
    max_tokens: 4000
  });

  const content = response.choices[0]?.message?.content?.trim() ?? "[]";
  // Strip markdown code fences if present
  const jsonStr = content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();

  let enriched: Array<{id: string; voiceover: string}>;
  try {
    enriched = JSON.parse(jsonStr);
  } catch {
    console.error("Failed to parse LLM response:", jsonStr.slice(0, 200));
    throw new Error("LLM returned invalid JSON for voiceover enrichment");
  }

  const updatedScenes = plan.scenes.map((scene): VideoScene => {
    const match = enriched.find((e) => e.id === scene.id);
    if (match && match.voiceover.length > scene.voiceover.length) {
      return {...scene, voiceover: match.voiceover};
    }
    return scene;
  });

  return {...plan, scenes: updatedScenes};
};

const regenerateTts = async (plan: VideoPlan, voicePresetId: string): Promise<VideoPlan> => {
  const voiceProfile = resolveVoiceProfile(voicePresetId);
  console.log(`  TTS: using voice ${voiceProfile.label}`);

  const updatedScenes: VideoScene[] = [];
  for (let i = 0; i < plan.scenes.length; i++) {
    const scene = plan.scenes[i];
    const audioPath = path.resolve("public", scene.audioSrc!);
    const text = humanizeVoiceoverText(scene.voiceover, {
      seed: scene.id.length + scene.id.charCodeAt(0)
    });

    console.log(`  Scene ${i + 1}: "${text.slice(0, 40)}..." (${scene.voiceover.length} chars)`);

    const result = await synthesizeSpeechWithFallback(text, {voiceProfile});
    writeFileSync(audioPath, result.audioBuffer);

    const duration = await getMediaDurationInSeconds(audioPath);
    const actualDuration = Math.max(result.durationInSeconds, duration);

    updatedScenes.push({
      ...scene,
      actualAudioDurationInSeconds: actualDuration,
      subtitleSegments: result.subtitleSegments,
      durationInSeconds: Number((actualDuration + 0.5).toFixed(2))
    });
    console.log(`    -> ${actualDuration.toFixed(1)}s audio, ${(actualDuration + 0.5).toFixed(1)}s scene`);
  }

  return {...plan, scenes: updatedScenes};
};

const processJob = async (jobId: string): Promise<void> => {
  const draftPath = path.resolve("out", `${jobId}-draft.json`);
  if (!existsSync(draftPath)) {
    console.error(`Draft not found: ${draftPath}`);
    return;
  }

  console.log(`\n========== Processing ${jobId} ==========`);
  const draft = JSON.parse(readFileSync(draftPath, "utf8"));
  const plan: VideoPlan = draft.plan;
  const topic: string = draft.idea ?? plan.title;
  const voicePresetId: string = draft.voicePresetId ?? "professional_female";
  const assetOutputDir: string = draft.assetOutputDir;
  const format = draft.format ?? "portrait";

  console.log(`Topic: ${topic}`);
  console.log(`Current voiceover lengths: ${plan.scenes.map((s: VideoScene) => s.voiceover.length)}`);

  // Step 1: Enrich voiceovers via LLM
  console.log("\n[1/5] Enriching voiceovers via LLM...");
  const enrichedPlan = await enrichVoiceovers(plan, topic);
  console.log(`New voiceover lengths: ${enrichedPlan.scenes.map((s: VideoScene) => s.voiceover.length)}`);

  // Step 2: Regenerate TTS
  console.log("\n[2/5] Regenerating TTS...");
  const ttsUpdatedPlan = await regenerateTts(enrichedPlan, voicePresetId);
  const totalDuration = ttsUpdatedPlan.scenes.reduce((sum: number, s: VideoScene) => sum + s.durationInSeconds, 0);
  console.log(`Total duration: ${totalDuration.toFixed(1)}s`);

  // Step 3: Regenerate BGM
  console.log("\n[3/5] Regenerating BGM...");
  const bgmSrc = await generateManifestBackgroundMusic({
    plan: ttsUpdatedPlan,
    outputDir: assetOutputDir
  });
  const finalPlan: VideoPlan = {...ttsUpdatedPlan, bgmSrc};
  console.log(`BGM: ${bgmSrc}`);

  // Step 4: Render video
  console.log("\n[4/5] Rendering video...");
  const outputVideoPath = path.resolve("out", `${jobId}.mp4`);
  const videoPath = await renderPlanToVideo(finalPlan, format, outputVideoPath);
  console.log(`Video: ${videoPath}`);

  // Step 5: Generate cover + description
  console.log("\n[5/5] Generating cover + description...");
  const coverOutputPath = path.resolve("out", `${jobId}-cover.png`);
  const firstSceneImage = finalPlan.scenes.find((s) => s.imageSrc)?.imageSrc;

  const [coverResult, descResult] = await Promise.allSettled([
    firstSceneImage
      ? composeCoverImage({
          sourceImagePath: firstSceneImage,
          outputPath: coverOutputPath,
          title: finalPlan.title,
          subtitle: finalPlan.subtitle
        })
      : Promise.resolve(""),
    generateVideoDescription({plan: finalPlan})
  ]);

  const coverPath = coverResult.status === "fulfilled" ? coverResult.value : "";
  const description = descResult.status === "fulfilled" ? descResult.value : "";
  console.log(`Cover: ${coverPath}`);
  console.log(`Description: ${description}`);

  // Update draft JSON
  draft.plan = finalPlan;
  if (draft.manifest) {
    draft.manifest.bgmSrc = bgmSrc;
  }
  writeFileSync(draftPath, JSON.stringify(draft, null, 2));

  // Update plan files
  const planPath = path.resolve("out", `${jobId}-plan.json`);
  const enrichedPlanPath = path.resolve("out", `${jobId}-plan-with-assets.json`);
  writeFileSync(planPath, JSON.stringify(finalPlan, null, 2));
  if (existsSync(enrichedPlanPath)) {
    writeFileSync(enrichedPlanPath, JSON.stringify(finalPlan, null, 2));
  }

  // Update UI jobs cache
  if (existsSync(JOB_CACHE_PATH)) {
    try {
      const cache = JSON.parse(readFileSync(JOB_CACHE_PATH, "utf8"));
      for (const job of cache) {
        if (job.id === jobId && job.result) {
          job.result.draft.plan = finalPlan;
          job.result.videoPath = videoPath;
          job.result.coverImagePath = coverPath;
          job.result.description = description;
          if (job.result.draft.manifest) {
            job.result.draft.manifest.bgmSrc = bgmSrc;
          }
          job.status = "succeeded";
          job.updatedAt = new Date().toISOString();
        }
      }
      writeFileSync(JOB_CACHE_PATH, JSON.stringify(cache, null, 2));
      console.log("UI jobs cache updated.");
    } catch (err) {
      console.warn("Failed to update UI jobs cache:", err);
    }
  }

  console.log(`\n========== ${jobId} DONE ==========`);
};

// Process all jobs sequentially
(async () => {
  for (const jobId of jobIds) {
    try {
      await processJob(jobId);
    } catch (err) {
      console.error(`Failed to process ${jobId}:`, err);
    }
  }
  console.log("\nAll jobs processed.");
})();
