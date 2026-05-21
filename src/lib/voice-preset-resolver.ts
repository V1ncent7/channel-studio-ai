/**
 * Resolves the effective voice preset ID from an explicit value,
 * topic template recommendation, or presenter preset recommendation.
 *
 * Shared between producer.ts and agent-framework/context.ts.
 */

import {DEFAULT_VOICE_PRESET_ID} from "./voice-presets";

export const resolveVoicePresetId = ({
  providedVoicePresetId
}: {
  providedVoicePresetId?: string;
  topicTemplateId: string;
  presenterPresetId: string;
}): string => {
  if (providedVoicePresetId?.trim()) {
    return providedVoicePresetId;
  }

  // Use a single consistent voice (professional_female / 知性女声) for all videos.
  // Topic template and presenter recommendations are ignored — one tuned voice
  // provides better brand consistency than switching per-topic.
  return DEFAULT_VOICE_PRESET_ID;
};
