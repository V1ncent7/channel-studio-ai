/**
 * Post-Generation Quality Gate — opt-in vision-based asset validation.
 *
 * After image assets are generated, this module uses a vision-capable LLM to verify:
 * - Character appearance matches the character bible
 * - Setting matches the scene description
 * - Image content is relevant to the voiceover
 * - Visual quality is acceptable (composition, lighting, clarity)
 *
 * Gated by QUALITY_GATE_ENABLED=true to avoid unnecessary API costs.
 * When disabled, returns undefined (skip). When enabled, scores each scene
 * and flags weak assets for selective regeneration.
 */

import {existsSync, readFileSync} from "node:fs";
import path from "node:path";
import type {CharacterBible} from "./character-workshop";
import type {ScriptProvider} from "./openai";
import {createOpenAIClient} from "./openai";
import {CONFIG} from "./config";
import type {TraceWriter} from "./trace";
import type {VideoPlan, AssetManifest} from "../types";

// ── Types ───────────────────────────────────────────────────

export type AssetQualityScore = {
  sceneId: string;
  characterMatch: number;
  settingMatch: number;
  contentRelevance: number;
  visualQuality: number;
  overallScore: number;
  issues: string[];
  shouldRegenerate: boolean;
};

export type AssetQualityReport = {
  scores: AssetQualityScore[];
  weakSceneIds: string[];
  averageScore: number;
};

// ── Configuration ───────────────────────────────────────────

export const isQualityGateEnabled = (): boolean => {
  // Default OFF — vision-based checks are expensive (1 LLM call per scene).
  // Seedream image quality is generally stable; enable explicitly when needed.
  return process.env.QUALITY_GATE_ENABLED === "true";
};

/** Scenes scoring below this are flagged for regeneration. Env: QUALITY_GATE_THRESHOLD (default 40). */
const getRegenerationThreshold = (): number =>
  Number(process.env.QUALITY_GATE_THRESHOLD ?? "40");

/** Max scenes to flag per run. Prevents runaway regeneration costs. Env: QUALITY_GATE_MAX_FIXES (default 3). */
const getMaxFixes = (): number =>
  Number(process.env.QUALITY_GATE_MAX_FIXES ?? "3");

// ── Main assessment ─────────────────────────────────────────

export const assessGeneratedAssets = async ({
  plan,
  manifest,
  characterBible,
  provider,
  publicDir,
  trace
}: {
  plan: VideoPlan;
  manifest: AssetManifest;
  characterBible?: CharacterBible;
  provider: ScriptProvider;
  publicDir: string;
  trace?: TraceWriter;
}): Promise<AssetQualityReport | undefined> => {
  if (!isQualityGateEnabled()) {
    return undefined;
  }

  // Vision quality gate requires a vision-capable LLM client.
  // Prefer OpenAI (GPT-4o multimodal); fall back to Ark vision model.
  const useArk = !process.env.OPENAI_API_KEY && Boolean(process.env.ARK_API_KEY);
  if (!process.env.OPENAI_API_KEY && !process.env.ARK_API_KEY) {
    await trace?.log("quality-gate.skip", "Quality gate enabled but no OPENAI_API_KEY or ARK_API_KEY for vision.");
    return undefined;
  }

  const client = useArk ? null : createOpenAIClient();
  const arkBaseUrl = CONFIG.arkBaseUrl;
  const arkApiKey = process.env.ARK_API_KEY ?? "";
  const arkVisionModel = process.env.ARK_VISION_MODEL ?? process.env.ARK_MODEL ?? "doubao-1-5-vision-pro-250328";
  const concurrency = CONFIG.assetConcurrency;
  const scores: AssetQualityScore[] = [];

  await trace?.log("quality-gate.start", "Starting post-generation quality assessment.", {
    sceneCount: plan.scenes.length
  });

  const assetMap = new Map(manifest.assets.map((a) => [a.sceneId, a]));

  // Process scenes in batches
  const sceneEntries = plan.scenes.map((scene, index) => ({scene, index}));

  for (let batchStart = 0; batchStart < sceneEntries.length; batchStart += concurrency) {
    const batch = sceneEntries.slice(batchStart, batchStart + concurrency);

    const batchResults = await Promise.allSettled(
      batch.map(async ({scene, index}) => {
        const asset = assetMap.get(scene.id);
        if (!asset?.imageSrc) {
          return {
            sceneId: scene.id,
            characterMatch: 0,
            settingMatch: 0,
            contentRelevance: 0,
            visualQuality: 0,
            overallScore: 0,
            issues: ["图片资源缺失"],
            shouldRegenerate: true
          } satisfies AssetQualityScore;
        }

        const imagePath = path.join(publicDir, asset.imageSrc);
        if (!existsSync(imagePath)) {
          return {
            sceneId: scene.id,
            characterMatch: 0,
            settingMatch: 0,
            contentRelevance: 0,
            visualQuality: 0,
            overallScore: 0,
            issues: ["图片文件不存在"],
            shouldRegenerate: true
          } satisfies AssetQualityScore;
        }

        try {
          const imageBase64 = readFileSync(imagePath).toString("base64");
          const mimeType = imagePath.endsWith(".png") ? "image/png" : "image/jpeg";

          const characterContext = characterBible
            ? `Expected character: ${characterBible.consistencyAnchor}`
            : "No character bible provided.";

          const visionPromptText = [
            "Score this generated image for a Chinese elder-targeted short video.",
            "Rate each dimension 0-100:",
            "1. characterMatch: Does the person match the expected character description?",
            "2. settingMatch: Does the setting match the scene description?",
            "3. contentRelevance: Is the image relevant to the voiceover content?",
            "4. visualQuality: Is the composition, lighting, and clarity good?",
            "",
            `Scene ${index + 1}: ${scene.title}`,
            `Voiceover: ${scene.voiceover}`,
            `Expected image: ${scene.imagePrompt}`,
            characterContext,
            "",
            "Respond ONLY with JSON: {characterMatch, settingMatch, contentRelevance, visualQuality, issues: string[]}"
          ].join("\n");

          let text = "";
          if (client) {
            // OpenAI path
            const response = await client.responses.create({
              model: process.env.OPENAI_VISION_MODEL ?? "gpt-4o-mini",
              input: [
                {
                  role: "user",
                  content: [
                    {type: "input_text", text: visionPromptText},
                    {
                      type: "input_image",
                      image_url: `data:${mimeType};base64,${imageBase64}`,
                      detail: "low" as const
                    }
                  ]
                }
              ]
            });
            text = response.output_text ?? "";
          } else {
            // Ark vision fallback
            const arkResponse = await fetch(`${arkBaseUrl}/chat/completions`, {
              method: "POST",
              signal: AbortSignal.timeout(60_000),
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${arkApiKey}`
              },
              body: JSON.stringify({
                model: arkVisionModel,
                messages: [
                  {
                    role: "user",
                    content: [
                      {type: "text", text: visionPromptText},
                      {type: "image_url", image_url: {url: `data:${mimeType};base64,${imageBase64}`, detail: "low"}}
                    ]
                  }
                ],
                max_tokens: 512
              })
            });
            if (!arkResponse.ok) {
              throw new Error(`Ark vision failed (${arkResponse.status}): ${await arkResponse.text()}`);
            }
            const arkPayload = await arkResponse.json() as {choices?: Array<{message?: {content?: string}}>};
            text = arkPayload.choices?.[0]?.message?.content ?? "";
          }
          const jsonMatch = text.match(/\{[\s\S]*\}/);
          if (!jsonMatch) {
            throw new Error("Vision model did not return valid JSON.");
          }

          const parsed = JSON.parse(jsonMatch[0]) as {
            characterMatch?: number;
            settingMatch?: number;
            contentRelevance?: number;
            visualQuality?: number;
            issues?: string[];
          };

          const cm = Math.max(0, Math.min(100, parsed.characterMatch ?? 50));
          const sm = Math.max(0, Math.min(100, parsed.settingMatch ?? 50));
          const cr = Math.max(0, Math.min(100, parsed.contentRelevance ?? 50));
          const vq = Math.max(0, Math.min(100, parsed.visualQuality ?? 50));
          const overall = Math.round(cm * 0.3 + sm * 0.2 + cr * 0.3 + vq * 0.2);

          return {
            sceneId: scene.id,
            characterMatch: cm,
            settingMatch: sm,
            contentRelevance: cr,
            visualQuality: vq,
            overallScore: overall,
            issues: parsed.issues ?? [],
            shouldRegenerate: overall < getRegenerationThreshold()
          } satisfies AssetQualityScore;
        } catch (error) {
          await trace?.log("quality-gate.scene-error", `Scene ${scene.id} assessment failed.`, {
            error: error instanceof Error ? error.message : String(error)
          });

          return {
            sceneId: scene.id,
            characterMatch: 0,
            settingMatch: 0,
            contentRelevance: 0,
            visualQuality: 0,
            overallScore: 0,
            issues: ["质量评估失败，标记为重新生成"],
            shouldRegenerate: true
          } satisfies AssetQualityScore;
        }
      })
    );

    for (const result of batchResults) {
      if (result.status === "fulfilled") {
        scores.push(result.value);
      }
      // rejected case is already handled by the inner try-catch; skip unknowns
    }
  }

  const weakSceneIds = scores
    .filter((s) => s.shouldRegenerate)
    .sort((a, b) => a.overallScore - b.overallScore) // worst first
    .slice(0, getMaxFixes())
    .map((s) => s.sceneId);
  const averageScore = scores.length > 0
    ? Math.round(scores.reduce((sum, s) => sum + s.overallScore, 0) / scores.length)
    : 0;

  const report: AssetQualityReport = {scores, weakSceneIds, averageScore};

  await trace?.log("quality-gate.done", "Quality assessment complete.", {
    averageScore,
    weakSceneCount: weakSceneIds.length
  });

  return report;
};
