/**
 * Channel Studio — runtime branding config
 * ========================================
 *
 * Centralised strings for UI titles, package labels, and user-facing
 * copy that used to be hardcoded as "银龄视频". Override at runtime via
 * env vars so white-label deployments (or dev instances) can rebrand
 * without code changes.
 */

const envOrDefault = (key: string, fallback: string): string => {
  const v = process.env[key];
  return typeof v === "string" && v.length > 0 ? v : fallback;
};

export const BRANDING = {
  /** Primary product name — shown in UI chrome, package.json, docs headings. */
  platformName: envOrDefault("CS_PLATFORM_NAME", "Channel Studio"),
  /** Chinese-localised display name used in the UI header. */
  platformNameZh: envOrDefault("CS_PLATFORM_NAME_ZH", "Channel Studio 视频工作台"),
  /** One-line tagline under the platform name. */
  tagline: envOrDefault(
    "CS_TAGLINE",
    "多垂类短视频生产与合规管理平台"
  ),
  /** Short platform description used in README / meta tags. */
  description: envOrDefault(
    "CS_DESCRIPTION",
    "Multi-vertical short video generation platform with pluggable domain profiles and per-domain compliance gates."
  ),
  /** Placeholder hashtag list for the editor. Domain-aware UI surfaces may
   *  override this with the active domain's hashtagExamples. */
  exampleHashtags: (envOrDefault("CS_EXAMPLE_HASHTAGS", "节气 生活小窍门 银龄") || "")
    .split(/\s+/)
    .filter(Boolean)
} as const;

export type Branding = typeof BRANDING;
