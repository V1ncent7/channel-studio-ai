/**
 * Bundle Validator — enforces the publishable-bundle completeness contract.
 *
 * Three tiers:
 *   - required  (FAIL): video, coverPrimary, displayTitle, fullTitle, description
 *   - recommended (WARN): alt covers, thumbnail, hashtags
 *   - quality   (WARN): length windows, cover score
 *
 * Returns a structured report. Caller decides whether to block the run.
 * Never throws — validation is advisory, not a hard stop inside the pipeline.
 */
import {existsSync} from "node:fs";
import {validateSplitTitle, type SplitTitle} from "./title-splitter";
import type {CoverCandidate} from "./cover-candidates";
import type {ScoredCovers} from "./cover-scorer";

export type ValidationLevel = "pass" | "warn" | "fail";

export interface BundleValidation {
  level: ValidationLevel;
  required: {
    video: boolean;
    coverPrimary: boolean;
    displayTitle: boolean;
    fullTitle: boolean;
    description: boolean;
  };
  recommended: {
    coverAlt: number;
    thumbnail: boolean;
    hashtags: boolean;
  };
  quality: {
    displayTitleLen: number;
    descriptionLen: number;
    coverVisualScore: number | null;
    hashtagCount: number;
    warnings: string[];
  };
  errors: string[];
}

export interface BundleInput {
  videoPath: string | undefined;
  thumbnailPath: string | undefined;
  primaryCover: CoverCandidate | null;
  alternateCovers: CoverCandidate[];
  coverScore: ScoredCovers | null;
  splitTitle: SplitTitle;
  description: string | undefined;
}

const QUALITY_DESCRIPTION_MIN = 40;
const QUALITY_DESCRIPTION_MAX = 120;
const QUALITY_COVER_SCORE_MIN = 24; // out of 40 (≈ 6/10 avg)

const checkFileExists = (p: string | undefined): boolean =>
  typeof p === "string" && p.length > 0 && existsSync(p);

export const validateBundle = (input: BundleInput): BundleValidation => {
  const {videoPath, thumbnailPath, primaryCover, alternateCovers, coverScore, splitTitle, description} = input;

  const required = {
    video: checkFileExists(videoPath),
    coverPrimary: primaryCover !== null && checkFileExists(primaryCover.path),
    displayTitle: splitTitle.displayTitle.length > 0,
    fullTitle: splitTitle.fullTitle.length > 0,
    description: typeof description === "string" && description.length > 0,
  };

  const recommended = {
    coverAlt: alternateCovers.filter((c) => checkFileExists(c.path)).length,
    thumbnail: checkFileExists(thumbnailPath),
    hashtags: splitTitle.hashtags.length >= 2,
  };

  const errors: string[] = [];
  if (!required.video) errors.push("缺失: video.mp4");
  if (!required.coverPrimary) errors.push("缺失: 主封面 cover.png");
  if (!required.displayTitle) errors.push("缺失: displayTitle");
  if (!required.fullTitle) errors.push("缺失: fullTitle");
  if (!required.description) errors.push("缺失: description.txt");

  const qualityWarnings = validateSplitTitle(splitTitle);

  if (typeof description === "string") {
    if (description.length < QUALITY_DESCRIPTION_MIN) {
      qualityWarnings.push(`description 过短 (${description.length}字 < ${QUALITY_DESCRIPTION_MIN})`);
    }
    if (description.length > QUALITY_DESCRIPTION_MAX) {
      qualityWarnings.push(`description 过长 (${description.length}字 > ${QUALITY_DESCRIPTION_MAX})，视频号简介栏可能截断`);
    }
  }

  const primaryScore = coverScore?.scores.find((s) => s.variantId === primaryCover?.variantId);
  const coverVisualScore = primaryScore?.totalScore ?? null;
  if (coverVisualScore !== null && coverVisualScore < QUALITY_COVER_SCORE_MIN) {
    qualityWarnings.push(`主封面视觉评分 ${coverVisualScore}/40 低于基线 ${QUALITY_COVER_SCORE_MIN}`);
  }
  if (!recommended.thumbnail) {
    qualityWarnings.push("缺失 thumbnail.jpg（非关键，但归档建议保留）");
  }
  if (recommended.coverAlt === 0) {
    qualityWarnings.push("无备用封面 — A/B 空间受限");
  }

  const quality = {
    displayTitleLen: splitTitle.displayTitle.length,
    descriptionLen: description?.length ?? 0,
    coverVisualScore,
    hashtagCount: splitTitle.hashtags.length,
    warnings: qualityWarnings,
  };

  const allRequired = Object.values(required).every(Boolean);
  const level: ValidationLevel = !allRequired
    ? "fail"
    : qualityWarnings.length > 0
      ? "warn"
      : "pass";

  return {level, required, recommended, quality, errors};
};

export const renderValidationSummary = (v: BundleValidation): string => {
  const icon = {pass: "✅", warn: "⚠️", fail: "❌"}[v.level];
  const lines: string[] = [];
  lines.push(`${icon} Bundle 验收: ${v.level.toUpperCase()}`);
  lines.push("");
  lines.push("  必选:");
  lines.push(`    ${v.required.video ? "✓" : "✗"} video.mp4`);
  lines.push(`    ${v.required.coverPrimary ? "✓" : "✗"} 主封面`);
  lines.push(`    ${v.required.displayTitle ? "✓" : "✗"} displayTitle`);
  lines.push(`    ${v.required.fullTitle ? "✓" : "✗"} fullTitle`);
  lines.push(`    ${v.required.description ? "✓" : "✗"} description`);
  lines.push("  推荐:");
  lines.push(`    ${v.recommended.thumbnail ? "✓" : "·"} thumbnail.jpg`);
  lines.push(`    · 备用封面: ${v.recommended.coverAlt} 张`);
  lines.push(`    ${v.recommended.hashtags ? "✓" : "·"} hashtags (${v.quality.hashtagCount} 个)`);
  lines.push("  质量:");
  lines.push(`    displayTitle: ${v.quality.displayTitleLen} 字`);
  lines.push(`    description:  ${v.quality.descriptionLen} 字`);
  if (v.quality.coverVisualScore !== null) {
    lines.push(`    封面评分:     ${v.quality.coverVisualScore}/40`);
  }
  if (v.errors.length > 0) {
    lines.push("  错误:");
    for (const e of v.errors) lines.push(`    ✗ ${e}`);
  }
  if (v.quality.warnings.length > 0) {
    lines.push("  警告:");
    for (const w of v.quality.warnings) lines.push(`    ⚠ ${w}`);
  }
  return lines.join("\n");
};
