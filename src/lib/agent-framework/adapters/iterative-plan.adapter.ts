/**
 * Adapter: Iterative Plan Agent → Agent interface.
 * Wraps runIterativePlanAgent() without modifying the original.
 */

import {runIterativePlanAgent, type IterativePlanResult} from "../../iterative-plan-agent";
import type {Agent, AgentContext, AgentState} from "../types";

export const iterativePlanAgent: Agent<IterativePlanResult> = {
  id: "iterative-plan",
  name: "迭代脚本引擎",
  description: "多轮LLM推理循环生成并优化视频脚本",
  dependencies: ["character-workshop"],

  async execute(ctx, state) {
    const progressMsg =
      ctx.qualityMode === "fast"
        ? "正在快速生成脚本草稿..."
        : "正在用多阶段推理迭代优化脚本...";
    await ctx.onProgress?.(progressMsg);

    return runIterativePlanAgent({
      idea: ctx.idea,
      provider: ctx.provider,
      qualityMode: ctx.qualityMode,
      contentPresetId: ctx.contentPresetId,
      topicTemplateId: ctx.topicTemplateId,
      presenterPresetId: ctx.presenterPresetId,
      visualStyle: ctx.visualStyle,
      characterBible: state.characterBible,
      domain: ctx.domain,
      trace: ctx.trace,
      onProgress: ctx.onProgress
    });
  },

  applyToState(state, result) {
    return {
      ...state,
      plan: result.finalPlan,
      planIterations: result.iterations,
      narrativeReport: result.narrativeReport
    };
  }
};
