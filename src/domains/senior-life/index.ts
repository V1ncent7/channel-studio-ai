import type {DomainProfile} from "../types";
import {registerDomain} from "../index";
import {SENIOR_LIFE_AUDIENCE_SIGNAL} from "./audience-signal";
import {SENIOR_LIFE_ASSET_STYLE} from "./asset-style";
import {SENIOR_LIFE_COMPLIANCE_PROFILE} from "./compliance-profile";
import {
  SENIOR_LIFE_CONTENT_PRESETS,
  SENIOR_LIFE_DEFAULT_CONTENT_PRESET_ID
} from "./content-presets";
import {SENIOR_LIFE_CTA_PALETTE} from "./cta-palette";
import {
  SENIOR_LIFE_HOOK_DICTIONARY,
  SENIOR_LIFE_HOOK_SKELETONS
} from "./hook-dictionary";
import {
  SENIOR_LIFE_TOPIC_TEMPLATES,
  SENIOR_LIFE_DEFAULT_TOPIC_TEMPLATE_ID
} from "./topic-templates";

/**
 * `senior-life` — Channel Studio's primary domain for middle-aged-and-
 * older audiences. Emphasises seasonal rhythm, family warmth, and daily
 * life tips. Medical content is gated behind the strict WeChat 视频号
 * compliance profile.
 *
 * This domain is the default fallback when no --domain is specified,
 * preserving backward compatibility for plans generated before the
 * Channel Studio repositioning.
 */
export const SENIOR_LIFE_DOMAIN: DomainProfile = {
  id: "senior-life",
  label: "银龄生活",
  englishLabel: "Senior Life",
  description:
    "中老年受众为主，覆盖节气养生、居家安全、情绪心理、退休生活等。医疗敏感话题走严格合规闸门。",
  audienceSignal: SENIOR_LIFE_AUDIENCE_SIGNAL,
  contentPresets: SENIOR_LIFE_CONTENT_PRESETS,
  defaultContentPresetId: SENIOR_LIFE_DEFAULT_CONTENT_PRESET_ID,
  topicTemplates: SENIOR_LIFE_TOPIC_TEMPLATES,
  defaultTopicTemplateId: SENIOR_LIFE_DEFAULT_TOPIC_TEMPLATE_ID,
  hookDictionary: SENIOR_LIFE_HOOK_DICTIONARY,
  hookSkeletons: SENIOR_LIFE_HOOK_SKELETONS,
  defaultHookSkeletonId: "first_person_concrete_v1",
  ctaPalette: SENIOR_LIFE_CTA_PALETTE,
  presenterConstraint: {
    allowedPersonaIds: [
      "wise_aunt",
      "neighbor_uncle",
      "community_teacher",
      "wellness_professional"
    ],
    defaultPersonaId: "wellness_professional"
  },
  voiceConstraint: {
    allowedVoiceIds: [
      "professional_female",
      "steady_male",
      "wise_elder",
      "news_female",
      "elderly_standard",
      "elderly_hearing",
      "elderly_meditation",
      "elderly_female",
      "ink_painting_narrator"
    ],
    defaultVoiceId: "professional_female"
  },
  complianceProfile: SENIOR_LIFE_COMPLIANCE_PROFILE,
  assetStylePack: SENIOR_LIFE_ASSET_STYLE,
  tagPalette: [
    "节气", "生活小窍门", "居家安全", "退休生活", "家常味道",
    "社区趣事", "邻里互助", "代际温情"
  ],
  hashtagExamples: [
    "#节气生活", "#居家小窍门", "#退休日常", "#家常味道", "#邻里故事"
  ],
  scoringBias: {
    dailyLife: 1.1,
    benefit: 1.0,
    bodyOrSymptom: 1.0,
    specificCount: 1.2
  },
  capabilities: {
    // senior-life has the production analytics corpus that drives the
    // /api/topics/redo-from-data endpoint + analytics dashboard.
    redoFromData: true,
    hasAnalyticsDashboard: true,
    // Only senior-life has the trained template bank needed by the
    // LLM-based classifyTopicTemplate classifier. Other domains use their
    // declared defaultTopicTemplateId directly.
    llmTopicClassifier: true,
    aiTopicSuggestion: true,
    // M3+ rollout (产品决定 ③): senior-life is the production reference.
    // 19 published videos from April analytics brief + ongoing inflow.
    publishedSampleCount: 19,
    growthTier: "production"
  }
};

// Eagerly register on import. Domain consumers just import from
// "src/domains" and the registry is populated by side effect.
registerDomain(SENIOR_LIFE_DOMAIN);

export {
  SENIOR_LIFE_AUDIENCE_SIGNAL,
  SENIOR_LIFE_ASSET_STYLE,
  SENIOR_LIFE_COMPLIANCE_PROFILE,
  SENIOR_LIFE_CONTENT_PRESETS,
  SENIOR_LIFE_CTA_PALETTE,
  SENIOR_LIFE_HOOK_DICTIONARY,
  SENIOR_LIFE_HOOK_SKELETONS,
  SENIOR_LIFE_TOPIC_TEMPLATES
};
