/**
 * Image Asset Library — vector-similarity based cache for generated images.
 *
 * Instead of SHA-256 exact-match, this module uses text embeddings to find
 * semantically similar prompts. A prompt that says "elderly woman in kitchen
 * smiling at vegetables" will match a cached entry for "a senior Chinese lady
 * happily preparing fresh greens in her home kitchen."
 *
 * Cache key for storage is still SHA-256 (for file naming), but lookup scans
 * all entries and picks the best cosine-similarity match above a threshold.
 *
 * Embedding provider: Ark (Volcengine Doubao) via OpenAI-compatible API.
 * Falls back to SHA-256 exact match if embedding is unavailable.
 *
 * Enabled by default. Set `IMAGE_CACHE_ENABLED=false` to disable.
 */

import {createHash} from "node:crypto";
import {existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, readdirSync} from "node:fs";
import path from "node:path";
import type {RenderFormat} from "../types";

// ── Configuration ───────────────────────────────────────────

const CACHE_DIR = path.resolve("out", "image-cache");

const isImageCacheEnabled = (): boolean => {
  return process.env.IMAGE_CACHE_ENABLED !== "false";
};

const getCacheMaxAgeMs = (): number => {
  return Number(process.env.IMAGE_CACHE_MAX_AGE_HOURS ?? "720") * 3600_000; // default 30 days
};

/** Minimum cosine similarity to consider a cache hit. 0.92 balances reuse vs visual drift. */
const getSimilarityThreshold = (): number => {
  return Number(process.env.IMAGE_CACHE_SIMILARITY_THRESHOLD ?? "0.92");
};

// ── Embedding ──────────────────────────────────────────────

const getEmbeddingModel = (): string => {
  return process.env.ARK_EMBEDDING_MODEL ?? "doubao-embedding-large-text-240915";
};

const isEmbeddingAvailable = (): boolean => {
  return Boolean(process.env.ARK_API_KEY);
};

/**
 * Request a text embedding from Ark (OpenAI-compatible endpoint).
 * Returns a float64 vector, or null on failure.
 */
const getEmbedding = async (text: string): Promise<number[] | null> => {
  const apiKey = process.env.ARK_API_KEY;
  if (!apiKey) return null;

  const baseUrl = (process.env.ARK_BASE_URL ?? "https://ark.cn-beijing.volces.com/api/v3").replace(/\/$/, "");

  try {
    const response = await fetch(`${baseUrl}/embeddings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: getEmbeddingModel(),
        input: text.slice(0, 2000), // cap to avoid token overflow
        encoding_format: "float"
      }),
      signal: AbortSignal.timeout(15_000)
    });

    if (!response.ok) return null;

    const payload = (await response.json()) as {
      data?: Array<{embedding?: number[]}>;
    };

    return payload.data?.[0]?.embedding ?? null;
  } catch {
    return null;
  }
};

const cosineSimilarity = (a: number[], b: number[]): number => {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
};

// ── SHA-256 fallback key (also used for file naming) ───────

const buildImageCacheKey = (prompt: string, format: RenderFormat): string => {
  const hash = createHash("sha256");
  hash.update(prompt);
  hash.update(format);
  return hash.digest("hex").slice(0, 20);
};

// ── Cache entry metadata ────────────────────────────────────

type ImageCacheEntry = {
  key: string;
  promptPreview: string;
  promptFull: string;
  format: RenderFormat;
  imageExtension: string;
  createdAt: string;
  hitCount: number;
  /** Embedding vector for the prompt (if available). */
  embedding?: number[];
};

// ── Internal helpers ────────────────────────────────────────

const ensureCacheDir = (): void => {
  mkdirSync(CACHE_DIR, {recursive: true});
};

const loadAllEntries = (): ImageCacheEntry[] => {
  if (!existsSync(CACHE_DIR)) return [];
  try {
    return readdirSync(CACHE_DIR)
      .filter((f) => f.endsWith(".json"))
      .map((f) => {
        const raw = readFileSync(path.join(CACHE_DIR, f), "utf8");
        return JSON.parse(raw) as ImageCacheEntry;
      });
  } catch {
    return [];
  }
};

/**
 * Find the best matching cache entry by vector similarity.
 * Returns the entry and similarity score, or null if no match above threshold.
 */
const findBestMatch = (
  embedding: number[],
  format: RenderFormat,
  entries: ImageCacheEntry[]
): {entry: ImageCacheEntry; similarity: number} | null => {
  const threshold = getSimilarityThreshold();
  const maxAge = getCacheMaxAgeMs();
  const now = Date.now();

  let bestEntry: ImageCacheEntry | null = null;
  let bestSim = 0;

  for (const entry of entries) {
    // Must match format
    if (entry.format !== format) continue;

    // Must not be expired
    const age = now - new Date(entry.createdAt).getTime();
    if (age > maxAge) continue;

    // Must have embedding
    if (!entry.embedding || entry.embedding.length === 0) continue;

    // Image file must still exist
    const imagePath = path.join(CACHE_DIR, `${entry.key}${entry.imageExtension}`);
    if (!existsSync(imagePath)) continue;

    const sim = cosineSimilarity(embedding, entry.embedding);
    if (sim > bestSim) {
      bestSim = sim;
      bestEntry = entry;
    }
  }

  if (bestEntry && bestSim >= threshold) {
    return {entry: bestEntry, similarity: bestSim};
  }

  return null;
};

// ── Public API ──────────────────────────────────────────────

/**
 * Look up a cached image. Uses vector similarity when embeddings are available,
 * falls back to SHA-256 exact match otherwise.
 *
 * If found, copies the cached file to the target path and returns true.
 */
export const getCachedImage = (
  prompt: string,
  format: RenderFormat,
  targetImagePath: string
): boolean => {
  if (!isImageCacheEnabled()) return false;

  // Fast path: exact SHA-256 match (always works, no API call)
  const key = buildImageCacheKey(prompt, format);
  const metaPath = path.join(CACHE_DIR, `${key}.json`);

  if (existsSync(metaPath)) {
    try {
      const raw = readFileSync(metaPath, "utf8");
      const entry = JSON.parse(raw) as ImageCacheEntry;
      const age = Date.now() - new Date(entry.createdAt).getTime();
      if (age <= getCacheMaxAgeMs()) {
        const imagePath = path.join(CACHE_DIR, `${key}${entry.imageExtension}`);
        if (existsSync(imagePath)) {
          copyFileSync(imagePath, targetImagePath);
          entry.hitCount += 1;
          writeFileSync(metaPath, JSON.stringify(entry, null, 2), "utf8");
          return true;
        }
      }
    } catch {
      // Fall through to vector search
    }
  }

  return false;
};

/**
 * Async version of cache lookup — tries exact match first (sync),
 * then vector similarity search if embedding is available.
 */
export const getCachedImageAsync = async (
  prompt: string,
  format: RenderFormat,
  targetImagePath: string
): Promise<boolean> => {
  if (!isImageCacheEnabled()) return false;

  // Fast path: exact SHA-256 match
  if (getCachedImage(prompt, format, targetImagePath)) {
    return true;
  }

  // Slow path: vector similarity search
  if (!isEmbeddingAvailable()) return false;

  const embedding = await getEmbedding(prompt);
  if (!embedding) return false;

  const entries = loadAllEntries();
  const match = findBestMatch(embedding, format, entries);

  if (!match) return false;

  const imagePath = path.join(CACHE_DIR, `${match.entry.key}${match.entry.imageExtension}`);
  try {
    copyFileSync(imagePath, targetImagePath);

    // Update hit count on the matched entry
    const matchMetaPath = path.join(CACHE_DIR, `${match.entry.key}.json`);
    match.entry.hitCount += 1;
    writeFileSync(matchMetaPath, JSON.stringify(match.entry, null, 2), "utf8");

    return true;
  } catch {
    return false;
  }
};

/**
 * Store a generated image in cache with its embedding vector.
 */
export const setCachedImage = (
  prompt: string,
  format: RenderFormat,
  sourceImagePath: string
): void => {
  if (!isImageCacheEnabled()) return;

  ensureCacheDir();
  const key = buildImageCacheKey(prompt, format);
  const ext = path.extname(sourceImagePath) || ".png";
  const cachedImagePath = path.join(CACHE_DIR, `${key}${ext}`);

  try {
    copyFileSync(sourceImagePath, cachedImagePath);

    const entry: ImageCacheEntry = {
      key,
      promptPreview: prompt.slice(0, 120),
      promptFull: prompt,
      format,
      imageExtension: ext,
      createdAt: new Date().toISOString(),
      hitCount: 0
    };

    const metaPath = path.join(CACHE_DIR, `${key}.json`);
    writeFileSync(metaPath, JSON.stringify(entry, null, 2), "utf8");

    // Fire-and-forget: compute embedding and backfill
    if (isEmbeddingAvailable()) {
      getEmbedding(prompt)
        .then((emb) => {
          if (emb) {
            entry.embedding = emb;
            writeFileSync(metaPath, JSON.stringify(entry, null, 2), "utf8");
          }
        })
        .catch(() => {
          // Embedding backfill failure is non-fatal
        });
    }
  } catch {
    // Cache write failure is non-fatal
  }
};

/**
 * List all cached image entries for browsing/inspection.
 */
export const listCachedImages = (): ImageCacheEntry[] => {
  if (!existsSync(CACHE_DIR)) return [];

  try {
    return readdirSync(CACHE_DIR)
      .filter((f) => f.endsWith(".json"))
      .map((f) => {
        const raw = readFileSync(path.join(CACHE_DIR, f), "utf8");
        return JSON.parse(raw) as ImageCacheEntry;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch {
    return [];
  }
};
