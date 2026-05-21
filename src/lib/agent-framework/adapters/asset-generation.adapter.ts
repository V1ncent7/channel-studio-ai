/**
 * Adapter: Asset Generation → Agent interface.
 * Wraps generateAssetsForPlan() + mergePlanWithAssets() without modifying originals.
 */

import {generateAssetsForPlan, mergePlanWithAssets} from "../../assets";
import {deriveScenePaddingConfig, resolveVoiceProfile} from "../../voice-presets";
import type {AssetManifest, VideoPlan} from "../../../types";
import type {Agent, AgentContext, AgentState} from "../types";

type AssetGenerationOutput = {
  manifest: AssetManifest;
  enrichedPlan: VideoPlan;
};

export const assetGenerationAgent: Agent<AssetGenerationOutput> = {
  id: "asset-generation",
  name: "素材生成",
  description: "并行生成图片、TTS语音、可选视频素材",
  dependencies: ["visual-director", "motion-brief"],

  shouldRun(ctx) {
    return ctx.generateAssets;
  },

  async execute(ctx, state) {
    if (!state.plan) {
      throw new Error("Asset Generation requires a plan.");
    }

    await ctx.onProgress?.("正在生成图片、配音和可选视频镜头，用于人工复核...");

    const manifest = await generateAssetsForPlan(state.plan, ctx.format, {
      enableVideo: ctx.enableVideo,
      videoSceneLimit: ctx.videoSceneLimit,
      voicePresetId: ctx.voicePresetId,
      contentPresetId: ctx.contentPresetId,
      topicTemplateId: ctx.topicTemplateId,
      outputDir: ctx.assetOutputDir,
      trace: ctx.trace
    });

    const paddingConfig = deriveScenePaddingConfig(resolveVoiceProfile(ctx.voicePresetId));
    const enrichedPlan = mergePlanWithAssets(state.plan, manifest, paddingConfig);
    return {manifest, enrichedPlan};
  },

  applyToState(state, output) {
    return {
      ...state,
      plan: output.enrichedPlan,
      manifest: output.manifest
    };
  }
};
