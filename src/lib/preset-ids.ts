/**
 * Preset ID registry — stable identifiers for every preset the
 * pipeline can select. These IDs are what get recorded into
 * `plan.generationLineage` so retention analysis can correlate
 * outcomes back to specific preset choices deterministically.
 *
 * This module is an AGGREGATOR — it re-exports existing preset IDs
 * where available and declares stable IDs for the few preset
 * families that do not already use string keys (e.g., cover
 * strategy, prompt versions).
 *
 * If you add a new preset family, add it here so A/B attribution
 * stays deterministic across the codebase.
 */

import {ELDER_CONTENT_PRESETS, DEFAULT_ELDER_CONTENT_PRESET_ID} from "./elder-content";
import {PRESENTER_PRESETS, DEFAULT_PRESENTER_PRESET_ID} from "./presenter-presets";
import type {PresenterPresetId} from "./presenter-presets";
import {TOPIC_TEMPLATES} from "./topic-templates";
import type {TopicTemplateId} from "./topic-templates";
import {VOICE_PRESETS, DEFAULT_VOICE_PRESET_ID} from "./voice-presets";
import type {VoicePresetId} from "./voice-presets";

// ── Re-exports: already-stable IDs in the existing modules ─────────

export const CONTENT_PRESET_IDS = ELDER_CONTENT_PRESETS.map((p) => p.id);
export const PRESENTER_PRESET_IDS = PRESENTER_PRESETS.map((p) => p.id);
export const TOPIC_TEMPLATE_IDS = TOPIC_TEMPLATES.map((t) => t.id);
export const VOICE_PRESET_IDS = VOICE_PRESETS.map((v) => v.id);

export {
  DEFAULT_ELDER_CONTENT_PRESET_ID,
  DEFAULT_PRESENTER_PRESET_ID,
  DEFAULT_VOICE_PRESET_ID
};

export type {PresenterPresetId, TopicTemplateId, VoicePresetId};

// ── Derived IDs for preset families that do not have explicit IDs ──

/**
 * Visual style IDs — one per visual direction. Mirrors the VisualStyle
 * enum in types.ts but lives here so lineage payloads can use string
 * constants directly.
 */
export const VISUAL_STYLE_IDS = [
  "realistic",
  "ink-painting",
  "warm-illustration"
] as const;
export type VisualStyleId = (typeof VISUAL_STYLE_IDS)[number];

/**
 * Cover strategy IDs. The cover-composer module currently takes
 * title+subtitle and a source image — we tag the active strategy
 * with a stable ID so future cover experiments are attributable.
 */
export const COVER_STRATEGY_IDS = [
  "pain_point_contrast_v1",
  "family_forwarding_v1",
  "authority_callout_v1",
  "ink_painting_classic_v1",
  "default_v1"
] as const;
export type CoverStrategyId = (typeof COVER_STRATEGY_IDS)[number];

export const DEFAULT_COVER_STRATEGY_ID: CoverStrategyId = "default_v1";

/**
 * BGM preset IDs — the bgm.ts module currently generates procedural
 * BGM with mood parameters. These are stable IDs for the moods we
 * can attribute outcomes to.
 */
export const BGM_PRESET_IDS = [
  "warm_daily",
  "calm_meditation",
  "gentle_ink_painting",
  "confident_explainer",
  "family_tender",
  "default"
] as const;
export type BgmPresetId = (typeof BGM_PRESET_IDS)[number];

export const DEFAULT_BGM_PRESET_ID: BgmPresetId = "default";

// ── Prompt version constants ───────────────────────────────

/**
 * Stable prompt-version IDs for each LLM-facing prompt in the pipeline.
 * Bump the version string when the prompt changes in a way that would
 * affect A/B attribution (e.g., new instructions, different examples).
 *
 * The `promptVersions` field on GenerationLineage records whichever of
 * these were active for a given run.
 */
export const PROMPT_VERSIONS = {
  "plan.system": "v1.0",
  "plan.user": "v1.0",
  "hook.generator": "v1.0",
  "voiceover.rewriter": "v1.0",
  "visual.director": "v1.0",
  "motion.brief": "v1.0",
  "narrative.continuity": "v1.0",
  "quality.gate": "v1.0",
  "cover.compose": "v1.0"
} as const;

export type PromptVersionKey = keyof typeof PROMPT_VERSIONS;

// ── Validators — used by the pipeline when recording lineage ──────

/**
 * Narrow an arbitrary string into a known content preset ID, falling
 * back to the default when unrecognized. Prevents typos from silently
 * getting written into plan.json lineage.
 */
export const normalizeContentPresetId = (id?: string): string => {
  if (id && CONTENT_PRESET_IDS.includes(id)) {
    return id;
  }
  return DEFAULT_ELDER_CONTENT_PRESET_ID;
};

export const normalizePresenterPresetId = (id?: string): PresenterPresetId => {
  if (id && PRESENTER_PRESET_IDS.includes(id as PresenterPresetId)) {
    return id as PresenterPresetId;
  }
  return DEFAULT_PRESENTER_PRESET_ID;
};

export const normalizeTopicTemplateId = (id?: string): TopicTemplateId | undefined => {
  if (id && TOPIC_TEMPLATE_IDS.includes(id as TopicTemplateId)) {
    return id as TopicTemplateId;
  }
  return undefined;
};

export const normalizeVoicePresetId = (id?: string): VoicePresetId => {
  if (id && VOICE_PRESET_IDS.includes(id as VoicePresetId)) {
    return id as VoicePresetId;
  }
  return DEFAULT_VOICE_PRESET_ID;
};

export const normalizeVisualStyleId = (id?: string): VisualStyleId | undefined => {
  if (id && (VISUAL_STYLE_IDS as readonly string[]).includes(id)) {
    return id as VisualStyleId;
  }
  return undefined;
};
