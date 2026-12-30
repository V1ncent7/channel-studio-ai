import {writeFile} from "node:fs/promises";
import type {AssetGenerationOptions, SceneAsset} from "../types";
import {getMediaDurationInSeconds} from "./media";
import {getCachedTts, setCachedTts} from "./tts-cache";
import {getPreferredTtsEngine, synthesizeSpeechWithFallback} from "./tts-engine";
import {resolveVoiceProfile} from "./voice-presets";

export const generateAudioAsset = async ({
  text,
  audioPath,
  voicePresetId,
  trace
}: {
  text: string;
  audioPath: string;
  voicePresetId?: string;
  trace?: AssetGenerationOptions["trace"];
}): Promise<{durationInSeconds: number; subtitleSegments: SceneAsset["subtitleSegments"]}> => {
  const voiceProfile = resolveVoiceProfile(voicePresetId);
  const engine = getPreferredTtsEngine();
  const cached = getCachedTts({engine, voiceProfile, text}, audioPath);
  if (cached) {
    await trace?.log("tts.cache-hit", "Reusing cached audio and subtitles.", {engine, voice: voiceProfile.id});
    return cached;
  }

  const speech = await synthesizeSpeechWithFallback(text, {engine, voiceProfile, trace});
  await writeFile(audioPath, speech.audioBuffer);
  const probedDuration = getMediaDurationInSeconds(audioPath);
  const result = {
    durationInSeconds: Math.max(speech.durationInSeconds, probedDuration),
    subtitleSegments: speech.subtitleSegments
  };
  // The backup voice must never shadow the preferred voice after recovery.
  setCachedTts({engine: speech.engine, voiceProfile, text}, audioPath,
    result.durationInSeconds, result.subtitleSegments);
  return result;
};
