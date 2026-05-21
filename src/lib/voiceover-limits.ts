/**
 * Single source of truth for voiceover character-length constraints.
 * Referenced by: system prompt, assessVideoPlan, enrichVoiceovers, iterative-plan-agent.
 */

export const VOICEOVER_LIMITS = {
  hook: {min: 30, target: 50, max: 60},
  core: {min: 60, target: 100, max: 130},
  cta: {min: 20, target: 40, max: 60}
} as const;

/** Threshold below which mandatory enrichment kicks in (any core scene). */
export const ENRICHMENT_TRIGGER_MIN = VOICEOVER_LIMITS.core.min;

export type SceneRole = "hook" | "core" | "cta";

export const getSceneRole = (
  sceneIndex: number,
  totalScenes: number
): SceneRole => {
  if (sceneIndex === 0) return "hook";
  if (sceneIndex === totalScenes - 1) return "cta";
  return "core";
};

export const getLimitsForRole = (role: SceneRole) => VOICEOVER_LIMITS[role];

/** Build the voiceover-length section for LLM prompts. */
export const buildVoiceoverLengthPrompt = (): string =>
  `- VOICEOVER LENGTH (CRITICAL — strictly enforce):
  * Hook scene (scene 1): ${VOICEOVER_LIMITS.hook.min}-${VOICEOVER_LIMITS.hook.max} characters total
  * Core content scenes (scenes 2-5): ${VOICEOVER_LIMITS.core.min}-${VOICEOVER_LIMITS.core.max} characters total (4-7 sentences each). This is NON-NEGOTIABLE — voiceovers under ${VOICEOVER_LIMITS.core.min} chars are rejected.
  * Closing/CTA scene (scene 6): ${VOICEOVER_LIMITS.cta.min}-${VOICEOVER_LIMITS.cta.max} characters total
  * A 12-16 second scene at 5.5 chars/sec REQUIRES 66-88+ chars. Short voiceovers create dead silence.`;
