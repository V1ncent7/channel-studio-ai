/**
 * Multi-engine TTS abstraction layer.
 *
 * Supports Volcengine TTS (primary) and Qwen3-TTS / MiniMax TTS (fallback).
 * The engine selection is driven by environment variables so the pipeline
 * can be upgraded without touching caller code.
 */

import type {TimedSubtitleSegment} from "../types";
import type {TraceWriter} from "./trace";
import type {VoiceProfile} from "./voice-presets";
import {isEdgeTtsAvailable, synthesizeWithEdgeTts} from "./edge-tts";
import {isVolcTtsConfigured, synthesizeSpeechWithVolcTts} from "./volcengine";
import {resolveVoiceProfile} from "./voice-presets";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type TtsEngine = "volcengine" | "qwen3" | "minimax" | "edge-tts";

export type TtsResult = {
  audioBuffer: Buffer;
  durationInSeconds: number;
  subtitleSegments: TimedSubtitleSegment[];
  engine: TtsEngine;
};

type TtsSynthesizeOptions = {
  voiceProfile?: VoiceProfile;
  trace?: TraceWriter;
  /** Override auto-detection and force a specific engine. */
  engine?: TtsEngine;
};

// ---------------------------------------------------------------------------
// Engine detection
// ---------------------------------------------------------------------------

const isQwen3Configured = (): boolean => {
  return Boolean(process.env.QWEN3_TTS_API_KEY);
};

const isMiniMaxTtsConfigured = (): boolean => {
  return Boolean(process.env.MINIMAX_API_KEY && process.env.MINIMAX_GROUP_ID);
};

export const getAvailableTtsEngines = (): TtsEngine[] => {
  const engines: TtsEngine[] = [];
  if (isVolcTtsConfigured()) engines.push("volcengine");
  if (isQwen3Configured()) engines.push("qwen3");
  if (isMiniMaxTtsConfigured()) engines.push("minimax");
  if (isEdgeTtsAvailable()) engines.push("edge-tts");
  return engines;
};

const getPreferredTtsEngine = (): TtsEngine => {
  const explicit = process.env.TTS_ENGINE as TtsEngine | undefined;
  if (explicit && getAvailableTtsEngines().includes(explicit)) {
    return explicit;
  }

  // Default priority: volcengine > qwen3 > minimax
  if (isVolcTtsConfigured()) return "volcengine";
  if (isQwen3Configured()) return "qwen3";
  if (isMiniMaxTtsConfigured()) return "minimax";
  throw new Error("未配置任何 TTS 引擎。请在 .env 中设置 Volcengine、Qwen3 或 MiniMax TTS 的密钥。");
};

// ---------------------------------------------------------------------------
// Qwen3-TTS implementation
// ---------------------------------------------------------------------------

const synthesizeWithQwen3 = async (
  text: string,
  options: TtsSynthesizeOptions = {}
): Promise<TtsResult> => {
  const apiKey = process.env.QWEN3_TTS_API_KEY!;
  const baseUrl = process.env.QWEN3_TTS_BASE_URL ?? "https://dashscope.aliyuncs.com/compatible-mode/v1";
  const model = process.env.QWEN3_TTS_MODEL ?? "qwen3-tts";
  const profile = options.voiceProfile ?? resolveVoiceProfile();

  await options.trace?.log("tts.request", "Submitting Qwen3-TTS request.", {
    engine: "qwen3",
    model,
    voiceProfile: profile.id,
    textLength: text.length
  });

  // Qwen3-TTS uses OpenAI-compatible API format via DashScope
  const response = await fetch(`${baseUrl}/audio/speech`, {
    method: "POST",
    signal: AbortSignal.timeout(60_000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      input: text,
      voice: process.env.QWEN3_TTS_VOICE ?? "zhimiao_emo",
      speed: profile.speedRatio,
      response_format: "mp3"
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Qwen3-TTS request failed (${response.status}): ${errorText}`);
  }

  const audioBuffer = Buffer.from(await response.arrayBuffer());
  // Estimate duration from audio size (MP3 ~16kB/s at 128kbps)
  const estimatedDuration = audioBuffer.length / 16_000;

  await options.trace?.log("tts.response", "Received Qwen3-TTS response.", {
    engine: "qwen3",
    audioSize: audioBuffer.length,
    estimatedDuration
  });

  return {
    audioBuffer,
    durationInSeconds: estimatedDuration,
    subtitleSegments: [], // Qwen3-TTS does not provide word-level timestamps yet
    engine: "qwen3"
  };
};

// ---------------------------------------------------------------------------
// MiniMax TTS implementation
// ---------------------------------------------------------------------------

const synthesizeWithMiniMax = async (
  text: string,
  options: TtsSynthesizeOptions = {}
): Promise<TtsResult> => {
  const apiKey = process.env.MINIMAX_API_KEY!;
  const groupId = process.env.MINIMAX_GROUP_ID!;
  const baseUrl = process.env.MINIMAX_TTS_BASE_URL ?? "https://api.minimax.chat/v1";
  const profile = options.voiceProfile ?? resolveVoiceProfile();

  await options.trace?.log("tts.request", "Submitting MiniMax TTS request.", {
    engine: "minimax",
    voiceProfile: profile.id,
    textLength: text.length
  });

  const response = await fetch(`${baseUrl}/t2a_v2?GroupId=${groupId}`, {
    method: "POST",
    signal: AbortSignal.timeout(60_000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: "speech-02-hd",
      text,
      voice_setting: {
        voice_id: process.env.MINIMAX_VOICE_ID ?? "Caring_Female",
        speed: profile.speedRatio,
        vol: profile.volumeRatio,
        pitch: Math.round(profile.pitchRatio * 100) - 100
      },
      audio_setting: {
        format: "mp3",
        sample_rate: 24000
      }
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`MiniMax TTS request failed (${response.status}): ${errorText}`);
  }

  const payload = (await response.json()) as {
    data?: {audio?: string};
    extra_info?: {audio_length?: number; word_timestamps?: Array<{word: string; start_ms: number; end_ms: number}>};
  };

  if (!payload.data?.audio) {
    throw new Error("MiniMax TTS did not return audio data.");
  }

  const audioBuffer = Buffer.from(payload.data.audio, "hex");
  const durationInSeconds = (payload.extra_info?.audio_length ?? 0) / 1000;

  const subtitleSegments: TimedSubtitleSegment[] = (payload.extra_info?.word_timestamps ?? [])
    .filter((w) => w.word.trim())
    .map((w) => ({text: w.word, startMs: w.start_ms, endMs: w.end_ms}));

  await options.trace?.log("tts.response", "Received MiniMax TTS response.", {
    engine: "minimax",
    durationInSeconds,
    subtitleSegments: subtitleSegments.length
  });

  return {
    audioBuffer,
    durationInSeconds,
    subtitleSegments,
    engine: "minimax"
  };
};

// ---------------------------------------------------------------------------
// Unified synthesize function
// ---------------------------------------------------------------------------

export const synthesizeSpeech = async (
  text: string,
  options: TtsSynthesizeOptions = {}
): Promise<TtsResult> => {
  const engine = options.engine ?? getPreferredTtsEngine();

  switch (engine) {
    case "volcengine": {
      const result = await synthesizeSpeechWithVolcTts(text, {
        voiceProfile: options.voiceProfile,
        trace: options.trace
      });
      return {...result, engine: "volcengine"};
    }
    case "qwen3":
      return synthesizeWithQwen3(text, options);
    case "minimax":
      return synthesizeWithMiniMax(text, options);
    case "edge-tts": {
      const edgeResult = await synthesizeWithEdgeTts(text, {
        voiceProfile: options.voiceProfile,
        trace: options.trace
      });
      return {...edgeResult, engine: "edge-tts"};
    }
    default:
      throw new Error(`不支持的 TTS 引擎：${engine}`);
  }
};

// ---------------------------------------------------------------------------
// Fallback-aware synthesize (tries primary, falls back on error)
// ---------------------------------------------------------------------------

export const synthesizeSpeechWithFallback = async (
  text: string,
  options: TtsSynthesizeOptions = {}
): Promise<TtsResult> => {
  const engines = getAvailableTtsEngines();
  const preferred = options.engine ?? (engines[0] as TtsEngine | undefined);
  if (!preferred || engines.length === 0) {
    throw new Error("未配置任何 TTS 引擎。");
  }

  try {
    return await synthesizeSpeech(text, {...options, engine: preferred});
  } catch (primaryError) {
    const fallbacks = engines.filter((e) => e !== preferred);
    for (const fallbackEngine of fallbacks) {
      try {
        await options.trace?.log(
          "tts.fallback",
          `${preferred} 引擎失败，尝试切换到 ${fallbackEngine}。`,
          {error: primaryError instanceof Error ? primaryError.message : String(primaryError)}
        );
        return await synthesizeSpeech(text, {...options, engine: fallbackEngine});
      } catch {
        // Continue to next fallback
      }
    }

    throw primaryError;
  }
};
