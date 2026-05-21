import {existsSync} from "node:fs";
import {copyFile, mkdir, readdir} from "node:fs/promises";
import path from "node:path";
import {spawnSync} from "node:child_process";

// ── BGM Track Library ───────────────────────────────────────

/** Directory for curated BGM tracks (MP3 files placed by user or Pixabay API) */
const CURATED_BGM_DIR = path.resolve("public", "bgm");

/**
 * Pick a random curated BGM file from public/bgm/ if any exist.
 * Returns the file path or null if no curated tracks are available.
 */
const pickCuratedBgm = async (): Promise<string | null> => {
  if (!existsSync(CURATED_BGM_DIR)) return null;

  try {
    const files = await readdir(CURATED_BGM_DIR);
    const mp3Files = files.filter((f) => f.endsWith(".mp3") || f.endsWith(".wav"));
    if (mp3Files.length === 0) return null;

    const picked = mp3Files[Math.floor(Math.random() * mp3Files.length)];
    return path.join(CURATED_BGM_DIR, picked);
  } catch {
    return null;
  }
};

/**
 * Trim/loop a curated BGM track to match the target duration.
 * Applies fade in/out and volume normalization.
 */
const prepareCuratedBgm = async (
  sourcePath: string,
  durationInSeconds: number,
  outputPath: string
): Promise<string> => {
  await mkdir(path.dirname(outputPath), {recursive: true});

  const fadeOutStart = Math.max(0.2, durationInSeconds - 2.0);

  // Loop the source if shorter than needed, trim if longer, add fades
  const result = spawnSync("ffmpeg", [
    "-y",
    "-stream_loop", "-1",        // loop source indefinitely
    "-i", sourcePath,
    "-t", String(durationInSeconds),
    "-af", [
      `afade=t=in:st=0:d=1.5`,
      `afade=t=out:st=${fadeOutStart}:d=2.0`,
      `volume=0.42`,             // BGM level relative to narration (user-tuned)
      `alimiter=limit=0.8`,
    ].join(","),
    "-ar", "48000",
    "-ac", "2",
    "-b:a", "192k",
    outputPath
  ], {
    stdio: "pipe",
    encoding: "utf8"
  });

  if (result.status !== 0) {
    throw new Error(`Failed to prepare curated BGM: ${result.stderr?.slice(0, 300)}`);
  }

  return outputPath;
};

// ── Procedural BGM Generator (enhanced) ──────────────────────

/**
 * Chinese pentatonic scale frequencies (C-D-E-G-A across multiple octaves).
 *
 * Instead of static drone tones, we build a gentle arpeggio pattern
 * that cycles through the pentatonic scale with plucked-string texture,
 * warm pad drones, and subtle rhythmic pulse.
 */

/** Note frequencies for Chinese pentatonic scale */
const PENTATONIC = {
  C3: 130.81, D3: 146.83, E3: 164.81, G3: 196.00, A3: 220.00,
  C4: 261.63, D4: 293.66, E4: 329.63, G4: 392.00, A4: 440.00,
  C5: 523.25, E5: 659.25
};

/**
 * Generate a rich, warm procedural BGM track using Chinese pentatonic harmonies.
 *
 * Architecture:
 * 1. Warm pad layer — slow-evolving sine+triangle tones for harmonic foundation
 * 2. Plucked arpeggio layer — guzheng-like plucked notes via filtered impulses
 * 3. Ambient texture — filtered brown noise for depth
 * 4. Gentle pulse — subtle rhythmic breathing at ~72 BPM
 */
export const generateBackgroundMusic = async (
  durationInSeconds: number,
  outputPath: string
): Promise<string> => {
  await mkdir(path.dirname(outputPath), {recursive: true});

  const fadeOutStart = Math.max(0.2, durationInSeconds - 2.0);

  // ── Layer 1: Warm harmonic pad ──
  // Two-note drone on C3+G3 with slow tremolo — creates stable harmonic bed
  const padTones = [
    {freq: PENTATONIC.C3, vol: 0.06, trem: 0.12},
    {freq: PENTATONIC.G3, vol: 0.04, trem: 0.18},
    {freq: PENTATONIC.E3, vol: 0.03, trem: 0.15},
    {freq: PENTATONIC.C4, vol: 0.02, trem: 0.22},
  ];

  const inputs: string[] = [];
  const filterParts: string[] = [];
  let idx = 0;

  for (const tone of padTones) {
    inputs.push("-f", "lavfi", "-i",
      `sine=frequency=${tone.freq}:sample_rate=48000:duration=${durationInSeconds}`);
    filterParts.push(
      `[${idx}:a]volume=${tone.vol},` +
      `tremolo=f=${tone.trem}:d=0.4,` +
      `aecho=0.8:0.5:80|160|240:0.15|0.08|0.04[pad${idx}]`
    );
    idx++;
  }

  // ── Layer 2: Guzheng-like plucked arpeggios ──
  // Use sine bursts with fast decay to simulate plucked strings
  // Arpeggio pattern cycles through: C4 → E4 → G4 → A4 → G4 → E4
  const arpeggioNotes = [
    PENTATONIC.C4, PENTATONIC.E4, PENTATONIC.G4, PENTATONIC.A4,
    PENTATONIC.G4, PENTATONIC.E4, PENTATONIC.D4, PENTATONIC.C4,
  ];
  const noteDuration = 0.8;  // each note ~0.8 seconds
  const patternDuration = arpeggioNotes.length * noteDuration;
  const repetitions = Math.ceil(durationInSeconds / patternDuration);

  // Build one arpeggio pattern as a series of short sine bursts
  const arpeggioFilter: string[] = [];
  for (let n = 0; n < arpeggioNotes.length; n++) {
    const freq = arpeggioNotes[n];
    inputs.push("-f", "lavfi", "-i",
      `sine=frequency=${freq}:sample_rate=48000:duration=${noteDuration}`);
    // Fast attack, gradual decay — simulates string pluck
    arpeggioFilter.push(
      `[${idx}:a]volume=0.035,` +
      `afade=t=in:st=0:d=0.01,` +            // sharp attack
      `afade=t=out:st=0.1:d=${noteDuration - 0.1},` +  // gentle decay
      `aecho=0.6:0.4:60|120:0.12|0.06,` +    // subtle reverb
      `adelay=${Math.round(n * noteDuration * 1000)}[note${n}]`
    );
    idx++;
  }

  // Concatenate notes into one pattern, then loop it
  const noteLabels = arpeggioNotes.map((_, n) => `[note${n}]`).join("");
  filterParts.push(...arpeggioFilter);
  filterParts.push(
    `${noteLabels}amix=inputs=${arpeggioNotes.length}:normalize=0,` +
    `aloop=loop=${repetitions}:size=${Math.round(patternDuration * 48000)},` +
    `atrim=duration=${durationInSeconds},` +
    `highpass=f=200,lowpass=f=6000[arpeggio]`
  );

  // ── Layer 3: Ambient texture ──
  const ambientIdx = idx;
  inputs.push("-f", "lavfi", "-i",
    `anoisesrc=color=brown:sample_rate=48000:duration=${durationInSeconds}`);
  filterParts.push(
    `[${ambientIdx}:a]lowpass=f=500,highpass=f=60,volume=0.004,` +
    `tremolo=f=0.1:d=0.5,` +
    `aecho=0.7:0.5:300|600:0.08|0.04[ambient]`
  );
  idx++;

  // ── Layer 4: Gentle rhythmic pulse at ~72 BPM ──
  const pulseIdx = idx;
  const bpm = 72;
  const beatHz = bpm / 60;
  inputs.push("-f", "lavfi", "-i",
    `sine=frequency=55:sample_rate=48000:duration=${durationInSeconds}`);
  filterParts.push(
    `[${pulseIdx}:a]tremolo=f=${beatHz}:d=0.9,lowpass=f=100,volume=0.008,` +
    `aecho=0.5:0.3:120:0.05[pulse]`
  );
  idx++;

  // ── Layer 5: High shimmer — octave harmonics for sparkle ──
  const shimmerIdx = idx;
  inputs.push("-f", "lavfi", "-i",
    `sine=frequency=${PENTATONIC.C5}:sample_rate=48000:duration=${durationInSeconds}`);
  filterParts.push(
    `[${shimmerIdx}:a]volume=0.008,tremolo=f=0.25:d=0.6,` +
    `aecho=0.8:0.6:200|400:0.1|0.05[shimmer]`
  );
  idx++;

  // ── Mix all layers ──
  const padLabels = padTones.map((_, i) => `[pad${i}]`).join("");
  const totalMixInputs = padTones.length + 4; // pads + arpeggio + ambient + pulse + shimmer

  filterParts.push(
    `${padLabels}[arpeggio][ambient][pulse][shimmer]` +
    `amix=inputs=${totalMixInputs}:normalize=0,` +
    // EQ: warm low-mid boost, gentle high rolloff
    `highpass=f=50,lowpass=f=6000,` +
    `equalizer=f=250:width_type=o:width=1.5:g=2,` +
    // Stereo widening
    `adelay=0|10,` +
    // Compression for consistent volume
    `acompressor=threshold=-22dB:ratio=3:attack=30:release=200,` +
    // Long reverb tail
    `aecho=0.6:0.3:200|400|800:0.06|0.03|0.015,` +
    // Fade in/out
    `afade=t=in:st=0:d=1.5,afade=t=out:st=${fadeOutStart}:d=2.0,` +
    // Final limiter
    `alimiter=limit=0.75`
  );

  const command = [
    "-y",
    ...inputs,
    "-filter_complex",
    filterParts.join(";"),
    "-ar", "48000",
    "-ac", "2",
    "-b:a", "192k",
    outputPath
  ];

  const result = spawnSync("ffmpeg", command, {
    stdio: "pipe",
    encoding: "utf8"
  });

  if (result.status !== 0) {
    throw new Error(`Failed to generate BGM: ${result.stderr}`);
  }

  return outputPath;
};

/**
 * Cached wrapper: rounds duration to the nearest 5-second bracket and caches
 * the result in public/brand/. Eliminates redundant FFmpeg generation for
 * videos of similar length.
 *
 * Prefers curated BGM tracks from public/bgm/ if any are available.
 */
export const getOrGenerateBackgroundMusic = async (
  durationInSeconds: number,
  outputPath: string
): Promise<string> => {
  // Prefer curated tracks over procedural generation
  const curatedPath = await pickCuratedBgm();
  if (curatedPath) {
    return prepareCuratedBgm(curatedPath, durationInSeconds, outputPath);
  }

  // Fall back to procedural generation with caching
  const bracket = Math.round(durationInSeconds / 5) * 5 || 5;
  const cacheDir = path.resolve("public", "brand");
  const cachedPath = path.join(cacheDir, `bgm-${bracket}s.mp3`);

  if (existsSync(cachedPath)) {
    await mkdir(path.dirname(outputPath), {recursive: true});
    await copyFile(cachedPath, outputPath);
    return outputPath;
  }

  await generateBackgroundMusic(durationInSeconds, outputPath);
  await mkdir(cacheDir, {recursive: true});
  await copyFile(outputPath, cachedPath);
  return outputPath;
};
