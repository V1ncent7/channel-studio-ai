/**
 * Adapter: Character Workshop → Agent interface.
 * Wraps generateCharacterBible() without modifying the original.
 */

import {generateCharacterBible, type CharacterBible} from "../../character-workshop";
import type {Agent, AgentContext, AgentState} from "../types";

export const characterWorkshopAgent: Agent<CharacterBible> = {
  id: "character-workshop",
  name: "角色工坊",
  description: "LLM生成角色圣经，确保跨场景视觉一致性",
  dependencies: [],

  async execute(ctx) {
    await ctx.onProgress?.("正在设计角色形象和视觉风格...");
    return generateCharacterBible({
      idea: ctx.idea,
      provider: ctx.provider,
      contentPresetId: ctx.contentPresetId,
      topicTemplateId: ctx.topicTemplateId,
      presenterPresetId: ctx.presenterPresetId,
      domain: ctx.domain,
      trace: ctx.trace
    });
  },

  applyToState(state, bible) {
    return {...state, characterBible: bible};
  }
};
