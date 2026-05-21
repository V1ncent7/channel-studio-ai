/**
 * Cover Candidate Generator — produce 3 cover variants from existing
 * scene assets, giving the scorer a real A/B set to pick from.
 *
 * Design choice: reuse already-generated scene images (no new image-gen
 * API calls). The 3 variants come from:
 *   - variant A (opener)   : scene 0 image (character / hook visual)
 *   - variant B (problem)  : mid-scene image (symptom / pain point)
 *   - variant C (resolution): late-scene image (outcome / family scene)
 *
 * This yields 3 distinct cover compositions without additional LLM or
 * image-API cost. If fewer scene images exist, we fall back to whatever
 * is available and still produce as many candidates as we can (1–3).
 */
import path from "node:path";
import {existsSync} from "node:fs";
import {composeCoverImage} from "../cover-composer";
import type {VideoPlan} from "../../types";
import type {TraceWriter} from "../trace";

export type CoverVariantId = "opener" | "problem" | "resolution";

export interface CoverCandidate {
  variantId: CoverVariantId;
  /** path to the composed cover image */
  path: string;
  /** which scene this candidate was built from */
  sceneIdx: number;
  /** the title text overlaid (== displayTitle for all variants) */
  title: string;
  /** subtitle overlay (may differ per variant) */
  subtitle: string;
}

interface PickedScene {
  variantId: CoverVariantId;
  sceneIdx: number;
  imageSrc: string;
  subtitle: string;
}

/**
 * Pick up to 3 scene-based sources for candidate covers. Deduplicates so
 * we don't produce 3 identical composites when the plan only has a few
 * image-bearing scenes.
 */
export const pickCandidateScenes = (plan: VideoPlan): PickedScene[] => {
  const scenes = plan.scenes ?? [];
  const withImage = scenes
    .map((s, idx) => ({s, idx}))
    .filter(({s}) => typeof s.imageSrc === "string" && s.imageSrc.length > 0);
  if (withImage.length === 0) return [];

  const opener = withImage[0];
  const problem = withImage[Math.floor(withImage.length / 2)] ?? opener;
  const resolution = withImage[withImage.length - 1] ?? opener;

  const picks: Array<{variantId: CoverVariantId; picked: {s: VideoPlan["scenes"][number]; idx: number}; subtitle: string}> = [
    {
      variantId: "opener",
      picked: opener,
      subtitle: plan.subtitle || (plan.hook ?? "").slice(0, 16),
    },
    {
      variantId: "problem",
      picked: problem,
      subtitle: scenes[problem.idx]?.summary?.slice(0, 16) || plan.hook?.slice(0, 16) || "",
    },
    {
      variantId: "resolution",
      picked: resolution,
      subtitle: scenes[resolution.idx]?.summary?.slice(0, 16) || plan.callToAction?.slice(0, 16) || "",
    },
  ];

  // Dedupe by scene index — keep first occurrence
  const seenIdx = new Set<number>();
  const results: PickedScene[] = [];
  for (const p of picks) {
    if (seenIdx.has(p.picked.idx)) continue;
    seenIdx.add(p.picked.idx);
    results.push({
      variantId: p.variantId,
      sceneIdx: p.picked.idx,
      imageSrc: p.picked.s.imageSrc as string,
      subtitle: p.subtitle,
    });
  }
  return results;
};

export interface GenerateCoverCandidatesInput {
  plan: VideoPlan;
  displayTitle: string;
  outputDir: string;
  /** stem for file naming, e.g. "portrait-example" */
  stem: string;
  trace?: TraceWriter;
}

export const generateCoverCandidates = async (
  input: GenerateCoverCandidatesInput
): Promise<CoverCandidate[]> => {
  const {plan, displayTitle, outputDir, stem, trace} = input;
  const picks = pickCandidateScenes(plan);
  if (picks.length === 0) {
    await trace?.log("cover-candidates.no-images", "No scene images available for cover composition.", {});
    return [];
  }

  const candidates: CoverCandidate[] = [];
  for (const pick of picks) {
    const coverPath = path.join(outputDir, `${stem}-cover-${pick.variantId}.png`);
    const result = await composeCoverImage({
      sourceImagePath: pick.imageSrc,
      outputPath: coverPath,
      title: displayTitle,
      subtitle: pick.subtitle,
    });
    if (result && existsSync(result)) {
      candidates.push({
        variantId: pick.variantId,
        path: result,
        sceneIdx: pick.sceneIdx,
        title: displayTitle,
        subtitle: pick.subtitle,
      });
      await trace?.log("cover-candidates.composed", `Cover variant "${pick.variantId}" composed.`, {
        variantId: pick.variantId,
        sceneIdx: pick.sceneIdx,
        path: result,
      });
    } else {
      await trace?.log("cover-candidates.failed", `Cover variant "${pick.variantId}" composition failed.`, {
        variantId: pick.variantId,
        sceneIdx: pick.sceneIdx,
      });
    }
  }

  return candidates;
};
