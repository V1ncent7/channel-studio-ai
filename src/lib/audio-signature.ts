/**
 * Audio Signature — generates a recognizable brand chime.
 *
 * A 1.5-second ascending pentatonic arpeggio (C5-E5-G5) with reverb,
 * designed to be distinctive yet unobtrusive. Generated once via FFmpeg
 * and cached forever in public/brand/.
 */

import {existsSync} from "node:fs";
import {mkdir} from "node:fs/promises";
import {spawnSync} from "node:child_process";
import path from "node:path";

export type AudioSignature = {
  introChimePath: string;
  durationInSeconds: number;
};

const BRAND_DIR = path.resolve("public", "brand");
const CHIME_FILENAME = "audio-signature-intro.mp3";
const CHIME_DURATION = 1.5;

/**
 * Generate a pentatonic chime using FFmpeg sine wave synthesis.
 * Three ascending notes (C5=523Hz, E5=659Hz, G5=784Hz) mixed with
 * staggered timing and a soft reverb tail.
 */
const generateChime = (outputPath: string): void => {
  const result = spawnSync("ffmpeg", [
    "-y",
    "-f", "lavfi", "-i", `sine=frequency=523:duration=${CHIME_DURATION}:sample_rate=44100`,
    "-f", "lavfi", "-i", `sine=frequency=659:duration=${CHIME_DURATION}:sample_rate=44100`,
    "-f", "lavfi", "-i", `sine=frequency=784:duration=${CHIME_DURATION}:sample_rate=44100`,
    "-filter_complex",
    [
      // Apply decay envelopes and stagger timing
      "[0:a]volume='exp(-3*t)':eval=frame[c]",
      "[1:a]adelay=150|150,volume='exp(-3.5*t)':eval=frame[e]",
      "[2:a]adelay=300|300,volume='exp(-4*t)':eval=frame[g]",
      // Mix and add reverb
      "[c][e][g]amix=inputs=3:duration=longest:weights=1 0.85 0.7",
      "aecho=0.6:0.3:40:0.35",
      "volume=0.6"
    ].join(","),
    "-t", String(CHIME_DURATION),
    "-codec:a", "libmp3lame",
    "-b:a", "192k",
    outputPath
  ], {stdio: "pipe", timeout: 15_000});

  if (result.status !== 0) {
    throw new Error(`FFmpeg chime generation failed: ${result.stderr?.toString()}`);
  }
};

/**
 * Returns the path to the brand audio chime, generating it if it doesn't exist.
 * The chime is a tier-1 brand asset — cached forever in public/brand/.
 */
export const getOrGenerateAudioSignature = async (): Promise<AudioSignature> => {
  const chimePath = path.join(BRAND_DIR, CHIME_FILENAME);

  if (existsSync(chimePath)) {
    return {introChimePath: chimePath, durationInSeconds: CHIME_DURATION};
  }

  await mkdir(BRAND_DIR, {recursive: true});
  generateChime(chimePath);

  return {introChimePath: chimePath, durationInSeconds: CHIME_DURATION};
};

/** Relative path from public/ for use with Remotion's staticFile() */
export const getChimePublicPath = (): string => `brand/${CHIME_FILENAME}`;
