/**
 * Adapter: Motion Brief Generator → Agent interface.
 * Wraps generateMotionBriefs() without modifying the original.
 * This is a deterministic agent (no LLM calls).
 */

import {generateMotionBriefs, type MotionBrief} from "../../motion-brief";
import type {Agent, AgentContext, AgentState} from "../types";

export const motionBriefAgent: Agent<MotionBrief[]> = {
  id: "motion-brief",
  name: "运镜规格",
  description: "确定性生成镜头运动规格（无LLM调用）",
  dependencies: ["iterative-plan"],

  async execute(ctx, state) {
    if (!state.plan) {
      throw new Error("Motion Brief requires a plan from Iterative Plan Agent.");
    }
    await ctx.onProgress?.("正在生成镜头运动规格...");
    return generateMotionBriefs(state.plan);
  },

  applyToState(state, briefs) {
    return {...state, motionBriefs: briefs};
  }
};
