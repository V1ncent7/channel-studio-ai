/**
 * TTS Audio Caching — content-hash based cache for synthesized speech.
 *
 * Match text, resolved voice and actual provider settings. Store the audio file
 * and its metadata (duration, subtitle segments) in `out/tts-cache/`.
 *
 * Enabled by default. Set `TTS_CACHE_ENABLED=false` to disable.
 */

import {createHash} from "node:crypto";
import {existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync} from "node:fs";
import path from "node:path";
import type {SceneAsset} from "../types";
import type {TtsEngine} from "./tts-engine";
import type {VoiceProfile} from "./voice-presets";

// ── Configuration ───────────────────────────────────────────

const cacheDir = () => process.env.TTS_CACHE_DIR || path.resolve("out", "tts-cache");

const isTtsCacheEnabled = (): boolean => {
  return process.env.TTS_CACHE_ENABLED !== "false";
};

const getCacheMaxAgeMs = (): number => {
  return Number(process.env.TTS_CACHE_MAX_AGE_HOURS ?? "720") * 3600_000; // default 30 days
};

// ── Cache key generation ────────────────────────────────────

type TtsRequest = {engine: TtsEngine; voiceProfile: VoiceProfile; text: string};

// Never include credentials in the key or persist raw provider configuration.
// Bump the version when a hard-coded voice mapping or synthesis default changes.
const buildTtsCacheKey = ({engine, voiceProfile: p, text}: TtsRequest): string => {
  const env = process.env;
  const settings: Record<TtsEngine, Array<string | undefined>> = {
    volcengine: [env.VOLC_TTS_CLUSTER, env.VOLC_TTS_RESOURCE_ID],
    qwen3: [env.QWEN3_TTS_BASE_URL, env.QWEN3_TTS_MODEL, env.QWEN3_TTS_VOICE],
    minimax: [env.MINIMAX_TTS_BASE_URL, env.MINIMAX_VOICE_ID],
    "edge-tts": []
  };
  const identity = JSON.stringify([
    "tts-v2", engine, settings[engine], p.id, p.voiceType, p.speedRatio,
    p.pitchRatio, p.volumeRatio, p.pauseBetweenSentencesMs, text
  ]);
  return createHash("sha256").update(identity).digest("hex").slice(0, 32);
};

// ── Cache entry metadata ────────────────────────────────────

type TtsCacheEntry = {
  key: string;
  voicePresetId: string;
  engine: TtsEngine;
  durationInSeconds: number;
  subtitleSegments: SceneAsset["subtitleSegments"];
  audioExtension: string;
  createdAt: string;
  hitCount: number;
};

// ── Public API ──────────────────────────────────────────────

/**
 * Look up a cached TTS result. If found, copies the cached audio file
 * to the target path and returns the metadata. Returns null on miss.
 */
export const getCachedTts = (
  request: TtsRequest,
  targetAudioPath: string
): {durationInSeconds: number; subtitleSegments: SceneAsset["subtitleSegments"]} | null => {
  if (!isTtsCacheEnabled()) return null;

  const key = buildTtsCacheKey(request);
  const metaPath = path.join(cacheDir(), `${key}.json`);

  if (!existsSync(metaPath)) return null;

  try {
    const raw = readFileSync(metaPath, "utf8");
    const entry = JSON.parse(raw) as TtsCacheEntry;

    if (entry.key !== key || entry.engine !== request.engine) return null;

    // Check expiration
    const age = Date.now() - new Date(entry.createdAt).getTime();
    if (age > getCacheMaxAgeMs()) return null;

    // Verify audio file exists
    const audioPath = path.join(cacheDir(), `${key}${entry.audioExtension}`);
    if (!existsSync(audioPath)) return null;

    // Copy cached audio to target location
    copyFileSync(audioPath, targetAudioPath);

    // Update hit count
    entry.hitCount += 1;
    writeFileSync(metaPath, JSON.stringify(entry, null, 2), "utf8");

    return {
      durationInSeconds: entry.durationInSeconds,
      subtitleSegments: entry.subtitleSegments
    };
  } catch {
    return null;
  }
};

/**
 * Store a TTS result in cache. Copies the audio file from sourcePath
 * into the cache directory alongside its metadata.
 */
export const setCachedTts = (
  request: TtsRequest,
  sourceAudioPath: string,
  durationInSeconds: number,
  subtitleSegments: SceneAsset["subtitleSegments"]
): void => {
  if (!isTtsCacheEnabled()) return;

  const key = buildTtsCacheKey(request);
  const ext = path.extname(sourceAudioPath) || ".mp3";
  const cachedAudioPath = path.join(cacheDir(), `${key}${ext}`);

  try {
    mkdirSync(cacheDir(), {recursive: true});
    copyFileSync(sourceAudioPath, cachedAudioPath);

    const entry: TtsCacheEntry = {
      key,
      voicePresetId: request.voiceProfile.id,
      engine: request.engine,
      durationInSeconds,
      subtitleSegments,
      audioExtension: ext,
      createdAt: new Date().toISOString(),
      hitCount: 0
    };

    const metaPath = path.join(cacheDir(), `${key}.json`);
    writeFileSync(metaPath, JSON.stringify(entry, null, 2), "utf8");
  } catch {
    // Cache write failure is non-fatal — just skip caching
  }
};
