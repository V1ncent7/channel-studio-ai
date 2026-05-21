/**
 * Presenter Voice Brief — builds an LLM-injectable narration style guide
 * from the selected presenter preset's scriptVoice definition.
 *
 * Injected into createVideoPlan() / iterative-plan-agent so every voiceover
 * line reads as if spoken by the chosen character, not a generic announcer.
 */

import {resolvePresenterPreset} from "./presenter-presets";

/**
 * Build a script-narration style clause for LLM prompt injection.
 * Returns an empty string for unknown presets (safe fallback).
 */
export const buildPresenterVoiceBrief = (presenterPresetId?: string): string => {
  if (!presenterPresetId) {
    return "";
  }

  const preset = resolvePresenterPreset(presenterPresetId);
  const v = preset.scriptVoice;

  return [
    `NARRATOR PERSONA (write ALL voiceover in this voice — this is non-negotiable):`,
    `Character: ${preset.label} (${v.label})`,
    `Who they are: ${v.personaBrief}`,
    `Opening style: ${v.openingStyle}`,
    `Closing style: ${v.closingStyle}`,
    `Signature phrases (pool of ${v.signaturePhrases.length} — pick 1-2 per script, rotate across videos): ${v.signaturePhrases.join(" / ")}`,
    `Phrases to avoid (break character): ${v.avoidPhrases.join(" / ")}`,
    ``,
    `VARIETY RULE:`,
    `- 这个角色有多种表达方式（行业内幕、女儿感受、数据事实、生活观察、直接提问）。每个视频选不同的主切入点。`,
    `- "我爸/我妈/我们家"是弹药库里的一种武器，不是唯一的武器。一个脚本里最多自然出现1-2次，不要把它当作每个场景的默认句式。`,
    `- The voiceover must sound like this specific character is speaking directly to the viewer, not like a text-to-speech announcement or a generic marketing script.`
  ].join("\n");
};
