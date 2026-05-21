/**
 * Adapter: Autonomous Resolver → Agent interface.
 * Wraps resolveHighRiskAutonomously() without modifying the original.
 *
 * This adapter is unique: it needs to build a full VideoDraft from state
 * before calling the resolver, then extract the updated fields back.
 */

import {resolveHighRiskAutonomously} from "../../autonomous-resolver";
import {buildSceneAssetSignature, buildSceneReview, rebuildDraftReviews} from "../../consistency";
import {applyDraftReviewPolicy} from "../../review-policy";
import type {VideoDraft} from "../../../types";
import type {Agent, AgentContext, AgentState} from "../types";

type ResolverOutput = {
  sceneReviews: VideoDraft["sceneReviews"];
  autoApprovalEligible: boolean;
  autoApprovalReason: string;
  platformFit: VideoDraft["platformFit"];
  plan: VideoDraft["plan"];
  manifest: VideoDraft["manifest"];
};

/**
 * Build a temporary VideoDraft from AgentState for the resolver.
 */
const buildDraftFromState = (ctx: AgentContext, state: AgentState): VideoDraft => {
  const plan = state.plan!;
  const draft: VideoDraft = {
    idea: ctx.idea,
    format: ctx.format,
    provider: ctx.provider,
    qualityMode: ctx.qualityMode,
    generateAssets: ctx.generateAssets,
    enableVideo: ctx.enableVideo,
    videoSceneLimit: ctx.videoSceneLimit,
    voicePresetId: ctx.voicePresetId,
    contentPresetId: ctx.contentPresetId,
    topicTemplateId: ctx.topicTemplateId,
    presenterPresetId: ctx.presenterPresetId,
    assetOutputDir: ctx.assetOutputDir,
    plan,
    manifest: state.manifest,
    sceneReviews: plan.scenes.map((scene, sceneIndex) =>
      buildSceneReview({
        scene,
        sceneIndex,
        contentPresetId: ctx.contentPresetId,
        generateAssets: ctx.generateAssets,
        generatedAssetSignature: ctx.generateAssets ? buildSceneAssetSignature(scene) : undefined
      })
    ),
    keyNodeSceneIds: [],
    autoApprovalEligible: false,
    autoApprovalReason: "",
    platformFit: {score: 0, strengths: [], risks: [], recommendations: []}
  };

  // Apply review policy to compute initial scores
  return applyDraftReviewPolicy(draft);
};

export const autonomousResolverAgent: Agent<ResolverOutput> = {
  id: "autonomous-resolver",
  name: "自治修复器",
  description: "3轮迭代式高风险场景自动修复",
  dependencies: ["quality-gate"],

  shouldRun(ctx) {
    return ctx.generateAssets;
  },

  async execute(ctx, state) {
    let draft = buildDraftFromState(ctx, state);

    // Promote quality-gate weak scenes to "stale" so the resolver picks them up
    if (state.assetQualityReport?.weakSceneIds.length) {
      const weakIds = new Set(state.assetQualityReport.weakSceneIds);
      draft = {
        ...draft,
        sceneReviews: draft.sceneReviews.map((review) =>
          weakIds.has(review.sceneId)
            ? {...review, assetSyncState: "stale" as const}
            : review
        )
      };
    }

    const resolvedDraft = await resolveHighRiskAutonomously(draft, {
      format: ctx.format,
      outputDir: ctx.assetOutputDir!,
      options: {
        enableVideo: ctx.enableVideo,
        videoSceneLimit: ctx.videoSceneLimit,
        voicePresetId: ctx.voicePresetId,
        contentPresetId: ctx.contentPresetId,
        topicTemplateId: ctx.topicTemplateId,
        outputDir: ctx.assetOutputDir,
        trace: ctx.trace
      },
      trace: ctx.trace,
      onProgress: ctx.onProgress
    });

    return {
      sceneReviews: resolvedDraft.sceneReviews,
      autoApprovalEligible: resolvedDraft.autoApprovalEligible,
      autoApprovalReason: resolvedDraft.autoApprovalReason,
      platformFit: resolvedDraft.platformFit,
      plan: resolvedDraft.plan,
      manifest: resolvedDraft.manifest
    };
  },

  applyToState(state, output) {
    return {
      ...state,
      plan: output.plan,
      manifest: output.manifest,
      sceneReviews: output.sceneReviews,
      autoApprovalEligible: output.autoApprovalEligible,
      autoApprovalReason: output.autoApprovalReason,
      platformFit: output.platformFit
    };
  }
};
