/**
 * Autonomous High-Risk Scene Resolver — iterative react loop that
 * detects, fixes, and re-generates until quality threshold is met.
 *
 * Strategy escalation across iterations:
 * - Iteration 1-2: Image prompt keyword injection + asset regeneration
 * - Iteration 3: LLM-assisted voiceover + imagePrompt rewrite (escalation)
 *
 * Replaces the one-shot autoResolveHighRiskScenes() in producer.ts.
 */

import {
  generateSceneAsset,
  mergeSceneWithAsset,
  mergePlanWithAssets
} from "./assets";
import {
  getHighRiskSceneIds,
  rebuildDraftReviews,
  buildSceneAssetSignature
} from "./consistency";
import {createOpenAIClient} from "./openai";
import {CONFIG} from "./config";
import {applyDraftReviewPolicy} from "./review-policy";
import type {TraceWriter} from "./trace";
import {deriveScenePaddingConfig, resolveVoiceProfile} from "./voice-presets";
import type {
  AssetManifest,
  RenderFormat,
  SceneAsset,
  VideoDraft,
  VideoPlan,
  AssetGenerationOptions
} from "../types";

const MAX_RESOLVE_ITERATIONS = 1;

type ResolverContext = {
  format: RenderFormat;
  outputDir: string;
  options: AssetGenerationOptions;
  trace?: TraceWriter;
  onProgress?: (message: string) => Promise<void>;
};

/**
 * Fix image prompts by rewriting them via LLM to naturally incorporate missing keywords.
 * Replaces the old naive keyword-append strategy which broke prompt semantics.
 */
const fixImagePromptsViaLLM = async (
  draft: VideoDraft,
  sceneIds: string[],
  trace?: TraceWriter
): Promise<VideoDraft> => {
  const targetIds = new Set(sceneIds);
  const updatedScenes = [...draft.plan.scenes];

  for (let i = 0; i < updatedScenes.length; i++) {
    const scene = updatedScenes[i];
    if (!targetIds.has(scene.id)) continue;

    const review = draft.sceneReviews.find((r) => r.sceneId === scene.id);
    if (!review) continue;

    const missingKeywords = review.consistency.missingKeywords ?? [];
    if (missingKeywords.length === 0) continue;

    try {
      const {requestJson} = await import("./openai");
      const result = await requestJson<{imagePrompt: string}>({
        provider: process.env.VIDEO_SCRIPT_PROVIDER === "openai" ? "openai" : "ark",
        schemaName: "image_prompt_fix",
        schema: {
          type: "object",
          properties: {
            imagePrompt: {type: "string", description: "Rewritten image prompt as a natural visual description"}
          },
          required: ["imagePrompt"],
          additionalProperties: false
        },
        userPrompt: [
          "Rewrite this image prompt to naturally include the missing visual elements listed below.",
          "Write as a natural visual description, NOT as instructions. Do NOT use phrases like '要包含' or 'must include'.",
          "Keep the same character, setting, and action. Maintain warm, elderly-friendly visual style.",
          "Output a single descriptive paragraph (100-250 Chinese characters).",
          "",
          `Current imagePrompt: ${scene.imagePrompt}`,
          `Scene voiceover: ${scene.voiceover}`,
          `Missing elements to incorporate: ${missingKeywords.slice(0, 5).join("、")}`
        ].join("\n"),
        trace
      });

      if (result.imagePrompt && result.imagePrompt.length > 20) {
        updatedScenes[i] = {...scene, imagePrompt: result.imagePrompt};
        await trace?.log("resolver.prompt-rewrite", `Scene ${scene.id} imagePrompt rewritten.`, {
          sceneId: scene.id,
          missingKeywords: missingKeywords.slice(0, 5)
        });
      }
    } catch (error) {
      await trace?.log("resolver.prompt-rewrite-failed", `Scene ${scene.id} rewrite failed, keeping original.`, {
        sceneId: scene.id,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  return {
    ...draft,
    plan: {...draft.plan, scenes: updatedScenes}
  };
};

/**
 * LLM-assisted rewrite of voiceover and imagePrompt for persistently failing scenes.
 * This is the escalation path when keyword injection alone doesn't fix the issue.
 */
const rewriteSceneViaLLM = async (
  scene: VideoPlan["scenes"][number],
  issues: string[],
  trace?: TraceWriter
): Promise<VideoPlan["scenes"][number]> => {
  try {
    const {requestJson} = await import("./openai");

    const result = await requestJson<{voiceover: string; imagePrompt: string}>({
      provider: process.env.VIDEO_SCRIPT_PROVIDER === "openai" ? "openai" : "ark",
      schemaName: "scene_rewrite",
      schema: {
        type: "object",
        properties: {
          voiceover: {type: "string", description: "Rewritten voiceover text (Chinese, ≤20 chars/sentence, elderly-friendly)"},
          imagePrompt: {type: "string", description: "Rewritten image prompt that addresses all issues below"}
        },
        required: ["voiceover", "imagePrompt"],
        additionalProperties: false
      },
      userPrompt: [
        "Rewrite this scene's voiceover and image prompt to fix the quality issues listed below.",
        "Keep the same topic and key message. Make the image prompt more specific and aligned with the voiceover.",
        "The audience is elderly Chinese viewers (50+). Use warm, trustworthy language.",
        "",
        `Scene title: ${scene.title}`,
        `Current voiceover: ${scene.voiceover}`,
        `Current imagePrompt: ${scene.imagePrompt}`,
        `Bullets: ${scene.bullets.join(" / ")}`,
        "",
        "Quality issues to fix:",
        ...issues.map((i) => `- ${i}`)
      ].join("\n"),
      trace
    });

    return {
      ...scene,
      voiceover: result.voiceover || scene.voiceover,
      imagePrompt: result.imagePrompt || scene.imagePrompt
    };
  } catch (error) {
    await trace?.log("resolver.llm-rewrite-failed", "LLM rewrite failed, keeping original.", {
      sceneId: scene.id,
      error: error instanceof Error ? error.message : String(error)
    });
    return scene;
  }
};

/**
 * Regenerate assets for specific scenes.
 */
const regenerateSceneAssets = async (
  draft: VideoDraft,
  sceneIds: string[],
  ctx: ResolverContext
): Promise<VideoDraft> => {
  const client = process.env.OPENAI_API_KEY ? createOpenAIClient() : null;
  const plan = draft.plan;
  const manifest = draft.manifest ?? {format: ctx.format, generatedAt: new Date().toISOString(), assets: []};
  const assetMap = new Map(manifest.assets.map((a) => [a.sceneId, a]));

  const concurrency = CONFIG.assetConcurrency;
  const tasks = sceneIds
    .map((sceneId) => {
      const sceneIndex = plan.scenes.findIndex((s) => s.id === sceneId);
      return sceneIndex >= 0 ? {sceneId, sceneIndex, scene: plan.scenes[sceneIndex]} : null;
    })
    .filter((t): t is NonNullable<typeof t> => t !== null);

  // Process in batches of `concurrency` in parallel
  for (let i = 0; i < tasks.length; i += concurrency) {
    const batch = tasks.slice(i, i + concurrency);
    const results = await Promise.allSettled(
      batch.map(async ({sceneId, sceneIndex, scene}) => {
        const newAsset = await generateSceneAsset({
          plan,
          scene,
          sceneIndex,
          format: ctx.format,
          client,
          outputDir: ctx.outputDir,
          options: ctx.options
        });
        return {sceneId, sceneIndex, scene, newAsset};
      })
    );

    // Apply successful results sequentially to avoid races on plan mutation
    for (const result of results) {
      if (result.status === "fulfilled") {
        const {sceneId, sceneIndex, scene, newAsset} = result.value;
        const paddingConfig = deriveScenePaddingConfig(resolveVoiceProfile(ctx.options.voicePresetId));
        plan.scenes[sceneIndex] = mergeSceneWithAsset(scene, newAsset, paddingConfig);
        assetMap.set(sceneId, newAsset);
        const review = draft.sceneReviews.find((item) => item.sceneId === sceneId);
        if (review) review.generatedAssetSignature = buildSceneAssetSignature(scene);
        await ctx.trace?.log("resolver.regenerated", `Scene ${sceneId} assets regenerated.`, {sceneId});
      } else {
        const sceneId = batch[results.indexOf(result)]?.sceneId ?? "unknown";
        await ctx.trace?.log("resolver.regenerate-failed", `Scene ${sceneId} regeneration failed.`, {
          sceneId,
          error: result.reason instanceof Error ? result.reason.message : String(result.reason)
        });
      }
    }
  }

  const updatedManifest: AssetManifest = {
    ...manifest,
    assets: [...assetMap.values()]
  };

  return {
    ...draft,
    plan,
    manifest: updatedManifest
  };
};

/**
 * Main autonomous resolution loop.
 * Returns the resolved draft — either fully approved or with detailed failure reasons.
 */
export const resolveHighRiskAutonomously = async (
  draft: VideoDraft,
  ctx: ResolverContext
): Promise<VideoDraft> => {
  let currentDraft = draft;

  for (let iteration = 1; iteration <= MAX_RESOLVE_ITERATIONS; iteration++) {
    const highRiskIds = getHighRiskSceneIds(currentDraft);

    if (highRiskIds.length === 0) {
      await ctx.trace?.log("resolver.clear", `All scenes passed quality check at iteration ${iteration}.`);
      break;
    }

    await ctx.trace?.log("resolver.iteration", `Iteration ${iteration}: ${highRiskIds.length} high-risk scenes.`, {
      iteration,
      highRiskIds
    });

    await ctx.onProgress?.(`正在修复 ${highRiskIds.length} 个图文不符的场景...`);

    // Single-pass: LLM-based image prompt rewrite to incorporate missing keywords
    currentDraft = await fixImagePromptsViaLLM(currentDraft, highRiskIds, ctx.trace);

    // Regenerate assets for modified scenes
    currentDraft = await regenerateSceneAssets(currentDraft, highRiskIds, ctx);

    // Rebuild reviews and check approval
    currentDraft.sceneReviews = rebuildDraftReviews(currentDraft);
    currentDraft = applyDraftReviewPolicy(currentDraft);

    if (currentDraft.autoApprovalEligible) {
      await ctx.trace?.log("resolver.approved", `Draft approved after ${iteration} resolution iterations.`);
      break;
    }
  }

  // Final status: if still not approved, log why
  if (!currentDraft.autoApprovalEligible) {
    const remainingHigh = getHighRiskSceneIds(currentDraft);
    await ctx.trace?.log("resolver.exhausted", `Autonomous resolution exhausted after ${MAX_RESOLVE_ITERATIONS} iterations.`, {
      remainingHighRisk: remainingHigh.length,
      reason: currentDraft.autoApprovalReason
    });
  }

  return currentDraft;
};
