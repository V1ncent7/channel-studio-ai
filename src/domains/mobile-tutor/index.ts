import type {DomainProfile} from "../types";
import {registerDomain} from "../index";
import {MOBILE_TUTOR_AUDIENCE_SIGNAL} from "./audience-signal";
import {MOBILE_TUTOR_ASSET_STYLE} from "./asset-style";
import {MOBILE_TUTOR_COMPLIANCE_PROFILE} from "./compliance-profile";
import {
  MOBILE_TUTOR_CONTENT_PRESETS,
  MOBILE_TUTOR_DEFAULT_CONTENT_PRESET_ID
} from "./content-presets";
import {MOBILE_TUTOR_CTA_PALETTE} from "./cta-palette";
import {
  MOBILE_TUTOR_HOOK_DICTIONARY,
  MOBILE_TUTOR_HOOK_SKELETONS
} from "./hook-dictionary";
import {
  MOBILE_TUTOR_TOPIC_TEMPLATES,
  MOBILE_TUTOR_DEFAULT_TOPIC_TEMPLATE_ID
} from "./topic-templates";

/**
 * `mobile-tutor` — smartphone coaching for the elderly, scripted by
 * the adult child who would otherwise explain over the phone. Primary
 * driver of growth is adult-child forwarding.
 */
export const MOBILE_TUTOR_DOMAIN: DomainProfile = {
  id: "mobile-tutor",
  label: "手机教学 · 教爸妈用",
  englishLabel: "Mobile Tutor",
  description:
    "替儿女把\"教爸妈用手机\"这一段讲清楚。覆盖微信、支付、挂号、打车、防误触。平台安全风险以金融安全为主，没有医疗合规问题。",
  audienceSignal: MOBILE_TUTOR_AUDIENCE_SIGNAL,
  contentPresets: MOBILE_TUTOR_CONTENT_PRESETS,
  defaultContentPresetId: MOBILE_TUTOR_DEFAULT_CONTENT_PRESET_ID,
  topicTemplates: MOBILE_TUTOR_TOPIC_TEMPLATES,
  defaultTopicTemplateId: MOBILE_TUTOR_DEFAULT_TOPIC_TEMPLATE_ID,
  hookDictionary: MOBILE_TUTOR_HOOK_DICTIONARY,
  hookSkeletons: MOBILE_TUTOR_HOOK_SKELETONS,
  defaultHookSkeletonId: "scenario_stuck_v1",
  ctaPalette: MOBILE_TUTOR_CTA_PALETTE,
  presenterConstraint: {
    allowedPersonaIds: ["wellness_professional", "community_teacher"],
    defaultPersonaId: "wellness_professional"
  },
  voiceConstraint: {
    allowedVoiceIds: [
      "professional_female",
      "news_female",
      "elderly_hearing",
      "elderly_standard"
    ],
    defaultVoiceId: "professional_female"
  },
  complianceProfile: MOBILE_TUTOR_COMPLIANCE_PROFILE,
  assetStylePack: MOBILE_TUTOR_ASSET_STYLE,
  tagPalette: [
    "教爸妈", "手机教学", "微信教学", "老年模式", "防误触",
    "银发数字", "子女必转"
  ],
  hashtagExamples: [
    "#教爸妈用手机", "#微信教学", "#老年模式", "#数字反哺",
    "#子女必转"
  ],
  scoringBias: {
    dailyLife: 1.2,
    bodyOrSymptom: 0,
    specificCount: 1.3,
    caution: 1.1
  },
  capabilities: {
    // M3+ rollout (产品决定 ③): mobile-tutor 的"教程类"内容结构强（步骤
    // 1-2-3-4），AI 建议在中等样本期就能产出合理选题（"教爸妈用 X 功能"
    // 模板足够明确）。暂不开 aiTopicSuggestion 等待 30+ 样本验证 hook
    // formulas，但分析 dashboard 入口开放。
    hasAnalyticsDashboard: true,
    publishedSampleCount: 0,
    growthTier: "cold-start"
  }
};

registerDomain(MOBILE_TUTOR_DOMAIN);

export {
  MOBILE_TUTOR_AUDIENCE_SIGNAL,
  MOBILE_TUTOR_ASSET_STYLE,
  MOBILE_TUTOR_COMPLIANCE_PROFILE,
  MOBILE_TUTOR_CONTENT_PRESETS,
  MOBILE_TUTOR_CTA_PALETTE,
  MOBILE_TUTOR_HOOK_DICTIONARY,
  MOBILE_TUTOR_HOOK_SKELETONS,
  MOBILE_TUTOR_TOPIC_TEMPLATES
};
