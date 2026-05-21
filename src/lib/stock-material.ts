/**
 * Stock Video/Image Material Sourcing — adopted from MoneyPrinterTurbo's material.py.
 *
 * Fetches supplementary stock footage and images from Pexels and Pixabay
 * to enrich generated scenes. Provides:
 * - Keyword-based video/image search
 * - API key rotation for rate limit management
 * - MD5-based download caching (avoid redundant downloads)
 * - Resolution and aspect ratio filtering
 * - Graceful fallback between providers
 */

import {createHash} from "node:crypto";
import {existsSync, mkdirSync, writeFileSync} from "node:fs";
import path from "node:path";
import type {RenderFormat} from "../types";
import type {TraceWriter} from "./trace";

// ── Types ───────────────────────────────────────────────────

export type StockProvider = "pexels" | "pixabay";

export type StockMaterial = {
  id: string;
  provider: StockProvider;
  url: string;
  previewUrl: string;
  width: number;
  height: number;
  duration?: number; // seconds, for video only
  localPath?: string; // set after download
  type: "video" | "image";
};

type SearchOptions = {
  query: string;
  type: "video" | "image";
  format: RenderFormat;
  /** Max results to return. Default: 5 */
  limit?: number;
  /** Minimum duration in seconds (video only). Default: 3 */
  minDuration?: number;
  trace?: TraceWriter;
};

// ── Configuration ───────────────────────────────────────────

const CACHE_DIR = path.resolve("out", "stock-cache");

const getPexelsApiKeys = (): string[] => {
  const keys = process.env.PEXELS_API_KEYS ?? process.env.PEXELS_API_KEY ?? "";
  return keys.split(",").map((k) => k.trim()).filter(Boolean);
};

const getPixabayApiKeys = (): string[] => {
  const keys = process.env.PIXABAY_API_KEYS ?? process.env.PIXABAY_API_KEY ?? "";
  return keys.split(",").map((k) => k.trim()).filter(Boolean);
};

export const isStockMaterialAvailable = (): boolean => {
  return getPexelsApiKeys().length > 0 || getPixabayApiKeys().length > 0;
};

// ── API key rotation (from MoneyPrinterTurbo) ───────────────

let pexelsKeyIndex = 0;
let pixabayKeyIndex = 0;

const getNextPexelsKey = (): string | null => {
  const keys = getPexelsApiKeys();
  if (keys.length === 0) return null;
  const key = keys[pexelsKeyIndex % keys.length];
  pexelsKeyIndex++;
  return key;
};

const getNextPixabayKey = (): string | null => {
  const keys = getPixabayApiKeys();
  if (keys.length === 0) return null;
  const key = keys[pixabayKeyIndex % keys.length];
  pixabayKeyIndex++;
  return key;
};

// ── MD5-based download cache ────────────────────────────────

const getCachedPath = (url: string, ext: string): string => {
  const hash = createHash("md5").update(url).digest("hex");
  return path.join(CACHE_DIR, `${hash}.${ext}`);
};

const downloadToCache = async (
  url: string,
  ext: string,
  headers: Record<string, string> = {}
): Promise<string> => {
  mkdirSync(CACHE_DIR, {recursive: true});
  const localPath = getCachedPath(url, ext);

  if (existsSync(localPath)) {
    return localPath; // Already cached
  }

  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(90_000),
  });

  if (!response.ok) {
    throw new Error(`Download failed (${response.status}): ${url}`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  writeFileSync(localPath, buffer);
  return localPath;
};

// ── Aspect ratio filtering ──────────────────────────────────

const matchesFormat = (width: number, height: number, format: RenderFormat): boolean => {
  const ratio = width / height;
  if (format === "portrait") {
    return ratio < 0.8; // Taller than wide
  }
  return ratio > 1.2; // Wider than tall
};

// ── Pexels API ──────────────────────────────────────────────

const searchPexelsVideos = async (options: SearchOptions): Promise<StockMaterial[]> => {
  const apiKey = getNextPexelsKey();
  if (!apiKey) return [];

  const {query, format, limit = 5, minDuration = 3} = options;
  const orientation = format === "portrait" ? "portrait" : "landscape";

  const url = new URL("https://api.pexels.com/videos/search");
  url.searchParams.set("query", query);
  url.searchParams.set("per_page", String(Math.min(limit * 2, 30)));
  url.searchParams.set("orientation", orientation);
  url.searchParams.set("size", "medium");

  const response = await fetch(url.toString(), {
    headers: {Authorization: apiKey},
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) return [];

  const data = await response.json() as {
    videos?: Array<{
      id: number;
      duration: number;
      video_files: Array<{
        link: string;
        width: number;
        height: number;
        quality: string;
      }>;
      image: string;
    }>;
  };

  return (data.videos ?? [])
    .filter((v) => v.duration >= minDuration)
    .flatMap((video) => {
      const file = video.video_files
        .filter((f) => matchesFormat(f.width, f.height, format))
        .sort((a, b) => (a.width * a.height) - (b.width * b.height))
        .at(-1); // Pick highest resolution that matches

      if (!file) return [];

      return [{
        id: `pexels-${video.id}`,
        provider: "pexels" as const,
        url: file.link,
        previewUrl: video.image,
        width: file.width,
        height: file.height,
        duration: video.duration,
        type: "video" as const,
      }];
    })
    .slice(0, limit);
};

const searchPexelsImages = async (options: SearchOptions): Promise<StockMaterial[]> => {
  const apiKey = getNextPexelsKey();
  if (!apiKey) return [];

  const {query, format, limit = 5} = options;
  const orientation = format === "portrait" ? "portrait" : "landscape";

  const url = new URL("https://api.pexels.com/v1/search");
  url.searchParams.set("query", query);
  url.searchParams.set("per_page", String(Math.min(limit * 2, 30)));
  url.searchParams.set("orientation", orientation);

  const response = await fetch(url.toString(), {
    headers: {Authorization: apiKey},
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) return [];

  const data = await response.json() as {
    photos?: Array<{
      id: number;
      width: number;
      height: number;
      src: {large2x: string; large: string; medium: string};
    }>;
  };

  return (data.photos ?? [])
    .filter((p) => matchesFormat(p.width, p.height, format))
    .map((photo) => ({
      id: `pexels-img-${photo.id}`,
      provider: "pexels" as const,
      url: photo.src.large2x || photo.src.large,
      previewUrl: photo.src.medium,
      width: photo.width,
      height: photo.height,
      type: "image" as const,
    }))
    .slice(0, limit);
};

// ── Pixabay API ─────────────────────────────────────────────

const searchPixabayVideos = async (options: SearchOptions): Promise<StockMaterial[]> => {
  const apiKey = getNextPixabayKey();
  if (!apiKey) return [];

  const {query, format, limit = 5, minDuration = 3} = options;

  const url = new URL("https://pixabay.com/api/videos/");
  url.searchParams.set("key", apiKey);
  url.searchParams.set("q", query);
  url.searchParams.set("per_page", String(Math.min(limit * 2, 50)));

  const response = await fetch(url.toString(), {
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) return [];

  const data = await response.json() as {
    hits?: Array<{
      id: number;
      duration: number;
      videos: {
        large?: {url: string; width: number; height: number};
        medium?: {url: string; width: number; height: number};
        small?: {url: string; width: number; height: number};
      };
    }>;
  };

  return (data.hits ?? [])
    .filter((v) => v.duration >= minDuration)
    .flatMap((video) => {
      const file = video.videos.large ?? video.videos.medium ?? video.videos.small;
      if (!file || !matchesFormat(file.width, file.height, format)) return [];

      return [{
        id: `pixabay-${video.id}`,
        provider: "pixabay" as const,
        url: file.url,
        previewUrl: file.url,
        width: file.width,
        height: file.height,
        duration: video.duration,
        type: "video" as const,
      }];
    })
    .slice(0, limit);
};

const searchPixabayImages = async (options: SearchOptions): Promise<StockMaterial[]> => {
  const apiKey = getNextPixabayKey();
  if (!apiKey) return [];

  const {query, format, limit = 5} = options;

  const url = new URL("https://pixabay.com/api/");
  url.searchParams.set("key", apiKey);
  url.searchParams.set("q", query);
  url.searchParams.set("per_page", String(Math.min(limit * 2, 50)));
  url.searchParams.set("image_type", "photo");

  const response = await fetch(url.toString(), {
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) return [];

  const data = await response.json() as {
    hits?: Array<{
      id: number;
      imageWidth: number;
      imageHeight: number;
      largeImageURL: string;
      webformatURL: string;
    }>;
  };

  return (data.hits ?? [])
    .filter((p) => matchesFormat(p.imageWidth, p.imageHeight, format))
    .map((photo) => ({
      id: `pixabay-img-${photo.id}`,
      provider: "pixabay" as const,
      url: photo.largeImageURL,
      previewUrl: photo.webformatURL,
      width: photo.imageWidth,
      height: photo.imageHeight,
      type: "image" as const,
    }))
    .slice(0, limit);
};

// ── Unified search with fallback ────────────────────────────

/**
 * Search for stock materials across all configured providers.
 * Falls back gracefully if one provider fails.
 */
export const searchStockMaterials = async (
  options: SearchOptions
): Promise<StockMaterial[]> => {
  const results: StockMaterial[] = [];

  await options.trace?.log("stock.search", "Searching stock materials.", {
    query: options.query,
    type: options.type,
    format: options.format,
  });

  const searchFns = options.type === "video"
    ? [searchPexelsVideos, searchPixabayVideos]
    : [searchPexelsImages, searchPixabayImages];

  for (const searchFn of searchFns) {
    if (results.length >= (options.limit ?? 5)) break;
    try {
      const providerResults = await searchFn(options);
      results.push(...providerResults);
    } catch (error) {
      await options.trace?.log("stock.provider-error", "Stock provider search failed.", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const limited = results.slice(0, options.limit ?? 5);

  await options.trace?.log("stock.results", `Found ${limited.length} stock materials.`, {
    count: limited.length,
    providers: [...new Set(limited.map((r) => r.provider))],
  });

  return limited;
};

/**
 * Download a stock material to the local cache and return the local path.
 */
export const downloadStockMaterial = async (
  material: StockMaterial,
  trace?: TraceWriter
): Promise<string> => {
  const ext = material.type === "video" ? "mp4" : "jpg";
  const headers: Record<string, string> = {};

  // Pexels requires Authorization header for downloads too
  if (material.provider === "pexels") {
    const key = getNextPexelsKey();
    if (key) headers.Authorization = key;
  }

  await trace?.log("stock.download", `Downloading ${material.id}.`, {
    url: material.url,
    type: material.type,
  });

  const localPath = await downloadToCache(material.url, ext, headers);
  return localPath;
};

// ── Scene-level stock material search ───────────────────────

/**
 * Generate search keywords for a scene (similar to MoneyPrinterTurbo's term generation).
 * Extracts key concepts from scene content for stock footage search.
 */
export const generateSceneSearchTerms = (scene: {
  title: string;
  summary: string;
  voiceover: string;
}): string[] => {
  const text = `${scene.title} ${scene.summary} ${scene.voiceover}`;

  // Extract meaningful noun phrases and keywords
  const terms: string[] = [];

  // Chinese keyword extraction (simple pattern-based)
  const cjkPatterns = [
    /(?:老人|长辈|家人|父母|子女|孙子|孙女)/g,
    /(?:手机|电话|屏幕|界面|按钮|设置)/g,
    /(?:健康|运动|锻炼|散步|太极|瑜伽)/g,
    /(?:厨房|做饭|蔬菜|水果|营养|饮食)/g,
    /(?:公园|花园|户外|阳光|大自然)/g,
    /(?:医院|医生|药|检查|就诊)/g,
    /(?:安全|防骗|警惕|保护)/g,
    /(?:视频通话|微信|聊天|通讯)/g,
    // Expanded verticals from elderly_video_generation library
    /(?:记忆|健脑|思维|认知|脑力)/g,
    /(?:冥想|打坐|放松|静心|瑜伽)/g,
    /(?:种菜|种花|盆栽|花园|园艺)/g,
    /(?:跌倒|摔倒|防滑|扶手|平衡)/g,
    /(?:睡眠|失眠|入睡|枕头|卧室)/g,
    /(?:手工|折纸|书法|绘画|编织)/g,
  ];

  for (const pattern of cjkPatterns) {
    const matches = text.match(pattern);
    if (matches) {
      terms.push(...new Set(matches));
    }
  }

  // Also add English translations for stock search (Pexels/Pixabay work better with English)
  const keywordMap: Record<string, string> = {
    老人: "elderly person",
    长辈: "senior citizen",
    家人: "family",
    手机: "smartphone",
    健康: "health wellness",
    运动: "exercise",
    厨房: "kitchen cooking",
    公园: "park nature",
    医院: "hospital",
    安全: "safety security",
    视频通话: "video call",
    // Expanded keywords from elderly_video_generation library
    记忆: "memory exercise elderly",
    冥想: "meditation relaxation senior",
    种菜: "gardening senior balcony",
    跌倒: "fall prevention elderly",
    睡眠: "sleep elderly bedroom",
    手工: "crafts elderly hands",
    书法: "calligraphy chinese senior",
    平衡: "balance exercise senior",
    失眠: "insomnia elderly",
    瑜伽: "yoga gentle senior",
    盆栽: "indoor plants elderly",
    枕头: "bedroom sleep comfort",
  };

  for (const [cn, en] of Object.entries(keywordMap)) {
    if (text.includes(cn)) {
      terms.push(en);
    }
  }

  return [...new Set(terms)].slice(0, 6);
};
