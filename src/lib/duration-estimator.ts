/**
 * Syllable-Based Duration Estimator — adopted from VideoLingo's estimate_duration.py.
 *
 * Estimates speech duration by counting syllables per language and applying
 * per-language speaking rates. Critical for:
 * 1. Ensuring subtitles display long enough for elderly viewers to read
 * 2. Estimating TTS output duration before synthesis (cost/time saving)
 * 3. Pacing control for comfortable reading speed
 * 4. Pre-validating voiceover length fits scene duration
 */

// ── Chinese syllable counting ───────────────────────────────

/**
 * Count syllables in Chinese text.
 * Each CJK character is approximately one syllable.
 * Numbers and English words get approximate syllable counts.
 */
const countChineseSyllables = (text: string): number => {
  let count = 0;

  // CJK Unified Ideographs: each char ≈ 1 syllable
  const cjkChars = text.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g);
  count += cjkChars?.length ?? 0;

  // Numbers: each digit ≈ 1 syllable in Chinese (e.g., "123" = "一二三" = 3 syllables)
  const digits = text.match(/\d/g);
  count += digits?.length ?? 0;

  // English words embedded in Chinese text
  const englishWords = text.match(/[a-zA-Z]+/g);
  if (englishWords) {
    for (const word of englishWords) {
      count += countEnglishSyllables(word);
    }
  }

  return Math.max(1, count);
};

/**
 * Count syllables in English text using a vowel-group heuristic.
 */
const countEnglishSyllables = (word: string): number => {
  const w = word.toLowerCase().trim();
  if (w.length <= 2) return 1;

  // Count vowel groups
  const vowelGroups = w.match(/[aeiouy]+/gi);
  let count = vowelGroups?.length ?? 1;

  // Subtract silent 'e' at end
  if (w.endsWith("e") && !w.endsWith("le")) {
    count = Math.max(1, count - 1);
  }

  // Common suffixes that add syllables
  if (/tion$|sion$/.test(w)) count = Math.max(1, count);
  if (/ed$/.test(w) && !/[td]ed$/.test(w)) count = Math.max(1, count - 1);

  return Math.max(1, count);
};

/**
 * Count syllables in a text string (auto-detects Chinese vs English).
 */
const countSyllables = (text: string): number => {
  const hasCjk = /[\u4e00-\u9fff]/.test(text);
  if (hasCjk) {
    return countChineseSyllables(text);
  }

  // English text
  const words = text.split(/\s+/).filter(Boolean);
  return words.reduce((sum, word) => sum + countEnglishSyllables(word), 0);
};

// ── Duration estimation ─────────────────────────────────────

/**
 * Speaking rates in seconds per syllable.
 * Tuned for natural, comfortable speech pace.
 */
const SPEAKING_RATES = {
  /** Standard Chinese speaking rate (tuned for speedRatio ~0.94) */
  chinese: 0.20,
  /** Standard English speaking rate */
  english: 0.19,
  /** Slower pace for elderly-friendly content (speedRatio ~0.80) */
  elderChinese: 0.28,
  /** Slower pace for elderly English content */
  elderEnglish: 0.27,
} as const;

/**
 * Scene-role pacing multipliers applied on top of the base elder rate.
 *
 * Rationale (validated against 2026-04 channel data):
 *   - Hook scenes with slower pacing hemorrhage viewers in the first 3s
 *     (skip rate >80% in our worst videos). Faster delivery = urgency.
 *   - Core scenes need the full elder pace to let subtitles breathe.
 *   - CTA benefits from slightly slower delivery — warmth > urgency.
 */
export const SCENE_ROLE_PACE_MULTIPLIER = {
  hook: 0.86,   // ~0.24 sec/syl — faster, urgent
  core: 1.00,   // ~0.28 sec/syl — normal elder pace
  cta:  1.14,   // ~0.32 sec/syl — slower, warmer
  fallback: 1.00
} as const;

export type SceneRole = keyof typeof SCENE_ROLE_PACE_MULTIPLIER;

type EstimateOptions = {
  /** Use elder-friendly (slower) pacing. Default: true */
  elderPace?: boolean;
  /** Additional padding in seconds. Default: 0.5 */
  paddingSeconds?: number;
  /** Minimum duration in seconds. Default: 1.5 */
  minDuration?: number;
  /**
   * Scene role — adjusts pacing: hook (faster), core (normal), cta (slower).
   * Defaults to "core" if omitted.
   */
  sceneRole?: SceneRole;
};

/**
 * Estimate speech duration for a text string.
 */
export const estimateSpeechDuration = (
  text: string,
  options: EstimateOptions = {}
): number => {
  const {
    elderPace = true,
    paddingSeconds = 0.5,
    minDuration = 1.5,
    sceneRole = "core"
  } = options;

  const syllables = countSyllables(text);
  const hasCjk = /[\u4e00-\u9fff]/.test(text);

  const baseRate = hasCjk
    ? (elderPace ? SPEAKING_RATES.elderChinese : SPEAKING_RATES.chinese)
    : (elderPace ? SPEAKING_RATES.elderEnglish : SPEAKING_RATES.english);

  const roleMultiplier = SCENE_ROLE_PACE_MULTIPLIER[sceneRole] ?? 1.0;
  const rate = baseRate * roleMultiplier;

  const rawDuration = syllables * rate + paddingSeconds;
  return Math.max(minDuration, Number(rawDuration.toFixed(2)));
};

/**
 * Estimate reading time (how long a viewer needs to read the text on screen).
 * Based on elderly reading speed of ~5.5 CJK characters/second.
 */
export const estimateReadingDuration = (
  text: string,
  options: {charsPerSecond?: number; minDuration?: number} = {}
): number => {
  const {charsPerSecond = 5.5, minDuration = 1.4} = options;

  // Weight different character types
  let weightedLength = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x4e00 && code <= 0x9fff) {
      weightedLength += 1.0; // CJK
    } else if (code >= 0xac00 && code <= 0xd7af) {
      weightedLength += 0.9; // Korean
    } else if (code >= 0xff01 && code <= 0xff5e) {
      weightedLength += 1.0; // Fullwidth
    } else if (/[a-zA-Z]/.test(char)) {
      weightedLength += 0.5; // Latin chars (roughly half a CJK char width)
    } else if (/\d/.test(char)) {
      weightedLength += 0.6; // Digits
    } else {
      weightedLength += 0.3; // Punctuation, spaces
    }
  }

  const duration = weightedLength / charsPerSecond;
  return Math.max(minDuration, Number(duration.toFixed(2)));
};

/**
 * Check if a voiceover text can fit within a given duration.
 * Returns a speed factor (1.0 = perfect fit, >1.0 = needs speedup, <1.0 = too slow).
 */
export const checkPacingFit = (
  text: string,
  availableDurationSeconds: number,
  options: EstimateOptions = {}
): {
  fits: boolean;
  speedFactor: number;
  estimatedDuration: number;
  recommendation: string;
} => {
  const estimated = estimateSpeechDuration(text, options);
  const speedFactor = estimated / Math.max(0.5, availableDurationSeconds);

  let recommendation: string;
  if (speedFactor <= 0.8) {
    recommendation = "语速偏慢，可以适当加快或增加内容";
  } else if (speedFactor <= 1.1) {
    recommendation = "节奏合适";
  } else if (speedFactor <= 1.3) {
    recommendation = "略快，建议精简文字或延长场景时长";
  } else {
    recommendation = "语速过快，需大幅精简文字或增加场景时长";
  }

  return {
    fits: speedFactor <= 1.2,
    speedFactor: Number(speedFactor.toFixed(2)),
    estimatedDuration: estimated,
    recommendation,
  };
};

/**
 * Estimate total video duration from a list of scene voiceover texts.
 */
export const estimateTotalDuration = (
  voiceovers: string[],
  options: EstimateOptions & {sceneTransitionSeconds?: number} = {}
): number => {
  const {sceneTransitionSeconds = 0.8, ...estimateOpts} = options;
  const sceneDurations = voiceovers.map((v) => estimateSpeechDuration(v, estimateOpts));
  const transitions = Math.max(0, voiceovers.length - 1) * sceneTransitionSeconds;
  return Number((sceneDurations.reduce((a, b) => a + b, 0) + transitions).toFixed(2));
};
