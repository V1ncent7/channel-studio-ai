/**
 * Adapter: Visual Director → Agent interface.
 * Wraps generateVisualDirectives() without modifying the original.
 */

import {generateVisualDirectives, type VisualDirective} from "../../visual-director";
import type {Agent, AgentContext, AgentState} from "../types";

export const visualDirectorAgent: Agent<VisualDirective[] | undefined> = {
  id: "visual-director",
  name: "视觉导演",
  description: "LLM生成结构化镜头指令（构图、角度、风格）",
  dependencies: ["iterative-plan"],

  async execute(ctx, state) {
    await ctx.onProgress?.("正在生成结构化视觉指令...");

    if (!state.plan) {
      throw new Error("Visual Director requires a plan from Iterative Plan Agent.");
    }

    return generateVisualDirectives({
      plan: state.plan,
      characterBible: state.characterBible,
      provider: ctx.provider,
      contentPresetId: ctx.contentPresetId,
      topicTemplateId: ctx.topicTemplateId,
      trace: ctx.trace
    });
  },

  applyToState(state, directives) {
    return {...state, visualDirectives: directives ?? undefined};
  }
};
