/**
 * A/B Prompt Variant Testing — compare different prompt strategies
 * for script generation quality.
 *
 * Generates multiple video plans from the same idea using different
 * prompt variations (hook style, CTA style, structure, tone) and
 * scores them via the existing quality heuristics.
 */

import type {VideoPlan, VisualStyle} from "../types";
import type {TraceWriter} from "./trace";
import type {ScriptProvider} from "./openai";
import {createCreativeBrief, createVideoPlan} from "./openai";
import {assessWechatVideoChannelFit} from "./wechat-video-channel";
import {runAbTest, type AbTestReport, type AbTestVariant} from "./ab-testing";

// ── Prompt variation definitions ────────────────────────────

export type PromptVariationType =
  | "hook_style"
  | "cta_style"
  | "structure"
  | "tone";

export type PromptVariant = {
  id: string;
  type: PromptVariationType;
  label: string;
  promptModifier: string;
};

export const HOOK_VARIANTS: PromptVariant[] = [
  {
    id: "hook_question",
    type: "hook_style",
    label: "提问式开头",
    promptModifier: "The hook MUST be a direct question to the viewer that creates curiosity. Example: '你知道为什么每天早上…？'"
  },
  {
    id: "hook_surprise",
    type: "hook_style",
    label: "反常识开头",
    promptModifier: "The hook MUST start with a surprising or counter-intuitive fact. Example: '99%的人都做错了，其实…'"
  },
  {
    id: "hook_scenario",
    type: "hook_style",
    label: "场景式开头",
    promptModifier: "The hook MUST paint a specific familiar scenario the viewer recognizes. Example: '早上起来又觉得头晕，血压一量又高了…'"
  }
];

export const CTA_VARIANTS: PromptVariant[] = [
  {
    id: "cta_bookmark",
    type: "cta_style",
    label: "收藏型CTA",
    promptModifier: "End with a CTA focused on bookmarking/saving for later: '先收藏起来，照着做'. Do NOT ask for likes or follows."
  },
  {
    id: "cta_share",
    type: "cta_style",
    label: "转发型CTA",
    promptModifier: "End with a CTA focused on sharing to family: '转给家人看看，别让他们再犯这个错'. Do NOT ask for likes."
  },
  {
    id: "cta_comment",
    type: "cta_style",
    label: "互动型CTA",
    promptModifier: "End with a CTA focused on engagement: '你平时是怎么做的？评论区告诉我'. Invite discussion."
  }
];

export const TONE_VARIANTS: PromptVariant[] = [
  {
    id: "tone_warm",
    type: "tone",
    label: "温暖亲切",
    promptModifier: "Use an extremely warm, caring, family-like tone throughout. Like a loving daughter explaining to her mother."
  },
  {
    id: "tone_authoritative",
    type: "tone",
    label: "专业权威",
    promptModifier: "Use a professional, authoritative but accessible tone. Like a trusted doctor giving practical advice."
  },
  {
    id: "tone_neighborly",
    type: "tone",
    label: "邻里拉家常",
    promptModifier: "Use a very casual, neighborly tone. Like an old friend chatting over tea, with colloquial expressions."
  }
];

// ── A/B test runner for prompts ─────────────────────────────

export type PromptAbTestOptions = {
  idea: string;
  provider: ScriptProvider;
  variants: PromptVariant[];
  contentPresetId?: string;
  topicTemplateId?: string;
  visualStyle?: VisualStyle;
  trace?: TraceWriter;
  /** Channel Studio domain profile (required — flows to createCreativeBrief
   *  + createVideoPlan so A/B variants stay in-vertical). */
  domain: import("../domains/types").DomainProfile;
};

export type PromptAbTestResult = AbTestReport & {
  plans: Array<{variantId: string; plan: VideoPlan; platformScore: number}>;
};

/**
 * Run A/B test comparing different prompt strategies on the same idea.
 * Each variant generates a full video plan and is scored for platform fit.
 */
export const runPromptAbTest = async ({
  idea,
  provider,
  variants,
  contentPresetId,
  topicTemplateId,
  visualStyle,
  trace,
  domain
}: PromptAbTestOptions): Promise<PromptAbTestResult> => {
  const plans: Array<{variantId: string; plan: VideoPlan; platformScore: number}> = [];

  const report = await runAbTest({
    testName: `Prompt A/B: ${idea.slice(0, 30)}…`,
    variants: variants.map((v): AbTestVariant => ({
      id: v.id,
      label: v.label,
      promptVariation: v.promptModifier
    })),
    runVariant: async (variant) => {
      const brief = await createCreativeBrief(
        provider,
        `${idea}\n\n[A/B VARIANT INSTRUCTION]: ${variant.promptVariation}`,
        contentPresetId,
        topicTemplateId,
        trace,
        undefined,
        domain
      );

      const plan = await createVideoPlan({
        provider,
        idea: `${idea}\n\n[A/B VARIANT INSTRUCTION]: ${variant.promptVariation}`,
        brief,
        contentPresetId,
        topicTemplateId,
        visualStyle,
        trace,
        domain
      });

      // Score using WeChat fit as default quality proxy
      const mockDraft = {
        plan,
        contentPresetId: contentPresetId ?? domain.defaultContentPresetId,
        topicTemplateId: topicTemplateId ?? domain.defaultTopicTemplateId,
        sceneReviews: plan.scenes.map(() => ({
          consistency: {score: 80, riskLevel: "low" as const, issues: []}
        }))
      };
      const fitReport = assessWechatVideoChannelFit(mockDraft as never);

      plans.push({variantId: variant.id, plan, platformScore: fitReport.score});

      return {
        engine: "prompt-variant",
        metadata: {
          title: plan.title,
          sceneCount: plan.scenes.length,
          hookLength: plan.hook.length,
          platformScore: fitReport.score
        }
      };
    },
    trace
  });

  // Determine winner by platform score
  const bestPlan = [...plans].sort((a, b) => b.platformScore - a.platformScore)[0];
  const enrichedReport: PromptAbTestResult = {
    ...report,
    winner: bestPlan?.variantId,
    plans
  };

  return enrichedReport;
};
