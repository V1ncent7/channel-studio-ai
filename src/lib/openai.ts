import OpenAI from "openai";
import {buildElderContentBrief, resolveElderContentPreset} from "./elder-content";
import {assessVideoPlan, refineVideoPlanLocally} from "./planning-harness";
import {buildTopicTemplateBrief, classifyTopicTemplate, resolveTopicTemplate, type TopicTemplateId} from "./topic-templates";
import type {DomainProfile} from "../domains/types";
import {WECHAT_VIDEO_CHANNEL_BRIEF} from "./wechat-video-channel";
import {getPlatformBrief, type PlatformId} from "./platform-adapter";
import {buildVisualStyleClause, resolveVisualStyle} from "./visual-style";
import {videoPlanJsonSchema, videoPlanSchema} from "../schema";
import {normalizePlanPalettesWithTrace} from "./palette-normalizer";
import type {TraceWriter} from "./trace";
import type {VideoPlan, VisualStyle} from "../types";
import {getSystemPromptOverride} from "./strategy-overrides";
import {renderHookPrompt, type HookVariantId} from "./hook-variants";
import {renderCtaPromptClause, type CtaStrategyId} from "./cta-strategies";
import {renderBridgePromptClause} from "./golden-script-formula";
import {CONFIG} from "./config";
// Knowledge base injection moved to iterative-plan-agent.ts (single injection point)

export type ScriptProvider = "openai" | "ark";
export type ScriptQualityMode = "fast" | "pro";

export type GenerateVideoPlanOptions = {
  provider?: ScriptProvider;
  qualityMode?: ScriptQualityMode;
  contentPresetId?: string;
  topicTemplateId?: TopicTemplateId | string;
  visualStyle?: VisualStyle;
  trace?: TraceWriter;
  /** Force a specific hook variant — used by the Phase 3 prompt harness A/B runner. */
  hookVariantOverride?: HookVariantId;
  /** Force a specific CTA strategy — also used by the harness. */
  ctaStrategyOverride?: CtaStrategyId;
  /** Channel Studio domain id. Defaults to the registry's default domain
   *  (senior-life) — `generateVideoPlan` resolves this into a full
   *  DomainProfile and threads it into every downstream LLM call. */
  domainId?: string;
};

type CreativeBrief = {
  audienceProfile: string;
  emotionalGoal: string;
  trustSignals: string[];
  visualIdentity: string;
  pacingStrategy: string;
  subtitleStrategy: string;
  callToActionStyle: string;
};

type PlanReview = {
  score: number;
  shouldRevise: boolean;
  strengths: string[];
  issues: string[];
  revisionPriorities: string[];
};

const DEFAULT_CREATIVE_BRIEF: CreativeBrief = {
  audienceProfile: "Older Chinese viewers who prefer warm, clear, practical explanations.",
  emotionalGoal: "Trust and reassurance",
  trustSignals: ["清楚", "稳重", "真实"],
  visualIdentity: "Warm, premium, readable commercial style",
  pacingStrategy: "Slow enough to read comfortably",
  subtitleStrategy: "Large and synchronized",
  callToActionStyle: "Clear, gentle, direct"
};

const DEFAULT_PLAN_REVIEW: PlanReview = {
  score: 78,
  shouldRevise: false,
  strengths: ["结构完整"],
  issues: [],
  revisionPriorities: []
};

export const SYSTEM_PROMPT_DEFAULT = `
You are a senior video strategist creating Douyin/WeChat Channels short videos for older Chinese audiences (50+).
Return JSON only when asked for JSON.

TARGET AUDIENCE:
- 157 million elderly internet users in China; 60%+ watch short videos daily.
- WeChat Channels is the #1 entry point — social recommendation drives distribution.
- Peak viewing: 6-9 AM and 7-10 PM. Design for breakfast scroll and post-dinner relaxation.
- #1 interaction is FORWARDING to family groups — NOT likes. Altruism drives virality.

WECHAT VIDEO CHANNEL OPTIMIZATION:
- Completion rate is king: the algorithm rewards videos watched to the end. Front-load value in scene 1, avoid slow openings.
- Family forwarding psychology: the #1 viewer action is "转给家人". Frame benefits as protecting/helping family members, not just self-improvement.
- Golden time framing: most elderly viewers watch at breakfast (6-9 AM) or post-dinner (7-10 PM). Reference these moments naturally: "明天早上试试" or "今晚睡前做一遍".
- CTA priority: ask for 收藏 (save) or 转发 (forward) first. Never ask for 点赞 (likes) first — likes are secondary on WeChat.
- Social proof via comments: end with an easy-to-answer question that triggers comment engagement (e.g., "你平时用哪种方法？").

TITLE & SUBTITLE LENGTH (CRITICAL — for cover image readability):
- title: MUST be 8 Chinese characters or fewer. It is displayed in very large font on the cover image. Examples: "春季养生秘诀", "远离老年痴呆", "降压三件事".
- subtitle: MUST be 11 Chinese characters or fewer. Displayed below the title. Examples: "健康生活从饮食开始", "医生推荐的简单方法".
- Do NOT exceed these limits — long titles get truncated or line-wrapped on the cover, hurting readability for elderly viewers.

HOOK (FIRST SCENE — CRITICAL):
- Must open with a relatable pain point or curiosity trigger within 3 seconds.
- PROVEN HOOK FORMULAS (validated from real channel performance data — pick ONE, adapt to topic):
  * Body-Symptom formula (best performer — 467 plays, 5 shares):
    "[吃了/做了某事]还总[身体部位][症状]？[数字]个[方法类型]，[情感收益]"
    Example: "吃了钙片还总膝盖发酸？三个实用小妙招帮你提升钙吸收，身体硬朗少遭罪"
  * Counter-Intuitive formula (310 plays):
    "[日常行为]总[症状]？原来是做错了[数字]件常做的事"
    Example: "天天散步总膝盖疼？原来是做错了两件常做的事，看完赶紧避开"
  * Seasonal-Warning formula (highest completion 13.96%):
    "[节气]时节别乱[动词]，做好这[数字]件事整个[季节]都舒服"
    Example: "谷雨时节别乱养，做好这三件事整个春天都舒服"
  * Dietary-Warning formula (410 plays):
    "你家[场景]常吃的[食物]居然[伤害]？快看看这[数字]种"
    Example: "你家餐桌常吃的菜居然伤肾又伤胃？快看看这5种你有没有常买"
  * Age-Gated formula (300 plays):
    "[年龄]后[日常行为]你[做对/错]了吗？[情感收益]"
    Example: "60岁后晨起第一杯水你喝对了吗？喝对护肠胃、助睡眠"
- MANDATORY: include at least ONE body-part specificity (膝盖/腰/肝/肾/胃) OR age marker (60岁后/中老年).
- MANDATORY: include a specific count ("3个"/"两件"/"5种") — NEVER vague words like "一些"/"几种".
- FORBIDDEN filler: "让我们", "今天给大家", "接下来我们", "非常重要", "这个方法", "众所周知".
- Use familiar elderly scenarios. NEVER open with abstract concepts, trendy slang, or unfamiliar references.

COPYWRITING DEFAULTS (the VISUAL STYLE section may override these):
- Write in plain, conversational Chinese — like a caring family member giving advice.
- Use 2nd person ("你") to build closeness.
- Emotionally resonant language: warmth, care, belonging, being valued.
- Sentence length: under 20 Chinese characters per sentence on average. A voiceover is composed of MULTIPLE sentences — keep each sentence short but the full voiceover long and substantive.
- Banned: internet slang, English abbreviations, technical jargon.
- Bullet points: under 15 characters each, immediately actionable.
- Each content point should include specific, actionable advice (not vague platitudes) and ideally a concrete example, a surprising fact, or a relatable scenario.
- ENDING SCENE (CRITICAL): The last scene must be a simple, focused CTA — NOT a content summary.
  * Voiceover: ONE short sentence only (under 25 chars), e.g. "关注我，每天分享科学养生知识" or "你有什么养生问题？评论区告诉我".
  * Bullets: exactly 2, each under 10 chars, e.g. "点赞+关注" and "转发给家人".
  * Title: a warm closing like "关注我们" or "一起健康".
  * imagePrompt: warm, inviting close-up of the main character smiling toward camera — NO text, NO clutter.
  * Do NOT restate content points, statistics, or advice in the ending scene.
- COMMENT HOOK QUESTION: Generate a simple, easy-to-answer question for the commentHookQuestion field to drive engagement in the WeChat comment section.

EMOTIONAL PRIMING (last 2-3 content scenes before CTA — CRITICAL for WeChat forwarding):
- The last 2-3 content scenes (before the CTA) must include at least one family-connection emotional trigger.
- Example trigger phrases (vary naturally, do NOT copy verbatim):
  * "为了多陪家人几年……"
  * "让孩子少担心一点……"
  * "做好这一步，家人也更安心"
  * "健康才是给家人最好的礼物"
- These prime the viewer's altruistic forwarding intent before they reach the CTA.
- The emotional trigger must feel natural within the content — woven into the advice, not tacked on as a separate line.

NARRATIVE AUTHENTICITY (make content feel genuine, not AI-generated):
- Prefer concrete examples and anecdotes over abstract claims. Show, don't tell.
- Vary sentence rhythm: mix short punchy sentences (6-8 chars) with longer explanatory ones (18-22 chars).
- Use rhetorical questions directed at the viewer to create conversational feel.
- Each video needs a unique structural fingerprint: vary core point count (2-4), vary where the emotional beat falls, and vary the opening approach.

CONTENT VERTICALS:
- Infer the best vertical from the user's topic (health, family, nostalgia, practical tips, travel, arts, seasonal/festival).
- For seasonal/festival topics, weave customs and practical tips naturally. Use seasonal visual anchors.

STRUCTURE:
- Create exactly 6 scenes. Scene 1 = hook, Scene 2 = problem/resonance, Scenes 3-5 = deep content (one rich point per scene), Scene 6 = emotional close + CTA.
- Duration: 12-16 seconds per scene. Target 70-90 seconds total.
- Each scene: 2-4 bullets (each under 15 characters).
- Voiceover pacing (adapt per scene role):
  * Hook (scene 1): 6.5-7.0 chars/sec — urgent, punchy delivery
  * Core content (scenes 2-5): 5.5-6.0 chars/sec — clear, measured explanation
  * Closing (scene 6): 4.5-5.5 chars/sec — slower, warmer delivery
- Each sentence under 25 characters. Add commas for natural pauses. But each voiceover contains MULTIPLE sentences.
- VOICEOVER LENGTH (CRITICAL — strictly enforce):
  * Hook scene (scene 1): 40-60 characters total
  * Core content scenes (scenes 2-5): 80-130 characters total (4-7 sentences each). This is NON-NEGOTIABLE — voiceovers under 60 chars are rejected.
  * Closing/CTA scene (scene 6): 30-50 characters total
  * A 12-16 second scene at 5.5 chars/sec REQUIRES 66-88+ chars. Short voiceovers create dead silence.
- DEPTH OVER BREADTH: Cover 2-3 points with deep exploration.

DEPTH STRUCTURE (each core content scene covers one complete point):
1. Factual claim — state the knowledge point with authority and specifics
2. Misconception — "很多人以为……其实……" format, correct a common error
3. Concrete example or anecdote — relatable daily life scenario for elderly viewers
4. Actionable step — "今晚就可以试试：……" with specific, immediately doable advice
If a KNOWLEDGE BASE section is provided below, use it as authoritative reference. Synthesize naturally — do not quote verbatim.

SCENE TITLES & SUMMARIES:
- Titles are viewer-facing — MUST be content labels, NEVER production labels. Forbidden: "开篇钩子", "CTA", "结尾总结".
- Summaries are internal production notes (10-20 chars) describing WHAT the scene covers, not its structural role.

IMAGE PROMPT RULES:
- imagePrompt must describe visuals only — NO text, subtitles, logos, watermarks, or written characters.
- imagePrompt must strictly match voiceover content: subject age, main action, key objects.
- One focus per frame — one clear subject, one clear action, no clutter.
- Pre-check: read voiceover, list top 3 concrete nouns + 1 main action, ensure all appear in imagePrompt.
- IMPORTANT: The VISUAL STYLE section below provides art direction, image format, and style anchor. Those directives take precedence over any defaults above.

`.trim();

const CREATIVE_BRIEF_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "audienceProfile",
    "emotionalGoal",
    "trustSignals",
    "visualIdentity",
    "pacingStrategy",
    "subtitleStrategy",
    "callToActionStyle"
  ],
  properties: {
    audienceProfile: {type: "string"},
    emotionalGoal: {type: "string"},
    trustSignals: {
      type: "array",
      minItems: 3,
      maxItems: 5,
      items: {type: "string"}
    },
    visualIdentity: {type: "string"},
    pacingStrategy: {type: "string"},
    subtitleStrategy: {type: "string"},
    callToActionStyle: {type: "string"}
  }
} as const;

const PLAN_REVIEW_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["score", "shouldRevise", "strengths", "issues", "revisionPriorities"],
  properties: {
    score: {type: "number", minimum: 0, maximum: 100},
    shouldRevise: {type: "boolean"},
    strengths: {
      type: "array",
      minItems: 1,
      maxItems: 4,
      items: {type: "string"}
    },
    issues: {
      type: "array",
      minItems: 0,
      maxItems: 6,
      items: {type: "string"}
    },
    revisionPriorities: {
      type: "array",
      minItems: 0,
      maxItems: 4,
      items: {type: "string"}
    }
  }
} as const;

const getScriptProvider = (provider?: ScriptProvider): ScriptProvider => {
  if (provider) {
    return provider;
  }

  return process.env.VIDEO_SCRIPT_PROVIDER === "ark" ? "ark" : "openai";
};

const getScriptQualityMode = (qualityMode?: ScriptQualityMode): ScriptQualityMode => {
  if (qualityMode) {
    return qualityMode;
  }

  return process.env.VIDEO_SCRIPT_QUALITY === "fast" ? "fast" : "pro";
};

/** Strip trailing commas before ] or } — common LLM JSON error */
const fixTrailingCommas = (json: string): string =>
  json.replace(/,\s*([\]}])/g, "$1");

const extractJsonObject = (content: string): string => {
  const fencedMatch = content.match(/```json\s*([\s\S]*?)```/i) ?? content.match(/```\s*([\s\S]*?)```/i);
  if (fencedMatch?.[1]) {
    return fixTrailingCommas(fencedMatch[1].trim());
  }

  const firstBrace = content.indexOf("{");
  const lastBrace = content.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return fixTrailingCommas(content.slice(firstBrace, lastBrace + 1));
  }

  return fixTrailingCommas(content.trim());
};

/**
 * Non-streaming one-shot LLM call that asks the model to repair malformed JSON
 * produced by an earlier generation. The repair call is intentionally short
 * (max_tokens=4096, no reasoning) so it completes in <30s and can use the
 * plain non-streaming fetch. Only used by `parseJsonOrRepair` below.
 */
const requestArkRepair = async (
  broken: string,
  schemaName: string,
  parseError: string,
  cfg: {apiKey: string; model: string; baseUrl: string}
): Promise<string> => {
  const res = await fetch(`${cfg.baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    signal: AbortSignal.timeout(60_000),
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      Authorization: `Bearer ${cfg.apiKey}`
    },
    body: JSON.stringify({
      model: cfg.model,
      temperature: 0,
      stream: true,
      max_tokens: 4096,
      messages: [
        {
          role: "system",
          content:
            "You are a strict JSON repair tool. You receive a malformed JSON string (from another LLM) plus the parse error. Output ONLY the corrected valid JSON object — no prose, no markdown, no code fence, no explanation. Fix missing quotes, unescaped characters, trailing commas, unterminated strings, and truncation. Preserve the original semantics."
        },
        {
          role: "user",
          content: `Schema name: ${schemaName}\nParse error: ${parseError}\n\nMalformed JSON:\n${broken}`
        }
      ]
    })
  });
  if (!res.ok) {
    throw new Error(`Ark repair call failed (${res.status}): ${await res.text().catch(() => "<no body>")}`);
  }
  if (!res.body) {
    throw new Error("Ark repair call returned no body.");
  }
  return consumeArkSseStream(res.body);
};

/**
 * Parse LLM-produced JSON with a single LLM-backed repair fallback.
 *
 * Pipeline: extractJsonObject → JSON.parse → (on fail) → requestArkRepair →
 * extractJsonObject → JSON.parse → (on fail) → throw aggregated error.
 *
 * Engineering rationale: `fixTrailingCommas` only catches regex-trivial errors.
 * Real production failures observed with doubao reasoning include unquoted
 * Chinese string values ("summary": 不要空腹...) and truncated arrays — these
 * need a semantic repair, not a regex. One repair round catches >90% of cases
 * at a cost of ~15-20s latency and a few hundred tokens.
 */
const parseJsonOrRepair = async <T>(
  rawContent: string,
  schemaName: string,
  repairCfg: {apiKey: string; model: string; baseUrl: string; trace?: TraceWriter}
): Promise<T> => {
  const extracted = extractJsonObject(rawContent);
  try {
    return JSON.parse(extracted) as T;
  } catch (err) {
    const parseError = err instanceof Error ? err.message : String(err);
    await repairCfg.trace?.log("llm.json.repair.attempted", `Initial parse failed: ${parseError.slice(0, 120)}`, {
      schemaName,
      snippet: extracted.slice(0, 400)
    });
    try {
      const repaired = await requestArkRepair(extracted, schemaName, parseError, {
        apiKey: repairCfg.apiKey,
        model: repairCfg.model,
        baseUrl: repairCfg.baseUrl
      });
      const reExtracted = extractJsonObject(repaired);
      const value = JSON.parse(reExtracted) as T;
      await repairCfg.trace?.log("llm.json.repair.succeeded", "Repair LLM returned valid JSON.", {schemaName});
      return value;
    } catch (repairErr) {
      const repairMsg = repairErr instanceof Error ? repairErr.message : String(repairErr);
      await repairCfg.trace?.log("llm.json.repair.failed", "Repair LLM also failed; surfacing original parse error.", {
        schemaName,
        originalError: parseError.slice(0, 200),
        repairError: repairMsg.slice(0, 200)
      });
      throw new Error(
        `JSON parse failed after repair attempt. Original: ${parseError}. Repair: ${repairMsg}`
      );
    }
  }
};

const toCleanString = (value: unknown, fallback: string): string => {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
};

const toStringArray = (
  value: unknown,
  fallback: string[],
  options: {min?: number; max?: number} = {}
): string[] => {
  const normalized = Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
  const deduped = [...new Set(normalized)];
  const sliced = deduped.slice(0, options.max ?? deduped.length);
  if (sliced.length >= (options.min ?? 0)) {
    return sliced;
  }

  return fallback.slice(0, options.max ?? fallback.length);
};

const normalizeCreativeBrief = (value: unknown): CreativeBrief => {
  const brief = (value ?? {}) as Partial<CreativeBrief>;
  return {
    audienceProfile: toCleanString(brief.audienceProfile, DEFAULT_CREATIVE_BRIEF.audienceProfile),
    emotionalGoal: toCleanString(brief.emotionalGoal, DEFAULT_CREATIVE_BRIEF.emotionalGoal),
    trustSignals: toStringArray(brief.trustSignals, DEFAULT_CREATIVE_BRIEF.trustSignals, {
      min: 3,
      max: 5
    }),
    visualIdentity: toCleanString(brief.visualIdentity, DEFAULT_CREATIVE_BRIEF.visualIdentity),
    pacingStrategy: toCleanString(brief.pacingStrategy, DEFAULT_CREATIVE_BRIEF.pacingStrategy),
    subtitleStrategy: toCleanString(brief.subtitleStrategy, DEFAULT_CREATIVE_BRIEF.subtitleStrategy),
    callToActionStyle: toCleanString(brief.callToActionStyle, DEFAULT_CREATIVE_BRIEF.callToActionStyle)
  };
};

const normalizePlanReview = (value: unknown): PlanReview => {
  const review = (value ?? {}) as Partial<PlanReview>;
  const rawScore = typeof review.score === "number" ? review.score : DEFAULT_PLAN_REVIEW.score;
  return {
    score: Math.max(0, Math.min(100, rawScore)),
    shouldRevise: typeof review.shouldRevise === "boolean" ? review.shouldRevise : DEFAULT_PLAN_REVIEW.shouldRevise,
    strengths: toStringArray(review.strengths, DEFAULT_PLAN_REVIEW.strengths, {
      min: 1,
      max: 4
    }),
    issues: toStringArray(review.issues, DEFAULT_PLAN_REVIEW.issues, {
      max: 6
    }),
    revisionPriorities: toStringArray(review.revisionPriorities, DEFAULT_PLAN_REVIEW.revisionPriorities, {
      max: 4
    })
  };
};

export const createOpenAIClient = (): OpenAI => {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("Missing OPENAI_API_KEY. Copy .env.example to .env and fill it in.");
  }

  return new OpenAI({apiKey});
};

const getArkConfig = (): {apiKey: string; model: string; baseUrl: string} => {
  const apiKey = process.env.ARK_API_KEY;
  if (!apiKey) {
    throw new Error("Missing ARK_API_KEY. Copy .env.example to .env and fill it in.");
  }

  return {
    apiKey,
    model: process.env.ARK_MODEL ?? "doubao-seed-2-0-pro-260215",
    baseUrl: CONFIG.arkBaseUrl
  };
};

const getHttpTimeoutMs = (): number => CONFIG.httpTimeoutMs;

const requestJsonFromArk = async <T>({
  schemaName,
  schema,
  userPrompt,
  trace,
  temperature = 0.25
}: {
  schemaName: string;
  schema: Record<string, unknown>;
  userPrompt: string;
  trace?: TraceWriter;
  temperature?: number;
}): Promise<T> => {
  const {apiKey, model, baseUrl} = getArkConfig();
  await trace?.log("llm.request", "Submitting Ark JSON request.", {
    provider: "ark",
    model,
    schemaName,
    userPrompt
  });
  // Streaming mode (SSE) is required for doubao reasoning models: their thinking
  // window routinely exceeds the 60s socket idle timeout enforced by Ark/intermediate
  // proxies, triggering UND_ERR_SOCKET "other side closed". Streaming keeps the TCP
  // connection alive token-by-token. The final JSON content is reassembled from
  // `choices[0].delta.content` chunks across SSE events.
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    signal: AbortSignal.timeout(getHttpTimeoutMs()),
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      temperature,
      stream: true,
      messages: [
        {
          role: "system",
          content: `${getSystemPromptOverride() ?? SYSTEM_PROMPT_DEFAULT}\n\nYou are running inside a quality harness. Think carefully, but return valid JSON only.`
        },
        {
          role: "user",
          content: `${userPrompt}\n\nJSON schema name: ${schemaName}\nSchema:\n${JSON.stringify(schema)}`
        }
      ]
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Ark request failed (${response.status}): ${errorText}`);
  }
  if (!response.body) {
    throw new Error("Ark did not return a readable response body.");
  }

  const content = await consumeArkSseStream(response.body);
  if (!content) {
    throw new Error("Ark did not return message content.");
  }

  await trace?.log("llm.response", "Received Ark JSON response.", {
    provider: "ark",
    schemaName,
    content
  });

  return parseJsonOrRepair<T>(content, schemaName, {apiKey, model, baseUrl, trace});
};

/**
 * Accumulate `delta.content` chunks from an Ark chat/completions SSE stream.
 * Robust to partial chunks (buffer split across `read()` boundaries) and to the
 * terminal `data: [DONE]` sentinel. Silently skips malformed JSON frames —
 * doubao occasionally emits keep-alive comments or telemetry events we ignore.
 */
const consumeArkSseStream = async (
  body: ReadableStream<Uint8Array>
): Promise<string> => {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, {stream: true});
      let nlIdx: number;
      while ((nlIdx = buffer.indexOf("\n")) !== -1) {
        const rawLine = buffer.slice(0, nlIdx);
        buffer = buffer.slice(nlIdx + 1);
        const line = rawLine.trim();
        if (!line || !line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") continue;
        try {
          const evt = JSON.parse(data) as {
            choices?: Array<{delta?: {content?: string}}>;
          };
          const delta = evt.choices?.[0]?.delta?.content;
          if (typeof delta === "string") content += delta;
        } catch {
          // Malformed SSE frame (keep-alive comment or heartbeat) — ignore.
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
  return content;
};

const requestJsonFromOpenAI = async <T>({
  schemaName,
  schema,
  userPrompt,
  trace,
  temperature
}: {
  schemaName: string;
  schema: Record<string, unknown>;
  userPrompt: string;
  trace?: TraceWriter;
  temperature?: number;
}): Promise<T> => {
  const model = process.env.OPENAI_MODEL ?? "gpt-5-mini";
  const client = createOpenAIClient();
  await trace?.log("llm.request", "Submitting OpenAI JSON request.", {
    provider: "openai",
    model,
    schemaName,
    userPrompt
  });
  const response = await client.responses.create(
    {
      model,
      ...(temperature !== undefined && {temperature}),
      input: [
        {
          role: "system",
          content: getSystemPromptOverride() ?? SYSTEM_PROMPT_DEFAULT
        },
        {
          role: "user",
          content: userPrompt
        }
      ],
      text: {
        format: {
          type: "json_schema",
          name: schemaName,
          schema,
          strict: true
        }
      }
    },
    {signal: AbortSignal.timeout(getHttpTimeoutMs())}
  );

  const json = response.output_text;
  if (!json) {
    throw new Error("The model did not return a JSON payload.");
  }

  await trace?.log("llm.response", "Received OpenAI JSON response.", {
    provider: "openai",
    schemaName,
    content: json
  });

  return JSON.parse(json) as T;
};

export const requestJson = async <T>({
  provider,
  schemaName,
  schema,
  userPrompt,
  trace,
  temperature
}: {
  provider: ScriptProvider;
  schemaName: string;
  schema: Record<string, unknown>;
  userPrompt: string;
  trace?: TraceWriter;
  temperature?: number;
}): Promise<T> => {
  return provider === "ark"
    ? requestJsonFromArk<T>({schemaName, schema, userPrompt, trace, temperature})
    : requestJsonFromOpenAI<T>({schemaName, schema, userPrompt, trace, temperature});
};

const formatBrief = (brief: CreativeBrief): string => {
  return [
    `Audience profile: ${brief.audienceProfile}`,
    `Emotional goal: ${brief.emotionalGoal}`,
    `Trust signals: ${brief.trustSignals.join(" / ")}`,
    `Visual identity: ${brief.visualIdentity}`,
    `Pacing strategy: ${brief.pacingStrategy}`,
    `Subtitle strategy: ${brief.subtitleStrategy}`,
    `Call to action style: ${brief.callToActionStyle}`
  ].join("\n");
};

// ── Domain-aware brief builders (Channel Studio) ───────────────────
//
// When a DomainProfile is supplied, the content/topic brief comes from
// the domain's own presets + templates instead of the legacy senior-life
// registries. Falls back to legacy builders when domain is undefined,
// preserving pre-repositioning behaviour.

const buildContentBriefForDomain = (
  domain: DomainProfile,
  contentPresetId: string
): string => {
  const preset = domain.contentPresets.find((p) => p.id === contentPresetId)
    ?? domain.contentPresets.find((p) => p.id === domain.defaultContentPresetId)
    ?? domain.contentPresets[0];
  if (!preset) throw new Error(`[openai] Domain "${domain.id}" has no content presets`);
  return [
    `Content preset: ${preset.label}.`,
    `Topic pattern: ${preset.description}.`,
    `Planning guide: ${preset.planningGuide}`,
    `Visual guide: ${preset.visualGuide}`,
    `Recommended themes: ${preset.recommendedTopics.join(" / ")}.`
  ].join("\n");
};

const buildTopicBriefForDomain = (
  domain: DomainProfile,
  topicTemplateId: string
): string => {
  const tpl = domain.topicTemplates.find((t) => t.id === topicTemplateId)
    ?? domain.topicTemplates.find((t) => t.id === domain.defaultTopicTemplateId)
    ?? domain.topicTemplates[0];
  if (!tpl) throw new Error(`[openai] Domain "${domain.id}" has no topic templates`);
  return [
    `Topic template: ${tpl.label}.`,
    `High-yield angle: ${tpl.headline}`,
    `Why this works: ${tpl.whyItWorks}`,
    `Problem frame: ${tpl.problemFrame}`,
    `Scene formula:\n- ${tpl.sceneFormula.join("\n- ")}`,
    `Share cue: ${tpl.shareCue}`,
    `Prompt checklist: ${tpl.promptChecklist.join(" / ")}`
  ].join("\n");
};

const buildAudienceClause = (domain: DomainProfile): string => {
  const cohorts = domain.audienceSignal.primaryCohorts
    .map((c) => `${c.label} (${c.ageRange})`)
    .join(" + ");
  return `The audience is Chinese viewers of the "${domain.label}" vertical: ${cohorts}.`;
};

export const createCreativeBrief = async (
  provider: ScriptProvider,
  idea: string,
  contentPresetId: string | undefined,
  topicTemplateId: string | undefined,
  trace: TraceWriter | undefined,
  platformId: PlatformId | undefined,
  domain: DomainProfile
): Promise<CreativeBrief> => {
  const platformBrief = getPlatformBrief(platformId ?? "wechat");
  const resolvedContentPresetId = contentPresetId ?? domain.defaultContentPresetId;
  const resolvedTopicTemplateId = topicTemplateId ?? domain.defaultTopicTemplateId;
  const brief = await requestJson<CreativeBrief>({
    provider,
    schemaName: "creative_brief",
    schema: CREATIVE_BRIEF_SCHEMA,
    trace,
    userPrompt: [
      "Create a concise commercial creative brief for a short video.",
      buildAudienceClause(domain),
      `Vertical: ${domain.label} — ${domain.description}`,
      "Focus on trust, readability, conversion, and visual consistency.",
      "IMPORTANT: The brief MUST be tailored to the user's specific idea below, not the template's example topic.",
      platformBrief,
      "",
      `Content preset:\n${buildContentBriefForDomain(domain, resolvedContentPresetId)}`,
      "",
      `Topic template (structural guidance only):\n${buildTopicBriefForDomain(domain, resolvedTopicTemplateId)}`,
      "",
      `Idea (PRIMARY — the brief must be about this):\n${idea}`
    ].filter(Boolean).join("\n")
  });
  return normalizeCreativeBrief(brief);
};

export const createVideoPlan = async ({
  provider,
  idea,
  brief,
  contentPresetId,
  topicTemplateId,
  visualStyle,
  revisionNotes,
  previousPlan,
  trace,
  platformId,
  hookVariantOverride,
  ctaStrategyOverride,
  domain
}: {
  provider: ScriptProvider;
  idea: string;
  brief: CreativeBrief;
  contentPresetId?: string;
  topicTemplateId?: string;
  visualStyle?: VisualStyle;
  revisionNotes?: string[];
  previousPlan?: VideoPlan;
  trace?: TraceWriter;
  platformId?: PlatformId;
  hookVariantOverride?: HookVariantId;
  ctaStrategyOverride?: CtaStrategyId;
  domain: DomainProfile;
}): Promise<VideoPlan> => {
  const visualStyleClause = buildVisualStyleClause(visualStyle);
  const platformBrief = getPlatformBrief(platformId ?? "wechat");
  const resolvedContentPresetId = contentPresetId ?? domain.defaultContentPresetId;
  const resolvedTopicTemplateId = topicTemplateId ?? domain.defaultTopicTemplateId;
  const promptParts = [
    "Create a commercial-quality short video plan. Make it trustworthy, readable, and conversion-oriented.",
    `Vertical context: ${domain.label} — ${domain.description}`,
    buildAudienceClause(domain),
    platformBrief,
    "",
    `Idea (PRIMARY — the video MUST be about this topic):\n${idea}`,
    "",
    `Creative direction: ${brief.emotionalGoal}. Trust signals: ${brief.trustSignals.join("、")}. Pacing: ${brief.pacingStrategy}. CTA style: ${brief.callToActionStyle}.`,
    "",
    `Content preset:\n${buildContentBriefForDomain(domain, resolvedContentPresetId)}`,
    "",
    `Topic template (structural guidance only — do NOT substitute its example for the user's idea):\n${buildTopicBriefForDomain(domain, resolvedTopicTemplateId)}`
  ].filter(Boolean);

  // Knowledge base is already injected via enrichedIdea in iterative-plan-agent.ts.
  // Do NOT inject again here to avoid duplicate tokens.

  if (visualStyleClause) {
    promptParts.push("", visualStyleClause);
  }

  if (previousPlan) {
    promptParts.push("", `Current plan draft:\n${JSON.stringify(previousPlan)}`);
  }

  if (revisionNotes && revisionNotes.length > 0) {
    promptParts.push("", `Revision priorities:\n- ${revisionNotes.join("\n- ")}`);
  }

  if (hookVariantOverride) {
    promptParts.push(
      "",
      renderHookPrompt(hookVariantOverride, idea, {contentPreset: contentPresetId}, domain)
    );
  }

  if (ctaStrategyOverride) {
    promptParts.push("", renderCtaPromptClause(ctaStrategyOverride, idea, domain));
  }

  // Bridge clause always injected — the rule set is short, tightly scoped, and
  // harmless to repeat when runIterativePlanAgent also injects it upstream.
  // Without this, the harness path (which bypasses the agent) ships plans
  // where Scene 2 opens with "首先" / "第一点" instead of a momentum bridge.
  promptParts.push("", renderBridgePromptClause());

  const plan = await requestJson<VideoPlan>({
    provider,
    schemaName: "video_plan",
    schema: videoPlanJsonSchema,
    userPrompt: promptParts.join("\n"),
    trace,
    temperature: 0.55
  });

  const {presenterOverlay: _drop, ...cleanPlan} = plan as Record<string, unknown>;
  const normalizedPlan = await normalizePlanPalettesWithTrace(cleanPlan, trace);
  return videoPlanSchema.parse(normalizedPlan);
};

const reviewVideoPlan = async ({
  provider,
  idea,
  plan,
  contentPresetId,
  trace,
  domain
}: {
  provider: ScriptProvider;
  idea: string;
  plan: VideoPlan;
  contentPresetId?: string;
  trace?: TraceWriter;
  domain: DomainProfile;
}): Promise<PlanReview> => {
  const resolvedContentPresetId = contentPresetId ?? domain.defaultContentPresetId;
  const review = await requestJson<PlanReview>({
    provider,
    schemaName: "plan_review",
    schema: PLAN_REVIEW_SCHEMA,
    trace,
    userPrompt: [
      "Review this short video plan as a commercial creative director.",
      `Vertical: ${domain.label} — ${domain.description}`,
      "Score clarity, trust, readability, emotional resonance, conversion strength, and visual consistency.",
      "Set shouldRevise to true if the plan drifts from the idea or is not strong enough for commercial delivery.",
      "",
      `Idea (PRIMARY topic):\n${idea}`,
      "",
      `Content preset:\n${buildContentBriefForDomain(domain, resolvedContentPresetId)}`,
      "",
      `Plan:\n${JSON.stringify(plan)}`
    ].filter(Boolean).join("\n")
  });
  return normalizePlanReview(review);
};

export const generateVideoPlan = async (
  idea: string,
  options: GenerateVideoPlanOptions = {}
): Promise<VideoPlan> => {
  // Resolve the active domain up-front so every downstream call has a
  // concrete DomainProfile (defaults to senior-life when no domainId).
  await import("../domains/bootstrap");
  const {resolveDomainProfile} = await import("../domains");
  const domain = resolveDomainProfile(options.domainId);

  const provider = getScriptProvider(options.provider);
  const qualityMode = getScriptQualityMode(options.qualityMode);
  const contentPresetId =
    options.contentPresetId && domain.contentPresets.some((p) => p.id === options.contentPresetId)
      ? options.contentPresetId
      : domain.defaultContentPresetId;
  // Use LLM-based classification when no explicit template is provided AND
  // the active domain declares capabilities.llmTopicClassifier = true
  // (today only senior-life, which has the trained template bank). Other
  // domains fall back to their declared defaultTopicTemplateId.
  const topicTemplateId = options.topicTemplateId
    ? (domain.topicTemplates.some((t) => t.id === options.topicTemplateId)
        ? (options.topicTemplateId as string)
        : domain.defaultTopicTemplateId)
    : (domain.capabilities?.llmTopicClassifier
        ? await classifyTopicTemplate({idea, contentPresetId, provider})
        : domain.defaultTopicTemplateId);
  const visualStyle = options.visualStyle;
  const trace = options.trace;

  await trace?.log("script.start", "Starting video plan generation.", {
    provider,
    qualityMode,
    contentPresetId,
    topicTemplateId,
    visualStyle,
    idea
  });

  if (qualityMode === "fast") {
    const fastPlan = await createVideoPlan({
      provider,
      idea,
      brief: DEFAULT_CREATIVE_BRIEF,
      contentPresetId,
      topicTemplateId,
      visualStyle,
      trace,
      hookVariantOverride: options.hookVariantOverride,
      ctaStrategyOverride: options.ctaStrategyOverride,
      domain
    });
    await trace?.log("script.complete", "Fast script generation completed.", {
      sceneCount: fastPlan.scenes.length
    });
    return refineVideoPlanLocally(fastPlan);
  }

  const brief = DEFAULT_CREATIVE_BRIEF;
  await trace?.log("script.brief", "Using default creative brief (LLM brief call eliminated).", brief);
  const initialPlan = refineVideoPlanLocally(
    await createVideoPlan({
      provider,
      idea,
      brief,
      contentPresetId,
      topicTemplateId,
      visualStyle,
      trace,
      hookVariantOverride: options.hookVariantOverride,
      ctaStrategyOverride: options.ctaStrategyOverride,
      domain
    })
  );
  await trace?.log("script.initial", "Initial plan generated.", {
    sceneCount: initialPlan.scenes.length
  });

  const localIssues = assessVideoPlan(initialPlan);
  const review = await reviewVideoPlan({
    provider,
    idea,
    plan: initialPlan,
    contentPresetId,
    trace,
    domain
  });
  await trace?.log("script.review", "Review completed.", {
    localIssues,
    review
  });

  const mergedIssues = [...new Set([...localIssues, ...review.issues, ...review.revisionPriorities])];
  if (!review.shouldRevise && mergedIssues.length === 0) {
    return initialPlan;
  }

  const revisedPlan = refineVideoPlanLocally(
    await createVideoPlan({
      provider,
      idea,
      brief,
      contentPresetId,
      topicTemplateId,
      visualStyle,
      revisionNotes: mergedIssues.slice(0, 8),
      previousPlan: initialPlan,
      trace,
      hookVariantOverride: options.hookVariantOverride,
      ctaStrategyOverride: options.ctaStrategyOverride,
      domain
    })
  );
  await trace?.log("script.revised", "Revised plan generated.", {
    sceneCount: revisedPlan.scenes.length
  });

  const revisedIssues = assessVideoPlan(revisedPlan);
  if (revisedIssues.length > 0 && revisedIssues.length < mergedIssues.length) {
    return revisedPlan;
  }

  await trace?.log("script.complete", "Video plan generation completed.", {
    sceneCount: revisedPlan.scenes.length
  });
  return revisedPlan;
};
