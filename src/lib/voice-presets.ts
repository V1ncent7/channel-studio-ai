export type VoicePresetId =
  | "professional_female"
  | "steady_male"
  | "wise_elder"
  | "news_female"
  | "elderly_standard"
  | "elderly_hearing"
  | "elderly_meditation"
  | "elderly_female"
  | "ink_painting_narrator";

export type VoiceProfile = {
  id: VoicePresetId;
  label: string;
  voiceType: string;
  speedRatio: number;
  pitchRatio: number;
  volumeRatio: number;
  description: string;
  /** Inter-sentence pause in milliseconds for TTS post-processing (elderly presets) */
  pauseBetweenSentencesMs?: number;
  /** Target BGM volume in dB relative to narration (e.g. -18 means BGM at -18dBFS) */
  musicVolumeDb?: number;
};

export const VOICE_PRESETS: VoiceProfile[] = [
  {
    id: "professional_female",
    label: "知性女声",
    voiceType: "zh_female_zhixingnvsheng_mars_bigtts",
    speedRatio: 0.94,
    pitchRatio: 1.0,
    volumeRatio: 1.10,
    description: "更稳、更清楚，适合科普、服务说明和面向长辈的可信表达。"
  },
  {
    id: "steady_male",
    label: "解说小明",
    voiceType: "zh_male_jieshuoxiaoming_moon_bigtts",
    speedRatio: 0.94,
    pitchRatio: 0.98,
    volumeRatio: 1.10,
    description: "讲解感更强，适合传统文化、知识讲解和信息型短视频。"
  },
  {
    id: "wise_elder",
    label: "渊博小叔",
    voiceType: "zh_male_yuanboxiaoshu_moon_bigtts",
    speedRatio: 0.92,
    pitchRatio: 0.96,
    volumeRatio: 1.08,
    description: "更有长者陪伴感，适合家庭、健康、生活提醒类内容。"
  },
  {
    id: "news_female",
    label: "贴心女声",
    voiceType: "zh_female_tiexinnvsheng_mars_bigtts",
    speedRatio: 0.94,
    pitchRatio: 1.0,
    volumeRatio: 1.08,
    description: "吐字清楚、亲和度更高，适合正式但不冰冷的播报型内容。"
  },
  // ── Elderly-optimised tiers (from ElderlyAudioPreset research) ─────────────
  // Pitch conversion: pitchRatio = 2^(semitones/12)
  // Volume conversion (amplitude ratio): +3dB = 10^(3/20) ≈ 1.41, -3dB ≈ 0.71
  {
    id: "elderly_standard",
    label: "银龄标准语速",
    voiceType: "zh_male_yuanboxiaoshu_moon_bigtts",
    speedRatio: 0.80,   // 0.80× — 20% slower than normal, comfortable for most elderly viewers
    pitchRatio: 0.891,  // -2 semitones — warmer, less fatiguing to process
    volumeRatio: 1.10,
    description: "专为中老年观众优化：语速放慢20%，音调柔和，适合科普、健康和日常教学内容。",
    pauseBetweenSentencesMs: 1500,
    musicVolumeDb: -18
  },
  {
    id: "elderly_hearing",
    label: "听力友好语速",
    voiceType: "zh_male_yuanboxiaoshu_moon_bigtts",
    speedRatio: 0.70,   // 0.70× — 30% slower, optimised for mild hearing loss
    pitchRatio: 0.841,  // -3 semitones — more distinct consonant separation
    volumeRatio: 1.41,  // +3dB — compensates for mild hearing impairment
    description: "适合听力有所下降的长辈：语速更慢、音量更大，背景音乐明显降低，每句间有充分停顿。",
    pauseBetweenSentencesMs: 2000,
    musicVolumeDb: -24
  },
  {
    id: "elderly_meditation",
    label: "冥想舒缓语速",
    voiceType: "zh_male_yuanboxiaoshu_moon_bigtts",
    speedRatio: 0.65,   // 0.65× — ultra-slow, immersive pacing for relaxation content
    pitchRatio: 0.794,  // -4 semitones — very warm and soothing
    volumeRatio: 0.71,  // -3dB — slightly softer narration to match calm BGM
    description: "专为冥想、放松和心理健康内容设计：极缓语速、低沉柔和，背景音乐占主导，句间停顿充裕。",
    pauseBetweenSentencesMs: 3000,
    musicVolumeDb: -12
  },
  {
    id: "elderly_female",
    label: "温柔奶奶音",
    voiceType: "zh_female_linjianvsheng_moon_bigtts",
    speedRatio: 0.82,   // 0.82× — slightly slower for clarity
    pitchRatio: 0.944,  // -1 semitone — warmer but not overly deep
    volumeRatio: 1.10,
    description: "亲切温柔的女声，语速适中、音调自然，适合家庭陪伴、生活提醒和健康关怀类内容。",
    pauseBetweenSentencesMs: 1500,
    musicVolumeDb: -18
  },
  // ── Ink Painting style narrator ──────────────────────────────────────
  {
    id: "ink_painting_narrator",
    label: "古韵说书人",
    voiceType: "ICL_zh_male_ruyacaijun_tob",  // 入雅才俊 — refined classical male voice for ink painting style narration
    speedRatio: 0.78,   // Slower, more deliberate — like a scholar reciting at a tea table
    pitchRatio: 0.944,  // -1 semitone — slightly warmer, already naturally deep voice
    volumeRatio: 1.05,
    description: "专为水墨国画风格设计：醇厚低沉如古人讲道，语速沉稳有长者智慧感，适合传统养生、古人智慧和中医文化内容。",
    pauseBetweenSentencesMs: 1800,
    musicVolumeDb: -15
  }
];

export const DEFAULT_VOICE_PRESET_ID: VoicePresetId = "professional_female";

export const resolveVoiceProfile = (presetId?: string): VoiceProfile => {
  const fromPreset = VOICE_PRESETS.find((preset) => preset.id === presetId);
  if (fromPreset) {
    return fromPreset;
  }

  const fromEnv = VOICE_PRESETS.find((preset) => preset.voiceType === process.env.VOLC_TTS_VOICE_TYPE);
  if (fromEnv) {
    return fromEnv;
  }

  return VOICE_PRESETS.find((preset) => preset.id === DEFAULT_VOICE_PRESET_ID) ?? VOICE_PRESETS[0];
};

// ── Scene padding configuration ────────────────────────────

export type ScenePaddingConfig = {
  /** Buffer in seconds after audio ends (replaces hardcoded 1.2s) */
  audioTailBufferSec: number;
  /** Buffer in seconds after last subtitle (replaces hardcoded 1.0s) */
  subtitleTailBufferSec: number;
  /** Maximum pace-based padding in seconds (caps unbounded formula) */
  maxPacePaddingSec: number;
};

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

/**
 * Derives scene padding configuration from a voice profile.
 *
 * Elderly presets with longer `pauseBetweenSentencesMs` get proportionally
 * more breathing room. Standard presets (no pause setting) use minimal
 * padding to avoid dead air.
 */
export const deriveScenePaddingConfig = (profile?: VoiceProfile): ScenePaddingConfig => {
  const pauseMs = profile?.pauseBetweenSentencesMs;

  if (pauseMs === undefined || pauseMs <= 0) {
    return {audioTailBufferSec: 0.2, subtitleTailBufferSec: 0.15, maxPacePaddingSec: 0.2};
  }

  const audioTailBufferSec = clamp(pauseMs / 4000, 0.2, 0.6);
  const subtitleTailBufferSec = Number((audioTailBufferSec * 0.75).toFixed(2));

  return {audioTailBufferSec, subtitleTailBufferSec, maxPacePaddingSec: 0.2};
};
