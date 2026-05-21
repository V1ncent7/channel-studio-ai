/**
 * Channel Studio — Domain Profile type system
 * ===========================================
 *
 * A DomainProfile is the unit of pluggable vertical content strategy. The
 * generation engine (hook variants, CTA strategies, compliance gate, asset
 * generators, iterative plan agent) is domain-agnostic and reads from a
 * DomainProfile at runtime.
 *
 * One DomainProfile = one editorial vertical (e.g. 银龄养生 / 家常菜 /
 * 退休生活 / 手机教学 / 防骗). Swapping the profile swaps the entire
 * creative + compliance posture of the pipeline without touching core code.
 *
 * Design principles
 * -----------------
 * 1. DomainProfile is pure data + narrow helper functions. Avoid embedding
 *    control flow here.
 * 2. Fields that would force every domain to restate the same boilerplate
 *    (e.g. font sizes, pause durations) are gathered under AudienceSignal
 *    so sibling domains can share an AudienceSignal record.
 * 3. Where a field is domain-variable but frequently similar
 *    (hookSkeletons, complianceProfile), we expose the full spec rather
 *    than an enum so per-domain overrides stay first-class.
 * 4. Nothing in this file mentions "elderly" or "health" — that lives in
 *    src/domains/senior-life/ and similar.
 */

// ── Audience ────────────────────────────────────────────────

/**
 * An audience cohort is a single viewer role the domain addresses. A
 * domain may target one primary cohort (e.g. the elderly themselves) plus
 * one or more secondary cohorts (e.g. their adult children forwarding the
 * content). CTA strategies reference cohort ids to keep copy appropriate.
 */
export type AudienceCohort = {
  id: string;
  label: string;
  ageRange: string;
  viewerRole: "content-subject" | "forwarder" | "helper" | "buyer" | "learner";
  description: string;
};

export type AudienceLanguageTone =
  | "warm-elder"
  | "practical-peer"
  | "intimate-family"
  | "news-serious"
  | "tutorial-patient"
  | "playful-youth";

/**
 * Speech, subtitle, and pacing preferences that downstream TTS / caption /
 * font layers should honour. Elderly domains use slower pace + shorter
 * lines + larger fonts; generalist domains relax these.
 */
export type AudienceSignal = {
  primaryCohorts: AudienceCohort[];
  languageTone: AudienceLanguageTone;
  speechPaceCharsPerSec: number;
  maxSubtitleCharsPerLine: number;
  minFontSizePx: number;
  interSentencePauseMs: number;
  avoidVocabulary: string[];
  ageMarkers: string[];
};

// ── Hook generation ─────────────────────────────────────────

/**
 * Dictionaries consumed by the domain-neutral hook scorer and the LLM
 * hook-variant generator. Each field is a plain array so domains can
 * share or diverge independently. Empty arrays are allowed where a
 * domain has no vocabulary in that slot.
 */
export type HookDictionary = {
  timeAnchors: string[];
  objectAnchors: string[];
  subjectParts: string[];
  subjectStates: string[];
  reversalMarkers: string[];
  cautionMarkers: string[];
  benefitTerms: string[];
  dailyLifeTerms: string[];
  avoidTemplates: string[];
};

export type HookSkeletonSpec = {
  id: string;
  label: string;
  description: string;
  template: string;
  example: string;
  avoidPatterns: string[];
};

// ── Compliance ──────────────────────────────────────────────

export type ComplianceSeverity = "block" | "soften" | "warn";

export type ComplianceRule = {
  id: string;
  pattern: string;
  patternFlags?: string;
  severity: ComplianceSeverity;
  reason: string;
  replacement?: string;
};

export type ComplianceProfile = {
  id: string;
  label: string;
  description: string;
  rules: ComplianceRule[];
  softenMap: Record<string, string>;
  presenterConstraints: string[];
  tagBlacklist: string[];
  disclaimerRequired: boolean;
  disclaimerText?: string;
};

// ── CTA & topic ─────────────────────────────────────────────

export type CtaStrategySpec = {
  id: string;
  label: string;
  audienceCohortId: string;
  psychology: string;
  template: string;
  example: string;
  badExamples: string[];
};

export type CtaPalette = {
  strategies: CtaStrategySpec[];
  defaultStrategyId: string;
};

export type TopicRiskLevel = "safe" | "medium" | "high" | "blocked";

export type TopicTemplateSpec = {
  id: string;
  label: string;
  headline: string;
  whyItWorks: string;
  riskLevel: TopicRiskLevel;
  contentPresetId: string;
  problemFrame: string;
  sceneFormula: string[];
  shareCue: string;
  promptTemplate: string;
  promptChecklist: string[];
  recommendedVoicePresetId?: string;
  recommendedPresenterPresetId?: string;
  seedKeywords: string[];
};

export type ContentPresetSpec = {
  id: string;
  label: string;
  description: string;
  planningGuide: string;
  visualGuide: string;
  recommendedTopics: string[];
};

// ── Presenter, voice, assets ────────────────────────────────

export type PresenterConstraint = {
  allowedPersonaIds: string[];
  defaultPersonaId: string;
};

export type VoiceConstraint = {
  allowedVoiceIds: string[];
  defaultVoiceId: string;
};

export type AssetStylePack = {
  colorPaletteHint: string;
  subjectHints: string[];
  sceneHints: string[];
  forbiddenVisuals: string[];
  fontPresetDefault: "clean" | "warm" | "classical";
  visualStyleDefault: "realistic" | "ink-painting" | "warm-illustration";
  /** Whether to stamp a presenter-avatar overlay onto every scene.
   *   "domain-presenter" (default for explainer/authority verticals):
   *     renders the active presenterPresetId's avatar PNG in the corner.
   *   "none":
   *     don't render any presenter overlay. Use for first-person narrator
   *     videos (e.g. retirement-life grandma) where the character bible
   *     IS the on-screen subject — a second "spokesperson" avatar just
   *     creates a "who's this other person?" moment.
   */
  presenterOverlayMode?: "domain-presenter" | "none";
};

// ── Scoring bias ────────────────────────────────────────────

/**
 * Per-domain multipliers layered on top of the generic hook score. Keys
 * must match fields of HookScoreBreakdown in src/lib/hook-variants.ts. A
 * value of 1.0 is a no-op; >1 amplifies, <1 attenuates, 0 disables.
 */
export type HookScoreBiasProfile = Record<string, number>;

// ── Capabilities ────────────────────────────────────────────

/**
 * Optional feature gates that depend on data a domain has accumulated
 * (historical analytics, enough published samples, etc). When a flag is
 * absent we treat it as `false` — so adding a new capability here is a
 * non-breaking change for existing domains.
 *
 * Keep this intentionally small and orthogonal — each flag should map to
 * exactly one runtime feature. Add a comment next to every new flag
 * telling future readers where the feature is consumed.
 */
export type DomainCapabilities = {
  /** `/api/topics/redo-from-data` and analytics-driven topic regeneration.
   *  Requires a populated `data_analysis/analytics/snapshot-latest.json`
   *  under this domain's account. senior-life = true (prod analytics exist);
   *  other domains = undefined until they accumulate their own analytics. */
  redoFromData?: boolean;
  /** Whether the domain can surface its own analytics dashboard. Today
   *  only senior-life has analytics wired; reserved so the analytics page
   *  can eventually filter content by domain. */
  hasAnalyticsDashboard?: boolean;
  /** Use the LLM-based topic-template classifier (elder-content.ts'
   *  `classifyTopicTemplate`) when the caller didn't specify a template
   *  explicitly. Only senior-life has the training data / template bank
   *  that classifier needs; other domains fall back to their declared
   *  `defaultTopicTemplateId`. Consumed in `openai.ts:generateVideoPlan`. */
  llmTopicClassifier?: boolean;
  /** Whether "AI 建议" (LLM / rule-based topic suggestion) is exposed for
   *  this domain. Tier-1 domains (with validated content data) get the
   *  full suggestion pipeline; Tier-2 domains hide the button until they
   *  accumulate enough samples to make suggestions useful. Consumed by
   *  /api/topics/suggest-ai and the dashboard AI-建议 button. */
  aiTopicSuggestion?: boolean;
  /**
   * M3+ capability rollout (产品决定 ③: Tier-2 投入). Indicates how many
   * published samples the domain has accumulated. Drives the
   * "成长路径" UI (BP-12): domains below 30 see a "still cold-start" hint
   * + manual-only mode; >= 30 unlocks AI suggestion + analytics dashboard
   * automatically (rather than requiring a manual `aiTopicSuggestion: true`
   * flip per domain). Counted by `lib/schedule/schedule-repo.ts` against
   * `status="published"` entries; refreshed daily by an analytics job.
   * Optional — domains can still opt in explicitly via the flags above.
   */
  publishedSampleCount?: number;
  /**
   * M3+ growth tier (产品决定 ③). Display-only enum derived from
   * `publishedSampleCount` thresholds:
   *   - "cold-start"    0-9    samples → manual-only, no AI / no analytics
   *   - "warming-up"   10-29   samples → AI suggestion (rule fallback only)
   *   - "production"   30+     samples → full features
   * UI surfaces this as a Pill in DomainSelector so operators see "where
   * each domain is on the growth curve" rather than guessing why a flag
   * is on / off.
   */
  growthTier?: "cold-start" | "warming-up" | "production";
};

// ── The profile itself ──────────────────────────────────────

export type DomainProfile = {
  id: string;
  label: string;
  englishLabel: string;
  description: string;
  audienceSignal: AudienceSignal;
  contentPresets: ContentPresetSpec[];
  defaultContentPresetId: string;
  topicTemplates: TopicTemplateSpec[];
  defaultTopicTemplateId: string;
  hookDictionary: HookDictionary;
  hookSkeletons: HookSkeletonSpec[];
  defaultHookSkeletonId: string;
  ctaPalette: CtaPalette;
  presenterConstraint: PresenterConstraint;
  voiceConstraint: VoiceConstraint;
  complianceProfile: ComplianceProfile;
  assetStylePack: AssetStylePack;
  tagPalette: string[];
  hashtagExamples: string[];
  scoringBias?: HookScoreBiasProfile;
  /** Optional capability flags — see DomainCapabilities. Domains opt in
   *  to features like analytics-based redo by setting the matching flag
   *  to true. Omitting the field is equivalent to all-false. */
  capabilities?: DomainCapabilities;
};
