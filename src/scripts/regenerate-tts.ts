/**
 * Regenerate TTS audio for an existing plan using the default voice preset.
 * Reuses all other assets (images, etc).
 *
 * Usage: npx tsx src/scripts/regenerate-tts.ts --plan out/portrait-plan-with-assets.json
 */
import "../lib/env";
import {readFileSync, writeFileSync} from "fs";
import path from "path";
import {getArgValue} from "../lib/args";
import {synthesizeSpeechWithFallback} from "../lib/tts-engine";
import {resolveVoiceProfile} from "../lib/voice-presets";
import {humanizeVoiceoverText} from "../lib/tts-humanizer";
import {getMediaDurationInSeconds} from "../lib/media";
import type {VideoPlan} from "../types";

const args = process.argv.slice(2);
const planPath = getArgValue(args, "--plan") ?? "out/portrait-plan-with-assets.json";

const plan: VideoPlan = JSON.parse(readFileSync(path.resolve(planPath), "utf8"));
const voiceProfile = resolveVoiceProfile(); // default voice — same as realistic

console.log(`Regenerating TTS for ${plan.scenes.length} scenes using voice: ${voiceProfile.label}`);

for (let i = 0; i < plan.scenes.length; i++) {
  const scene = plan.scenes[i];
  const audioPath = path.resolve("public", scene.audioSrc!);
  const text = humanizeVoiceoverText(scene.voiceover, {seed: scene.id.length + scene.id.charCodeAt(0)});

  console.log(`Scene ${i + 1}: "${text.slice(0, 30)}..." → ${audioPath}`);

  const result = await synthesizeSpeechWithFallback(text, {voiceProfile});
  writeFileSync(audioPath, result.audioBuffer);

  const duration = await getMediaDurationInSeconds(audioPath);
  scene.actualAudioDurationInSeconds = Math.max(result.durationInSeconds, duration);
  scene.subtitleSegments = result.subtitleSegments;

  // Tighten duration to audio + 0.5s
  scene.durationInSeconds = Number((scene.actualAudioDurationInSeconds + 0.5).toFixed(2));
  console.log(`  → ${duration.toFixed(1)}s audio, ${scene.durationInSeconds}s scene`);
}

writeFileSync(path.resolve(planPath), JSON.stringify(plan, null, 2));
console.log(`\nDone. Updated plan saved to ${planPath}`);
