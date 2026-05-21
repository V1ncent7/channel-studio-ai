/**
 * WeChat Video Description Generator — LLM-powered short description
 * optimized for WeChat Official Accounts recommendations.
 */

import {requestJson, type ScriptProvider} from "./openai";
import type {VideoPlan} from "../types";
import type {TraceWriter} from "./trace";

const DESCRIPTION_SCHEMA = {
  type: "object",
  properties: {
    description: {
      type: "string",
      description: "WeChat video description, under 100 Chinese characters, with hashtags"
    }
  },
  required: ["description"],
  additionalProperties: false
};

/**
 * Generate a short Chinese description for the video,
 * optimized for WeChat Official Accounts discovery and recommendations.
 */
export const generateVideoDescription = async ({
  plan,
  provider,
  trace
}: {
  plan: VideoPlan;
  provider?: ScriptProvider;
  trace?: TraceWriter;
}): Promise<string> => {
  const resolvedProvider = provider ?? (process.env.VIDEO_SCRIPT_PROVIDER === "ark" ? "ark" : "openai");

  const sceneSummaries = plan.scenes
    .slice(0, 4)
    .map((s, i) => `${i + 1}. ${s.title}: ${s.voiceover.slice(0, 40)}`)
    .join("\n");

  const result = await requestJson<{description: string}>({
    provider: resolvedProvider,
    schemaName: "video_description",
    schema: DESCRIPTION_SCHEMA,
    trace,
    userPrompt: [
      "为以下微信视频号短视频生成一段推荐描述文案。",
      "",
      "要求：",
      "1. 总字数严格控制在100个中文字符以内（含标点和标签）",
      "2. 包含2-3个相关话题标签（如 #养生 #健康），标签算入总字数",
      "3. 风格：亲切、实用、引发好奇或共鸣，适合中老年读者",
      "4. 不要用「点赞」「关注」「转发」等引导词，微信不鼓励这类用语",
      "5. 开头要有吸引力，让人想点进去看视频",
      "",
      `视频标题：${plan.title}`,
      `开场白：${plan.hook}`,
      `行动号召：${plan.callToAction}`,
      "",
      "场景概要：",
      sceneSummaries
    ].join("\n")
  });

  return result.description;
};
