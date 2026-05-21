import type {DomainProfile} from "../types";
import {registerDomain} from "../index";
import {RETIREMENT_LIFE_AUDIENCE_SIGNAL} from "./audience-signal";
import {RETIREMENT_LIFE_ASSET_STYLE} from "./asset-style";
import {RETIREMENT_LIFE_COMPLIANCE_PROFILE} from "./compliance-profile";
import {
  RETIREMENT_LIFE_CONTENT_PRESETS,
  RETIREMENT_LIFE_DEFAULT_CONTENT_PRESET_ID
} from "./content-presets";
import {RETIREMENT_LIFE_CTA_PALETTE} from "./cta-palette";
import {
  RETIREMENT_LIFE_HOOK_DICTIONARY,
  RETIREMENT_LIFE_HOOK_SKELETONS
} from "./hook-dictionary";
import {
  RETIREMENT_LIFE_TOPIC_TEMPLATES,
  RETIREMENT_LIFE_DEFAULT_TOPIC_TEMPLATE_ID
} from "./topic-templates";

/**
 * `retirement-life` — emotional / lifestyle vertical centred on the
 * freshly-retired cohort (55-68) and the caring adult child (30-55).
 * Zero medical framing; stories and small moments are the unit of
 * content. Platform-safe and naturally high-share via adult-child
 * forwarders.
 */
export const RETIREMENT_LIFE_DOMAIN: DomainProfile = {
  id: "retirement-life",
  label: "退休生活 · 代际温情",
  englishLabel: "Retirement Life",
  description:
    "围绕刚退休的人、老两口、爷孙日常、社区同龄圈和老物件怀旧的真实生活故事。情感驱动分享。",
  audienceSignal: RETIREMENT_LIFE_AUDIENCE_SIGNAL,
  contentPresets: RETIREMENT_LIFE_CONTENT_PRESETS,
  defaultContentPresetId: RETIREMENT_LIFE_DEFAULT_CONTENT_PRESET_ID,
  topicTemplates: RETIREMENT_LIFE_TOPIC_TEMPLATES,
  defaultTopicTemplateId: RETIREMENT_LIFE_DEFAULT_TOPIC_TEMPLATE_ID,
  hookDictionary: RETIREMENT_LIFE_HOOK_DICTIONARY,
  hookSkeletons: RETIREMENT_LIFE_HOOK_SKELETONS,
  defaultHookSkeletonId: "first_day_retire_v1",
  ctaPalette: RETIREMENT_LIFE_CTA_PALETTE,
  presenterConstraint: {
    allowedPersonaIds: ["wise_aunt", "neighbor_uncle"],
    defaultPersonaId: "wise_aunt"
  },
  voiceConstraint: {
    allowedVoiceIds: [
      "elderly_female",
      "elderly_standard",
      "wise_elder",
      "professional_female"
    ],
    defaultVoiceId: "elderly_female"
  },
  complianceProfile: RETIREMENT_LIFE_COMPLIANCE_PROFILE,
  assetStylePack: RETIREMENT_LIFE_ASSET_STYLE,
  tagPalette: [
    "退休日记", "老两口", "爷孙日常", "社区生活", "老物件",
    "同龄圈", "银发故事"
  ],
  hashtagExamples: [
    "#退休日记", "#老两口的日子", "#爷孙日常", "#社区生活",
    "#老物件故事"
  ],
  scoringBias: {
    dailyLife: 1.2,
    bodyOrSymptom: 0,
    counterIntuitive: 0.6,
    caution: 0.5
  },
  capabilities: {
    // M3+ rollout (产品决定 ③): Tier-2 域获得明确投入。retirement-life
    // 是情感驱动域，AI 建议在低样本期帮助不大（生成的"主题"会偏机械），
    // 所以暂不开 aiTopicSuggestion；先靠手工累积 30 条样本，再 flip。
    // 分析 dashboard 入口已暴露（empty-state 模式，引导用户先发布累积）。
    hasAnalyticsDashboard: true,
    publishedSampleCount: 2,
    growthTier: "cold-start"
  }
};

registerDomain(RETIREMENT_LIFE_DOMAIN);

export {
  RETIREMENT_LIFE_AUDIENCE_SIGNAL,
  RETIREMENT_LIFE_ASSET_STYLE,
  RETIREMENT_LIFE_COMPLIANCE_PROFILE,
  RETIREMENT_LIFE_CONTENT_PRESETS,
  RETIREMENT_LIFE_CTA_PALETTE,
  RETIREMENT_LIFE_HOOK_DICTIONARY,
  RETIREMENT_LIFE_HOOK_SKELETONS,
  RETIREMENT_LIFE_TOPIC_TEMPLATES
};
