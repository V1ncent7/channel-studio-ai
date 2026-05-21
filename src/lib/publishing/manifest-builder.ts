/**
 * Manifest Builder — emit a self-contained `manifest.json` describing the
 * publish bundle. This is the single file Task 3 (auto-distribution) will
 * consume when uploading to WeChat Video Channels.
 *
 * Kept separate from `plan.json` (which is the pre-render artifact) so
 * downstream tools don't need to parse the whole plan.
 */
import path from "node:path";
import type {CoverCandidate} from "./cover-candidates";
import type {ScoredCovers} from "./cover-scorer";
import type {SplitTitle} from "./title-splitter";
import type {BundleValidation} from "./bundle-validator";
import type {VideoPlan} from "../../types";

export interface PublishManifest {
  runId: string;
  generatedAt: string;
  /** relative-to-bundleDir filenames, ready for upload */
  files: {
    video: string | null;
    coverPrimary: string | null;
    coverAlt: string[];
    thumbnail: string | null;
  };
  publish: {
    displayTitle: string;
    fullTitle: string;
    description: string;
    hashtags: string[];
  };
  scoring: {
    scoredByVision: boolean;
    primary: {
      variantId: string;
      totalScore: number;
    } | null;
    all: Array<{
      variantId: string;
      totalScore: number;
      titleReadability: number;
      subjectClarity: number;
      visualImpact: number;
      elderlyFit: number;
      issues: string[];
    }>;
  };
  lineage: Record<string, string | undefined>;
  validation: BundleValidation;
}

export interface BuildManifestInput {
  runId: string;
  bundleDir: string;
  plan: VideoPlan;
  videoPath: string | undefined;
  thumbnailPath: string | undefined;
  primaryCover: CoverCandidate | null;
  alternateCovers: CoverCandidate[];
  coverScore: ScoredCovers | null;
  splitTitle: SplitTitle;
  description: string;
  validation: BundleValidation;
}

const relativize = (p: string | undefined, bundleDir: string): string | null => {
  if (!p) return null;
  // If the caller already put it in the bundle, return the basename; otherwise full path.
  const abs = path.isAbsolute(p) ? p : path.resolve(p);
  if (abs.startsWith(path.resolve(bundleDir))) {
    return path.relative(bundleDir, abs);
  }
  return path.basename(abs);
};

export const buildPublishManifest = (input: BuildManifestInput): PublishManifest => {
  const {
    runId,
    bundleDir,
    plan,
    videoPath,
    thumbnailPath,
    primaryCover,
    alternateCovers,
    coverScore,
    splitTitle,
    description,
    validation,
  } = input;

  const rawLineage = (plan.generationLineage ?? {}) as Record<string, unknown>;
  const asStr = (v: unknown): string | undefined =>
    typeof v === "string" && v.length > 0 ? v : undefined;

  const primaryScore = coverScore?.scores.find((s) => s.variantId === primaryCover?.variantId);

  return {
    runId,
    generatedAt: new Date().toISOString(),
    files: {
      video: relativize(videoPath, bundleDir),
      coverPrimary: relativize(primaryCover?.path, bundleDir),
      coverAlt: alternateCovers.map((c) => relativize(c.path, bundleDir) ?? c.path),
      thumbnail: relativize(thumbnailPath, bundleDir),
    },
    publish: {
      displayTitle: splitTitle.displayTitle,
      fullTitle: splitTitle.fullTitle,
      description,
      hashtags: splitTitle.hashtags,
    },
    scoring: {
      scoredByVision: coverScore?.scoredByVision ?? false,
      primary: primaryCover && primaryScore
        ? {variantId: primaryCover.variantId, totalScore: primaryScore.totalScore}
        : null,
      all: (coverScore?.scores ?? []).map((s) => ({
        variantId: s.variantId,
        totalScore: s.totalScore,
        titleReadability: s.titleReadability,
        subjectClarity: s.subjectClarity,
        visualImpact: s.visualImpact,
        elderlyFit: s.elderlyFit,
        issues: s.issues,
      })),
    },
    lineage: {
      topicTemplateId: asStr(rawLineage.topicTemplateId),
      hookVariantId: asStr(rawLineage.hookVariantId),
      ctaStrategyId: asStr(rawLineage.ctaStrategyId),
      characterArchetype: asStr(rawLineage.characterArchetype),
      presenterPresetId: asStr(rawLineage.presenterPresetId),
      voicePresetId: asStr(rawLineage.voicePresetId),
      visualStyleId: asStr(rawLineage.visualStyleId),
    },
    validation,
  };
};
