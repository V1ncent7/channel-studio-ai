/**
 * Edge TTS engine — free Microsoft Edge TTS with word-level timestamps.
 *
 * Adopted from MoneyPrinterTurbo's voice.py edge TTS integration.
 * Uses the edge-tts Python CLI under the hood, providing:
 * - Free, high-quality Chinese voices
 * - Word boundary events for precise subtitle synchronization
 * - No API key required
 *
 * This gives us a zero-cost TTS fallback with better subtitle sync
 * than engines that don't provide word-level timing.
 */

import {spawnSync} from "node:child_process";
import {existsSync, readFileSync, unlinkSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import type {TimedSubtitleSegment} from "../types";
import type {TraceWriter} from "./trace";
import type {VoiceProfile} from "./voice-presets";
import {resolveVoiceProfile} from "./voice-presets";
import {getMediaDurationInSeconds} from "./media";

// ── Edge TTS voice mapping ──────────────────────────────────

/** Map our voice preset IDs to Edge TTS voice names */
const EDGE_VOICE_MAP: Record<string, string> = {
  professional_female: "zh-CN-XiaoxiaoNeural",
  steady_male: "zh-CN-YunxiNeural",
  wise_elder: "zh-CN-YunjianNeural",
  news_female: "zh-CN-XiaoyiNeural",
  // Ink painting style narrator — deep scholarly male voice
  ink_painting_narrator: "zh-CN-YunjianNeural",
  // Elderly-optimised presets use the deepest/warmest Edge voice
  elderly_standard: "zh-CN-YunjianNeural",
  elderly_hearing: "zh-CN-YunjianNeural",
  elderly_meditation: "zh-CN-YunjianNeural",
};

const DEFAULT_EDGE_VOICE = "zh-CN-XiaoxiaoNeural";

const resolveEdgeVoice = (voiceProfile?: VoiceProfile): string => {
  if (!voiceProfile) return DEFAULT_EDGE_VOICE;
  return EDGE_VOICE_MAP[voiceProfile.id] ?? DEFAULT_EDGE_VOICE;
};

// ── Edge TTS configuration ──────────────────────────────────

export const isEdgeTtsAvailable = (): boolean => {
  // Check if edge-tts Python package is installed
  const check = spawnSync("edge-tts", ["--version"], {
    encoding: "utf8",
    stdio: "pipe",
    timeout: 5000,
  });
  return check.status === 0;
};

// ── Subtitle WebVTT parser ──────────────────────────────────

/**
 * Parse edge-tts WebVTT subtitle output into TimedSubtitleSegment[].
 * Edge-tts outputs word-level boundaries in WebVTT format.
 */
const parseEdgeVttToSegments = (vttContent: string): TimedSubtitleSegment[] => {
  const segments: TimedSubtitleSegment[] = [];
  const cuePattern = /(\d{2}):(\d{2}):(\d{2})\.(\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})\.(\d{3})\s*\n(.+)/g;

  let match: RegExpExecArray | null;
  while ((match = cuePattern.exec(vttContent)) !== null) {
    const startMs =
      Number(match[1]) * 3600000 +
      Number(match[2]) * 60000 +
      Number(match[3]) * 1000 +
      Number(match[4]);
    const endMs =
      Number(match[5]) * 3600000 +
      Number(match[6]) * 60000 +
      Number(match[7]) * 1000 +
      Number(match[8]);
    const text = match[9].trim();

    if (text) {
      segments.push({text, startMs, endMs});
    }
  }

  return segments;
};

/**
 * Merge word-level segments into sentence-level segments.
 * Groups consecutive words, splitting at punctuation boundaries.
 * Avoids splitting common phrases mid-word by allowing small overflow
 * when the next segment is short (1-2 chars that likely complete a phrase).
 */
const mergeIntoSentenceSegments = (
  wordSegments: TimedSubtitleSegment[]
): TimedSubtitleSegment[] => {
  if (wordSegments.length === 0) return [];

  const sentenceBreak = /[。！？!?；;，,、\n]/;
  const SOFT_LIMIT = 12; // prefer to break here
  const HARD_LIMIT = 16; // never exceed this
  const sentences: TimedSubtitleSegment[] = [];
  let currentText = "";
  let currentStart = wordSegments[0].startMs;

  for (let i = 0; i < wordSegments.length; i++) {
    const seg = wordSegments[i];
    currentText += seg.text;

    const isLast = i === wordSegments.length - 1;
    const hasPunctuation = sentenceBreak.test(seg.text.slice(-1));
    const nextSegLen = !isLast ? wordSegments[i + 1].text.length : 0;

    // Break at punctuation always; at soft limit only if next word
    // won't complete a short phrase (>2 chars); at hard limit always.
    const atSoftLimit = currentText.length >= SOFT_LIMIT && nextSegLen > 2;
    const atHardLimit = currentText.length >= HARD_LIMIT;
    const shouldBreak = isLast || hasPunctuation || atSoftLimit || atHardLimit;

    if (shouldBreak && currentText.trim()) {
      sentences.push({
        text: currentText.trim(),
        startMs: currentStart,
        endMs: seg.endMs,
      });
      currentText = "";
      if (!isLast) {
        currentStart = wordSegments[i + 1].startMs;
      }
    }
  }

  return sentences;
};

// ── Main synthesize function ────────────────────────────────

export type EdgeTtsResult = {
  audioBuffer: Buffer;
  durationInSeconds: number;
  subtitleSegments: TimedSubtitleSegment[];
};

export const synthesizeWithEdgeTts = async (
  text: string,
  options: {
    voiceProfile?: VoiceProfile;
    trace?: TraceWriter;
  } = {}
): Promise<EdgeTtsResult> => {
  const profile = options.voiceProfile ?? resolveVoiceProfile();
  const voice = resolveEdgeVoice(profile);

  // Speed mapping: our speedRatio 0.85 → edge-tts rate "-15%"
  const ratePercent = Math.round((profile.speedRatio - 1) * 100);
  const rateStr = ratePercent >= 0 ? `+${ratePercent}%` : `${ratePercent}%`;

  // Pitch mapping: pitchRatio → semitones → Hz offset (edge-tts uses Hz strings like "-5Hz")
  // Formula: semitones = 12 * log2(pitchRatio), then hz = round(semitones * 2.5)
  const semitones = 12 * Math.log2(profile.pitchRatio);
  const hzOffset = Math.round(semitones * 2.5);
  const pitchStr = hzOffset >= 0 ? `+${hzOffset}Hz` : `${hzOffset}Hz`;

  // Volume mapping: volumeRatio → percentage offset (edge-tts uses strings like "+20%")
  const volumePercent = Math.round((profile.volumeRatio - 1) * 100);
  const volumeStr = volumePercent >= 0 ? `+${volumePercent}%` : `${volumePercent}%`;

  const tmpBase = path.join(tmpdir(), `edge-tts-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const audioPath = `${tmpBase}.mp3`;
  const vttPath = `${tmpBase}.vtt`;

  await options.trace?.log("tts.edge.request", "Submitting Edge TTS request.", {
    engine: "edge-tts",
    voice,
    rate: rateStr,
    pitch: pitchStr,
    volume: volumeStr,
    textLength: text.length,
  });

  try {
    // Use --flag=value syntax for rate/pitch/volume to avoid argparse
    // treating negative values (e.g. "-10%") as flags.
    const args = [
      "--voice", voice,
      `--rate=${rateStr}`,
      `--pitch=${pitchStr}`,
      `--volume=${volumeStr}`,
      "--text", text,
      "--write-media", audioPath,
      "--write-subtitles", vttPath,
    ];

    const result = spawnSync("edge-tts", args, {
      encoding: "utf8",
      stdio: "pipe",
      timeout: 60_000,
    });

    if (result.status !== 0) {
      throw new Error(`edge-tts failed: ${result.stderr || result.stdout}`);
    }

    if (!existsSync(audioPath)) {
      throw new Error("edge-tts did not produce audio output.");
    }

    const audioBuffer = readFileSync(audioPath);
    const durationInSeconds = getMediaDurationInSeconds(audioPath);

    // Parse word-level subtitles from VTT
    let subtitleSegments: TimedSubtitleSegment[] = [];
    if (existsSync(vttPath)) {
      const vttContent = readFileSync(vttPath, "utf8");
      const wordSegments = parseEdgeVttToSegments(vttContent);
      subtitleSegments = mergeIntoSentenceSegments(wordSegments);
    }

    await options.trace?.log("tts.edge.response", "Edge TTS completed.", {
      engine: "edge-tts",
      durationInSeconds,
      subtitleSegments: subtitleSegments.length,
      audioSize: audioBuffer.length,
    });

    return {audioBuffer, durationInSeconds, subtitleSegments};
  } finally {
    // Cleanup temp files
    try { if (existsSync(audioPath)) unlinkSync(audioPath); } catch { /* ignore */ }
    try { if (existsSync(vttPath)) unlinkSync(vttPath); } catch { /* ignore */ }
  }
};
