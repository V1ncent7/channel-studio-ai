/**
 * TTS Audio Caching — content-hash based cache for synthesized speech.
 *
 * Avoids re-synthesizing identical voiceover text with the same voice preset.
 * Cache key = SHA-256(voicePresetId + voiceoverText). Stores the audio file
 * and its metadata (duration, subtitle segments) in `out/tts-cache/`.
 *
 * Enabled by default. Set `TTS_CACHE_ENABLED=false` to disable.
 */

import {createHash} from "node:crypto";
import {existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync} from "node:fs";
import path from "node:path";
import type {SceneAsset} from "../types";

// ── Configuration ───────────────────────────────────────────

const CACHE_DIR = path.resolve("out", "tts-cache");

const isTtsCacheEnabled = (): boolean => {
  return process.env.TTS_CACHE_ENABLED !== "false";
};

const getCacheMaxAgeMs = (): number => {
  return Number(process.env.TTS_CACHE_MAX_AGE_HOURS ?? "720") * 3600_000; // default 30 days
};

// ── Cache key generation ────────────────────────────────────

const buildTtsCacheKey = (voicePresetId: string, text: string): string => {
  const hash = createHash("sha256");
  hash.update(voicePresetId);
  hash.update(text);
  return hash.digest("hex").slice(0, 20);
};

// ── Cache entry metadata ────────────────────────────────────

type TtsCacheEntry = {
  key: string;
  voicePresetId: string;
  textPreview: string;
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
  voicePresetId: string,
  text: string,
  targetAudioPath: string
): {durationInSeconds: number; subtitleSegments: SceneAsset["subtitleSegments"]} | null => {
  if (!isTtsCacheEnabled()) return null;

  const key = buildTtsCacheKey(voicePresetId, text);
  const metaPath = path.join(CACHE_DIR, `${key}.json`);

  if (!existsSync(metaPath)) return null;

  try {
    const raw = readFileSync(metaPath, "utf8");
    const entry = JSON.parse(raw) as TtsCacheEntry;

    // Check expiration
    const age = Date.now() - new Date(entry.createdAt).getTime();
    if (age > getCacheMaxAgeMs()) return null;

    // Verify audio file exists
    const audioPath = path.join(CACHE_DIR, `${key}${entry.audioExtension}`);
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
  voicePresetId: string,
  text: string,
  sourceAudioPath: string,
  durationInSeconds: number,
  subtitleSegments: SceneAsset["subtitleSegments"]
): void => {
  if (!isTtsCacheEnabled()) return;

  mkdirSync(CACHE_DIR, {recursive: true});

  const key = buildTtsCacheKey(voicePresetId, text);
  const ext = path.extname(sourceAudioPath) || ".mp3";
  const cachedAudioPath = path.join(CACHE_DIR, `${key}${ext}`);

  try {
    copyFileSync(sourceAudioPath, cachedAudioPath);

    const entry: TtsCacheEntry = {
      key,
      voicePresetId,
      textPreview: text.slice(0, 80),
      durationInSeconds,
      subtitleSegments,
      audioExtension: ext,
      createdAt: new Date().toISOString(),
      hitCount: 0
    };

    const metaPath = path.join(CACHE_DIR, `${key}.json`);
    writeFileSync(metaPath, JSON.stringify(entry, null, 2), "utf8");
  } catch {
    // Cache write failure is non-fatal — just skip caching
  }
};
