/**
 * Adapter: Quality Gate → Agent interface.
 * Wraps assessGeneratedAssets() without modifying the original.
 * Gated by QUALITY_GATE_ENABLED env var and asset availability.
 */

import {assessGeneratedAssets, isQualityGateEnabled, type AssetQualityReport} from "../../quality-gate";
import {publicDir} from "../../paths";
import type {Agent, AgentContext, AgentState} from "../types";

export const qualityGateAgent: Agent<AssetQualityReport | undefined> = {
  id: "quality-gate",
  name: "质量关卡",
  description: "基于视觉模型的素材质量评估（可选）",
  dependencies: ["asset-generation"],

  shouldRun(ctx) {
    return ctx.generateAssets && isQualityGateEnabled();
  },

  async execute(ctx, state) {
    if (!state.plan || !state.manifest) {
      return undefined;
    }

    await ctx.onProgress?.("正在评估素材质量...");
    return assessGeneratedAssets({
      plan: state.plan,
      manifest: state.manifest,
      characterBible: state.characterBible,
      provider: ctx.provider,
      publicDir,
      trace: ctx.trace
    });
  },

  applyToState(state, report) {
    return {...state, assetQualityReport: report ?? undefined};
  }
};
