import type {DomainProfile} from "../types";
import {registerDomain} from "../index";
import {ANTI_SCAM_AUDIENCE_SIGNAL} from "./audience-signal";
import {ANTI_SCAM_ASSET_STYLE} from "./asset-style";
import {ANTI_SCAM_COMPLIANCE_PROFILE} from "./compliance-profile";
import {
  ANTI_SCAM_CONTENT_PRESETS,
  ANTI_SCAM_DEFAULT_CONTENT_PRESET_ID
} from "./content-presets";
import {ANTI_SCAM_CTA_PALETTE} from "./cta-palette";
import {
  ANTI_SCAM_HOOK_DICTIONARY,
  ANTI_SCAM_HOOK_SKELETONS
} from "./hook-dictionary";
import {
  ANTI_SCAM_TOPIC_TEMPLATES,
  ANTI_SCAM_DEFAULT_TOPIC_TEMPLATE_ID
} from "./topic-templates";

/**
 * `anti-scam` — reverse-scam education aimed at adult-child forwarders
 * and the elderly targets themselves. Platform-boosted category when
 * content cites 96110 guidelines and avoids naming brands / glamorising
 * scam technique.
 */
export const ANTI_SCAM_DOMAIN: DomainProfile = {
  id: "anti-scam",
  label: "反诈防骗",
  englishLabel: "Anti Scam",
  description:
    "拆解针对中老年群体的骗局套路，提供真实案例 + 识别信号 + 紧急处置四大内容类型。子女转发驱动。",
  audienceSignal: ANTI_SCAM_AUDIENCE_SIGNAL,
  contentPresets: ANTI_SCAM_CONTENT_PRESETS,
  defaultContentPresetId: ANTI_SCAM_DEFAULT_CONTENT_PRESET_ID,
  topicTemplates: ANTI_SCAM_TOPIC_TEMPLATES,
  defaultTopicTemplateId: ANTI_SCAM_DEFAULT_TOPIC_TEMPLATE_ID,
  hookDictionary: ANTI_SCAM_HOOK_DICTIONARY,
  hookSkeletons: ANTI_SCAM_HOOK_SKELETONS,
  defaultHookSkeletonId: "case_reveal_v1",
  ctaPalette: ANTI_SCAM_CTA_PALETTE,
  presenterConstraint: {
    allowedPersonaIds: ["community_teacher", "wellness_professional", "neighbor_uncle"],
    defaultPersonaId: "community_teacher"
  },
  voiceConstraint: {
    allowedVoiceIds: ["news_female", "professional_female", "steady_male"],
    defaultVoiceId: "news_female"
  },
  complianceProfile: ANTI_SCAM_COMPLIANCE_PROFILE,
  assetStylePack: ANTI_SCAM_ASSET_STYLE,
  tagPalette: [
    "反诈", "防骗", "子女必转", "社区安全", "真实案例",
    "识别套路", "家人群"
  ],
  hashtagExamples: [
    "#反诈防骗", "#子女必转", "#识别套路", "#真实案例",
    "#家庭安全"
  ],
  scoringBias: {
    caution: 1.3,
    counterIntuitive: 1.2,
    bodyOrSymptom: 0,
    specificCount: 1.1
  },
  capabilities: {
    // M3+ rollout (产品决定 ③): anti-scam 是平台扶持类，公开案例多，AI
    // 建议在初期就能产出合理选题（基于真实案例 + 96110 引导话术）。但
    // 同时高敏：错误信息成本高。先靠手工累积 + 严合规闸门验证；30+ 样
    // 本后自动 flip 到 production。
    hasAnalyticsDashboard: true,
    publishedSampleCount: 1,
    growthTier: "cold-start"
  }
};

registerDomain(ANTI_SCAM_DOMAIN);

export {
  ANTI_SCAM_AUDIENCE_SIGNAL,
  ANTI_SCAM_ASSET_STYLE,
  ANTI_SCAM_COMPLIANCE_PROFILE,
  ANTI_SCAM_CONTENT_PRESETS,
  ANTI_SCAM_CTA_PALETTE,
  ANTI_SCAM_HOOK_DICTIONARY,
  ANTI_SCAM_HOOK_SKELETONS,
  ANTI_SCAM_TOPIC_TEMPLATES
};
