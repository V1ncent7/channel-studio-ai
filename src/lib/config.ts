/**
 * Central runtime configuration — single source of truth for env-var defaults.
 *
 * Why this exists
 * ---------------
 * Architecture review (docs/architecture-review.md §2.2) flagged three silent
 * drift bugs caused by the same env var having DIFFERENT defaults in
 * different files:
 *
 *   VIDEO_HTTP_TIMEOUT_MS   openai.ts=180000    assets.ts=90000   (2× ratio)
 *   ASSET_CONCURRENCY       producer=3, resolver=3, gate=3, assets=6   (2× ratio)
 *   VOLC_VIDEO_SCENE_LIMIT  ui-server="2"       assets="99"       (catastrophic)
 *   ARK_BASE_URL            duplicated default in 8+ files
 *
 * Each caller re-ran `process.env.X ?? default` with its own default,
 * letting defaults drift apart over time. This module pins the canonical
 * default in one place. Callers import from here instead of reading env
 * directly so future tweaks land in one diff.
 *
 * Testing
 * -------
 * Not frozen (Object.freeze) so tests can swap values via vi.spyOn / assign.
 * Production code must treat CONFIG as read-only.
 */

const readNumber = (name: string, fallback: number): number => {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const readString = (name: string, fallback: string): string => {
  const raw = process.env[name];
  return raw && raw.length > 0 ? raw : fallback;
};

/**
 * Remove a trailing slash to normalize the Ark base URL — several Ark
 * endpoints are constructed as `${baseUrl}/chat/completions` etc., so a
 * trailing slash would produce double-slash URLs that Ark rejects.
 */
const trimTrailingSlash = (url: string): string => url.replace(/\/$/, "");

export const CONFIG = {
  /**
   * HTTP timeout for LLM + image + video generation calls (ms).
   * Default 180s. Doubao reasoning plans routinely take 60-200s;
   * asset generation stays well under this.
   */
  httpTimeoutMs: readNumber("VIDEO_HTTP_TIMEOUT_MS", 180_000),

  /**
   * Maximum parallel asset-generation requests (image + TTS + video).
   * Default 3. Ark image API rate-limits quickly; 6 parallel requests
   * on a long video can trigger 429s. Prior behavior had assets.ts
   * internally using 6 while producer/resolver/quality-gate used 3 —
   * real in-flight was producer.batch(3) × internal(6) = 18 per job.
   */
  assetConcurrency: readNumber("ASSET_CONCURRENCY", 3),

  /**
   * Max number of scenes that can use Seedance video-gen per video.
   * Default 2. Prior behavior: ui-server defaulted "2", library
   * defaulted "99" — a UI request for 3 scenes could silently upgrade
   * to 99 scenes worth of Seedance quota.
   */
  volcVideoSceneLimit: readNumber("VOLC_VIDEO_SCENE_LIMIT", 2),

  /** Canonical Ark base URL, trailing-slash-normalized. */
  arkBaseUrl: trimTrailingSlash(
    readString("ARK_BASE_URL", "https://ark.cn-beijing.volces.com/api/v3")
  )
} as const;

export type Config = typeof CONFIG;
