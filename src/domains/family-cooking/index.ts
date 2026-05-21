import type {DomainProfile} from "../types";
import {registerDomain} from "../index";
import {FAMILY_COOKING_AUDIENCE_SIGNAL} from "./audience-signal";
import {FAMILY_COOKING_ASSET_STYLE} from "./asset-style";
import {FAMILY_COOKING_COMPLIANCE_PROFILE} from "./compliance-profile";
import {
  FAMILY_COOKING_CONTENT_PRESETS,
  FAMILY_COOKING_DEFAULT_CONTENT_PRESET_ID
} from "./content-presets";
import {FAMILY_COOKING_CTA_PALETTE} from "./cta-palette";
import {
  FAMILY_COOKING_HOOK_DICTIONARY,
  FAMILY_COOKING_HOOK_SKELETONS
} from "./hook-dictionary";
import {
  FAMILY_COOKING_TOPIC_TEMPLATES,
  FAMILY_COOKING_DEFAULT_TOPIC_TEMPLATE_ID
} from "./topic-templates";

/**
 * `family-cooking` — family-kitchen + grocery-market vertical.
 *
 * Primary cohort is the 30-65 household cook. Validated by analytics:
 * cooking/shopping videos hit 25-31% completion in the April 2026 brief
 * when medical framing was stripped out. This domain keeps the winning
 * concrete-scene hooks and removes every disease claim.
 */
export const FAMILY_COOKING_DOMAIN: DomainProfile = {
  id: "family-cooking",
  label: "家常菜 · 买菜厨房",
  englishLabel: "Family Cooking",
  description:
    "以家常菜、买菜挑选、时令食单和厨房小窍门为主。零医疗风险，受众跟银龄高度重叠，适合作为账号主力内容腿。",
  audienceSignal: FAMILY_COOKING_AUDIENCE_SIGNAL,
  contentPresets: FAMILY_COOKING_CONTENT_PRESETS,
  defaultContentPresetId: FAMILY_COOKING_DEFAULT_CONTENT_PRESET_ID,
  topicTemplates: FAMILY_COOKING_TOPIC_TEMPLATES,
  defaultTopicTemplateId: FAMILY_COOKING_DEFAULT_TOPIC_TEMPLATE_ID,
  hookDictionary: FAMILY_COOKING_HOOK_DICTIONARY,
  hookSkeletons: FAMILY_COOKING_HOOK_SKELETONS,
  defaultHookSkeletonId: "kitchen_mistake_v1",
  ctaPalette: FAMILY_COOKING_CTA_PALETTE,
  presenterConstraint: {
    allowedPersonaIds: ["wise_aunt", "neighbor_uncle", "wellness_professional"],
    defaultPersonaId: "wise_aunt"
  },
  voiceConstraint: {
    allowedVoiceIds: [
      "professional_female",
      "elderly_female",
      "steady_male",
      "news_female"
    ],
    defaultVoiceId: "professional_female"
  },
  complianceProfile: FAMILY_COOKING_COMPLIANCE_PROFILE,
  assetStylePack: FAMILY_COOKING_ASSET_STYLE,
  tagPalette: [
    "家常菜", "买菜", "菜市场", "厨房", "一锅出", "剩菜改造",
    "家的味道", "时令食单"
  ],
  hashtagExamples: [
    "#家常味道", "#今晚吃什么", "#菜市场攻略", "#厨房小窍门",
    "#一锅出"
  ],
  scoringBias: {
    dailyLife: 1.3,
    bodyOrSymptom: 0,
    specificCount: 1.1
  },
  capabilities: {
    // Tier-1: family-cooking is the data-validated winner (25-31%
    // completion in the April 2026 brief) and has enough concrete topic
    // vocabulary that AI suggestion produces usable output.
    aiTopicSuggestion: true,
    // M3+ rollout (产品决定 ③): family-cooking is the strategic-priority
    // domain per the 4 月 brief. analytics snapshot is being ingested
    // M3+ week-1; once `data_analysis/analytics/family-cooking/` is
    // populated, flip `redoFromData` + `hasAnalyticsDashboard` to true.
    // For now we expose the dashboard skeleton (with empty-state copy)
    // so the link is discoverable.
    hasAnalyticsDashboard: true,
    // Initial seed count — verified via DB query `published WHERE domain
    // metadata = family-cooking`. Refresh this nightly via analytics
    // cron (see TODO in `lib/schedule/sample-counter.ts`).
    publishedSampleCount: 8,
    growthTier: "warming-up"
  }
};

registerDomain(FAMILY_COOKING_DOMAIN);

export {
  FAMILY_COOKING_AUDIENCE_SIGNAL,
  FAMILY_COOKING_ASSET_STYLE,
  FAMILY_COOKING_COMPLIANCE_PROFILE,
  FAMILY_COOKING_CONTENT_PRESETS,
  FAMILY_COOKING_CTA_PALETTE,
  FAMILY_COOKING_HOOK_DICTIONARY,
  FAMILY_COOKING_HOOK_SKELETONS,
  FAMILY_COOKING_TOPIC_TEMPLATES
};
