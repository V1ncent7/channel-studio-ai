import {mkdir, rm, writeFile} from "node:fs/promises";
import path from "node:path";
import {
  canGenerateAssetPack,
  generateAssetsForPlan,
  generateManifestBackgroundMusic,
  generateSceneAsset,
  regenerateSceneNarration,
  mergePlanWithAssets,
  mergeSceneWithAsset
} from "./assets";
import {resolveHighRiskAutonomously} from "./autonomous-resolver";
import {generateCharacterBible, buildSettingConsistencyClause} from "./character-workshop";
import {loadSeriesMemory, saveSeriesMemory, createSeriesMemory, recordEpisode, buildSeriesContinuityBrief} from "./series-memory";
import {buildSceneAssetSignature, buildSceneReview, getHighRiskSceneIds, rebuildDraftReviews} from "./consistency";
import {DEFAULT_ELDER_CONTENT_PRESET_ID, resolveElderContentPreset} from "./elder-content";
import {deriveScenePaddingConfig, resolveVoiceProfile} from "./voice-presets";
import {runIterativePlanAgent} from "./iterative-plan-agent";
import {generateMotionBriefs} from "./motion-brief";
import {createOpenAIClient, type GenerateVideoPlanOptions} from "./openai";
import {CONFIG} from "./config";
import {TRANSITION_GUARD_FRAMES} from "./captions";
import {publicDir, slugify} from "./paths";
import {DEFAULT_PRESENTER_PRESET_ID, resolvePresenterPreset} from "./presenter-presets";
import {assessGeneratedAssets} from "./quality-gate";
import {renderPlanToVideo} from "./render";
import {applyDraftReviewPolicy, hasMissingSceneAssets, reviewDomainText} from "./review-policy";
import {resolveVoicePresetId} from "./voice-preset-resolver";
import {resolveTopicAssetLibrary, resolveSceneTransition} from "./topic-asset-library";
import {resolveTopicTemplateId} from "./topic-templates";
import {createTraceWriter, type TraceWriter} from "./trace";
import {generateVisualDirectives} from "./visual-director";
import {
  AgentOrchestrator,
  createAgentContext,
  createDefaultPipeline,
  type AgentExecutionLog,
  type AgentState
} from "./agent-framework";
import {composeCoverImage} from "./cover-composer";
import {assessCoverReadability} from "./cover-image";
import {generateVideoDescription} from "./video-description";
import {generateCoverCandidates, type CoverCandidate} from "./publishing/cover-candidates";
import {scoreCoverCandidates, type ScoredCovers} from "./publishing/cover-scorer";
import {splitTitle, type SplitTitle} from "./publishing/title-splitter";
import type {AssetManifest, RenderFormat, VideoDraft, VideoPlan, VideoScene} from "../types";
import {hasDomain, resolveDomainProfile} from "../domains";

export type ProduceVideoOptions = {
  idea: string;
  format?: RenderFormat;
  outputPath?: string;
  disableAssets?: boolean;
  enableVideo?: boolean;
  videoSceneLimit?: number;
  artifactStem?: string;
  voicePresetId?: string;
  contentPresetId?: string;
  topicTemplateId?: string;
  presenterPresetId?: string;
  /** Channel Studio domain profile id (e.g. "senior-life", "family-cooking").
   *  Defaults to senior-life for backward compatibility with pre-repositioning
   *  callers. Used to scope topic templates, hook dictionary, CTA palette
   *  and the compliance gate. */
  domainId?: string;
  /** Optional series ID for cross-video continuity. When set, loads series memory and injects continuity context. */
  seriesId?: string;
  /** R1 fix: real `JobRecord.id` so SSE `job.compliance` events route correctly
   *  to the UI's `useJobProgress(runId)` listener. When omitted (CLI / test
   *  callers), the emit falls back to `artifactStem` to keep events routable. */
  jobId?: string;
  onProgress?: (message: string) => void | Promise<void>;
  trace?: TraceWriter;
} & GenerateVideoPlanOptions;

export type DraftVideoResult = {
  planPath: string;
  manifestPath?: string;
  enrichedPlanPath?: string;
  draftPath: string;
  videoPath?: string;
  coverImagePath?: string;
  /** Alternate cover variants (up to 2) for A/B or fallback use */
  coverAlternatePaths?: string[];
  /** Full scoring breakdown if vision-scored */
  coverScoring?: ScoredCovers;
  description?: string;
  /** Title decomposed into display / full / hashtags */
  splitTitle?: SplitTitle;
  usedAssets: boolean;
  tracePath: string;
  draft: VideoDraft;
};

export type ProduceVideoResult = DraftVideoResult & {
  videoPath: string;
};

export type ScenePatch = Partial<Pick<VideoScene, "title" | "summary" | "voiceover" | "imagePrompt">> & {
  bullets?: string[];
  /** Keep the current image/clip for this speech edit. False cancels a pending lock. */
  preserveVisuals?: boolean;
};

const emitProgress = async (
  onProgress: ProduceVideoOptions["onProgress"],
  message: string
): Promise<void> => {
  if (onProgress) {
    await onProgress(message);
  }
};

const getArtifactStem = (format: RenderFormat, artifactStem?: string): string => {
  return artifactStem?.trim() || format;
};

const getArtifactPaths = (stem: string) => {
  return {
    planPath: path.resolve("out", `${stem}-plan.json`),
    manifestPath: path.resolve("out", `${stem}-assets.json`),
    enrichedPlanPath: path.resolve("out", `${stem}-plan-with-assets.json`),
    draftPath: path.resolve("out", `${stem}-draft.json`)
  };
};

const getDraftAssetOutputDir = (stem: string, format: RenderFormat): string => {
  return path.join(publicDir, "generated", slugify(stem), format);
};

const createDraft = ({
  idea,
  format,
  provider,
  qualityMode,
  generateAssets,
  enableVideo,
  videoSceneLimit,
  voicePresetId,
  contentPresetId,
  topicTemplateId,
  presenterPresetId,
  assetOutputDir,
  plan,
  manifest,
  domain
}: {
  idea: string;
  format: RenderFormat;
  provider: "openai" | "ark";
  qualityMode: "fast" | "pro";
  generateAssets: boolean;
  enableVideo: boolean;
  videoSceneLimit: number;
  voicePresetId: string;
  contentPresetId: string;
  topicTemplateId: string;
  presenterPresetId: string;
  assetOutputDir?: string;
  plan: VideoPlan;
  manifest?: AssetManifest;
  domain?: import("../domains/types").DomainProfile;
}): VideoDraft => {
  return applyDraftReviewPolicy({
    idea,
    format,
    provider,
    qualityMode,
    generateAssets,
    enableVideo,
    videoSceneLimit,
    voicePresetId,
    contentPresetId,
    topicTemplateId,
    presenterPresetId,
    assetOutputDir,
    plan,
    manifest,
    domainId: domain?.id,
    sceneReviews: plan.scenes.map((scene, sceneIndex) =>
      buildSceneReview({
        scene,
        sceneIndex,
        contentPresetId,
        generateAssets,
        generatedAssetSignature: generateAssets ? buildSceneAssetSignature(scene) : undefined
      })
    ),
    keyNodeSceneIds: [],
    autoApprovalEligible: false,
    autoApprovalReason: "",
    platformFit: {
      score: 0,
      strengths: [],
      risks: [],
      recommendations: []
    }
  }, domain);
};

const persistDraftArtifacts = async (result: DraftVideoResult): Promise<void> => {
  await writeFile(result.planPath, `${JSON.stringify(result.draft.plan, null, 2)}\n`, "utf8");

  if (result.usedAssets && result.manifestPath && result.draft.manifest) {
    await writeFile(result.manifestPath, `${JSON.stringify(result.draft.manifest, null, 2)}\n`, "utf8");
  }

  if (result.usedAssets && result.enrichedPlanPath) {
    await writeFile(result.enrichedPlanPath, `${JSON.stringify(result.draft.plan, null, 2)}\n`, "utf8");
  }

  await writeFile(result.draftPath, `${JSON.stringify(result.draft, null, 2)}\n`, "utf8");
};

const normalizeText = (value: string | undefined, fallback: string): string => {
  const normalized = value?.replace(/\s+/g, " ").trim();
  return normalized && normalized.length > 0 ? normalized : fallback;
};

const normalizeBullets = (bullets: string[] | undefined, fallback: string[]): string[] => {
  if (!Array.isArray(bullets)) {
    return fallback;
  }

  const normalized = [...new Set(bullets.map((item) => item.replace(/\s+/g, " ").trim()).filter(Boolean))].slice(0, 4);
  return normalized.length >= 2 ? normalized : fallback;
};

const updateSceneFromPatch = (scene: VideoScene, patch: ScenePatch): VideoScene => {
  return {
    ...scene,
    title: normalizeText(patch.title, scene.title),
    summary: normalizeText(patch.summary, scene.summary),
    voiceover: normalizeText(patch.voiceover, scene.voiceover),
    imagePrompt: normalizeText(patch.imagePrompt, scene.imagePrompt),
    bullets: normalizeBullets(patch.bullets, scene.bullets)
  };
};

const getSceneById = (draft: VideoDraft, sceneId: string): {scene: VideoScene; sceneIndex: number} => {
  const sceneIndex = draft.plan.scenes.findIndex((scene) => scene.id === sceneId);
  if (sceneIndex < 0) {
    throw new Error(`Scene not found: ${sceneId}`);
  }

  return {
    scene: draft.plan.scenes[sceneIndex],
    sceneIndex
  };
};

const getStaleSceneTitles = (draft: VideoDraft): string[] => {
  const staleIds = new Set(
    draft.sceneReviews.filter((review) => review.assetSyncState === "stale").map((review) => review.sceneId)
  );
  return draft.plan.scenes.filter((scene) => staleIds.has(scene.id)).map((scene) => scene.title);
};


export const updateDraftScene = async (
  result: DraftVideoResult,
  sceneId: string,
  patch: ScenePatch,
  trace?: TraceWriter
): Promise<DraftVideoResult> => {
  const {scene, sceneIndex} = getSceneById(result.draft, sceneId);
  const updated = updateSceneFromPatch(scene, patch);
  const review = result.draft.sceneReviews.find(item => item.sceneId === sceneId);
  if (patch.preserveVisuals !== undefined && typeof patch.preserveVisuals !== "boolean") {
    throw new Error("preserveVisuals 必须为布尔值。");
  }
  if (patch.preserveVisuals ?? Boolean(review?.pendingNarration)) {
    if (!result.usedAssets || !result.draft.generateAssets || !scene.imageSrc || !review) {
      throw new Error("场景尚无可保留的画面。");
    }
    if (updated.summary !== scene.summary || updated.imagePrompt !== scene.imagePrompt ||
        updated.title !== scene.title || JSON.stringify(updated.bullets) !== JSON.stringify(scene.bullets)) {
      throw new Error("保留画面时仅可修改旁白，请先解除锁定再修改其他内容。");
    }
    const currentSignature = buildSceneAssetSignature(scene);
    if (!review.pendingNarration && (review.generatedAssetSignature !== currentSignature ||
        currentSignature === buildSceneAssetSignature(updated))) {
      throw new Error("仅可在已同步的场景修改旁白时保留画面。");
    }
    review.pendingNarration ??= {imageSrc: scene.imageSrc, videoSrc: scene.videoSrc};
  } else if (review) {
    delete review.pendingNarration;
  }
  result.draft.plan.scenes[sceneIndex] = updated;
  result.draft.sceneReviews = rebuildDraftReviews(result.draft);
  result.draft = applyDraftReviewPolicy(result.draft);
  await trace?.log("draft.scene.update", "Scene updated in review draft.", {
    sceneId,
    sceneIndex,
    patch
  });
  await persistDraftArtifacts(result);
  return result;
};

export const regenerateDraftSceneAssets = async (
  result: DraftVideoResult,
  sceneId: string,
  trace?: TraceWriter,
  skipBgm = false
): Promise<DraftVideoResult> => {
  if (!result.draft.generateAssets || !result.draft.assetOutputDir) {
    throw new Error("当前草稿没有素材层，无法逐场景再生成。");
  }

  const {scene, sceneIndex} = getSceneById(result.draft, sceneId);
  const lock = result.draft.sceneReviews.find(item => item.sceneId === sceneId)?.pendingNarration;
  const regenSettingAnchor = result.draft.characterBible
    ? buildSettingConsistencyClause(result.draft.characterBible)
    : undefined;
  const previous = result.draft.manifest?.assets.find(item => item.sceneId === sceneId);
  if (lock && (!previous || !lock.imageSrc || lock.imageSrc !== scene.imageSrc ||
      lock.videoSrc !== scene.videoSrc || lock.imageSrc !== previous.imageSrc || lock.videoSrc !== previous.videoSrc)) {
    throw new Error("保留的画面与素材清单不一致，请核对后重试。");
  }
  if (lock && reviewDomainText(result.draft)?.passed === false) {
    throw new Error("当前文案未通过领域合规检查，请修改后再配音。");
  }
  const options = {
    enableVideo: result.draft.enableVideo,
    videoSceneLimit: result.draft.videoSceneLimit,
    voicePresetId: result.draft.voicePresetId,
    contentPresetId: result.draft.contentPresetId,
    topicTemplateId: result.draft.topicTemplateId,
    outputDir: result.draft.assetOutputDir,
    trace,
    settingAnchor: regenSettingAnchor
  };
  const asset = lock && previous
    ? await regenerateSceneNarration(scene, sceneIndex, previous, options.outputDir, options)
    : await generateSceneAsset({
        plan: result.draft.plan,
        scene,
        sceneIndex,
        format: result.draft.format,
        client: process.env.OPENAI_API_KEY ? createOpenAIClient() : null,
        outputDir: options.outputDir,
        options
      });
  const padding = deriveScenePaddingConfig(resolveVoiceProfile(result.draft.voicePresetId));
  const merged = mergeSceneWithAsset(scene, asset, padding);
  const lastCue = asset.subtitleSegments?.at(-1);
  if (lastCue) {
    // SceneCard reserves transition frames and rounds the cue up to a whole frame.
    const fps = result.draft.plan.fps;
    const requiredFrames = Math.ceil((lastCue.endMs / 1000) * fps) + TRANSITION_GUARD_FRAMES;
    merged.durationInSeconds = Math.max(merged.durationInSeconds, requiredFrames / fps);
  }

  // Stage the change until all asynchronous work succeeds. Another edit can arrive meanwhile.
  const plan = result.draft.plan;
  let bgmSrc: string | undefined;
  try {
    if (!skipBgm) {
      bgmSrc = await generateManifestBackgroundMusic({
        plan: {...plan, scenes: plan.scenes.map((s, i) => i === sceneIndex ? merged : s)},
        outputDir: options.outputDir,
        trace
      });
    }
    if (result.draft.plan.scenes[sceneIndex] !== scene) {
      throw new Error("生成期间场景发生了变化，请重新检查修改。");
    }
  } catch (error) {
    if (lock) await rm(path.resolve(publicDir, asset.audioSrc), {force: true}).catch(() => undefined);
    throw error;
  }

  const manifest = result.draft.manifest ?? {
    format: result.draft.format,
    generatedAt: new Date().toISOString(),
    assets: []
  };
  const existingIndex = manifest.assets.findIndex((item) => item.sceneId === sceneId);
  if (existingIndex >= 0) {
    manifest.assets[existingIndex] = asset;
  } else {
    manifest.assets.push(asset);
  }
  manifest.generatedAt = new Date().toISOString();
  result.draft.plan.scenes[sceneIndex] = merged;
  if (!skipBgm) {
    manifest.bgmSrc = bgmSrc;
    result.draft.plan = {...result.draft.plan, bgmSrc};
  }
  result.draft.manifest = manifest;

  const review = result.draft.sceneReviews.find((item) => item.sceneId === sceneId);
  if (review) {
    review.generatedAssetSignature = buildSceneAssetSignature(result.draft.plan.scenes[sceneIndex]);
  }
  result.draft.sceneReviews = rebuildDraftReviews(result.draft);
  result.draft = applyDraftReviewPolicy(result.draft);

  await trace?.log("draft.scene.regenerated", "Scene assets regenerated.", {
    sceneId,
    preservedVisuals: Boolean(lock),
    sceneIndex
  });
  await persistDraftArtifacts(result);
  return result;
};

export const renderVideoDraft = async (
  result: DraftVideoResult,
  outputPath: string,
  trace?: TraceWriter
): Promise<ProduceVideoResult> => {
  if (reviewDomainText(result.draft)?.passed === false) {
    throw new Error("当前文案未通过领域合规检查，请修改后再渲染。");
  }
  if (result.usedAssets) {
    const staleIds = result.draft.sceneReviews
      .filter((r) => r.assetSyncState === "stale")
      .map((r) => r.sceneId);
    if (staleIds.length > 0 && result.draft.assetOutputDir) {
      const concurrency = CONFIG.assetConcurrency;
      for (let i = 0; i < staleIds.length; i += concurrency) {
        const batch = staleIds.slice(i, i + concurrency);
        const outcomes = await Promise.allSettled(
          batch.map((sceneId) => regenerateDraftSceneAssets(result, sceneId, trace, true))
        );
        const failed = outcomes.find((outcome) => outcome.status === "rejected");
        if (failed?.status === "rejected") throw failed.reason;
      }
    }

    if (hasMissingSceneAssets(result.draft)) {
      throw new Error("有场景缺少素材或生成记录，请先重新生成。");
    }
    const staleTitles = getStaleSceneTitles(result.draft);
    if (staleTitles.length > 0) {
      throw new Error(`以下场景的素材尚未同步：${staleTitles.join("、")}`);
    }

    if (result.draft.assetOutputDir && result.draft.manifest) {
      result.draft.manifest.bgmSrc = await generateManifestBackgroundMusic({
        plan: result.draft.plan,
        outputDir: result.draft.assetOutputDir,
        trace
      });
      result.draft.plan = {
        ...result.draft.plan,
        bgmSrc: result.draft.manifest.bgmSrc
      };
      await persistDraftArtifacts(result);
    }
  }

  const videoPath = await renderPlanToVideo(result.draft.plan, result.draft.format, outputPath, trace);
  result.videoPath = videoPath;
  await trace?.log("draft.rendered", "Draft rendered to final video.", {
    videoPath
  });

  // Split plan.title into publish-layer fields first (used by cover overlays).
  const plan = result.draft.plan;
  const stem = path.basename(outputPath, path.extname(outputPath));
  const split = splitTitle(plan.title);
  result.splitTitle = split;
  await trace?.log("publishing.title-split", "Title split into publish fields.", {
    displayTitle: split.displayTitle,
    fullTitle: split.fullTitle,
    hashtags: split.hashtags,
  });

  // Generate 3 cover candidates + description in parallel (non-fatal).
  const coverOutputDir = path.resolve("out");
  const [candidatesResult, descriptionResult] = await Promise.allSettled([
    generateCoverCandidates({
      plan,
      displayTitle: split.displayTitle,
      outputDir: coverOutputDir,
      stem,
      trace,
    }),
    generateVideoDescription({plan, trace}),
  ]);

  let candidates: CoverCandidate[] = [];
  if (candidatesResult.status === "fulfilled") {
    candidates = candidatesResult.value;
  } else {
    await trace?.log("cover-candidates.error", "Cover candidate generation failed.", {
      error: candidatesResult.reason instanceof Error ? candidatesResult.reason.message : String(candidatesResult.reason),
    });
  }

  // Score candidates via vision LLM (falls back to pick-first on no key).
  if (candidates.length > 0) {
    const scored = await scoreCoverCandidates({
      candidates,
      displayTitle: split.displayTitle,
      trace,
    });
    result.coverScoring = scored;
    if (scored.primary) {
      result.coverImagePath = scored.primary.path;
      result.coverAlternatePaths = scored.alternates.map((c) => c.path);
      await trace?.log("cover.primary-selected", "Primary cover picked.", {
        variantId: scored.primary.variantId,
        scoredByVision: scored.scoredByVision,
        path: scored.primary.path,
      });
    }

    // Legacy readability check kept for env-gated auditing on the primary.
    if (result.coverImagePath) {
      const coverReport = await assessCoverReadability({
        coverImagePath: result.coverImagePath,
        plan,
        trace,
      });
      if (coverReport) {
        result.draft.coverReadabilityReport = coverReport;
        if (!coverReport.pass) {
          await trace?.log("cover.readability-warning", "Cover may be hard to read at thumbnail size.", {
            score: coverReport.overallScore,
            issues: coverReport.issues,
          });
        }
      }
    }
  } else {
    // Fallback: original single-cover flow if no candidates produced (e.g. no scene images).
    const coverOutputPath = path.resolve("out", `${stem}-cover.png`);
    const firstSceneImage = plan.scenes.find((s) => s.imageSrc)?.imageSrc;
    if (firstSceneImage) {
      const legacyCover = await composeCoverImage({
        sourceImagePath: firstSceneImage,
        outputPath: coverOutputPath,
        title: plan.title,
        subtitle: plan.subtitle,
      });
      if (legacyCover) {
        result.coverImagePath = legacyCover;
        await trace?.log("cover.legacy-fallback", "Used legacy single-cover flow.", {coverPath: legacyCover});
      }
    }
  }

  if (descriptionResult.status === "fulfilled" && descriptionResult.value) {
    result.description = descriptionResult.value;
    await trace?.log("description.generated", "Video description generated.", {description: descriptionResult.value});
  }

  await persistDraftArtifacts(result);

  return {
    ...result,
    videoPath
  };
};

/**
 * Takes a plan-only DraftVideoResult and generates image/audio/video assets for it.
 * Called after the user reviews and approves the script plan.
 */
export const generateAssetsForDraft = async (
  result: DraftVideoResult,
  options: {
    onProgress?: (message: string) => void | Promise<void>;
  } = {},
  trace?: TraceWriter
): Promise<DraftVideoResult> => {
  const {draft} = result;

  if (draft.sceneReviews.some(review => review.pendingNarration)) {
    throw new Error("有待更新旁白的锁定画面，请先完成逐场景更新或解除锁定。");
  }
  if (!canGenerateAssetPack()) {
    throw new Error("素材服务未配置（缺少图片或语音 API Key），无法生成素材。");
  }

  // Derive artifact stem from planPath: out/<stem>-plan.json → <stem>
  const stem = path.basename(result.planPath, "-plan.json");
  const format = draft.format;
  const artifactPaths = getArtifactPaths(stem);
  const assetOutputDir = getDraftAssetOutputDir(stem, format);

  // Rebuild visual directive prompts from stored directives on the draft
  const visualDirectivePrompts = new Map<string, string>();
  for (const directive of draft.visualDirectives ?? []) {
    if (directive.composedPrompt && directive.composedPrompt.length > 30) {
      visualDirectivePrompts.set(directive.sceneId, directive.composedPrompt);
    }
  }

  // Build setting anchor from stored character bible
  const draftSettingAnchor = draft.characterBible
    ? buildSettingConsistencyClause(draft.characterBible)
    : undefined;

  await emitProgress(options.onProgress, "正在生成图片、配音和可选视频镜头...");
  const manifest = await generateAssetsForPlan(draft.plan, format, {
    enableVideo: draft.enableVideo,
    videoSceneLimit: draft.videoSceneLimit,
    voicePresetId: draft.voicePresetId,
    contentPresetId: draft.contentPresetId,
    topicTemplateId: draft.topicTemplateId,
    outputDir: assetOutputDir,
    trace,
    visualDirectivePrompts,
    settingAnchor: draftSettingAnchor
  });

  const enrichedPlan = mergePlanWithAssets(
    draft.plan,
    manifest,
    deriveScenePaddingConfig(resolveVoiceProfile(draft.voicePresetId))
  );

  const assetQualityReport = await assessGeneratedAssets({
    plan: enrichedPlan,
    manifest,
    characterBible: draft.characterBible,
    provider: draft.provider,
    publicDir,
    trace
  });

  const updatedDraft = createDraft({
    idea: draft.idea,
    format,
    provider: draft.provider,
    qualityMode: draft.qualityMode,
    generateAssets: true,
    enableVideo: draft.enableVideo,
    videoSceneLimit: draft.videoSceneLimit,
    voicePresetId: draft.voicePresetId,
    contentPresetId: draft.contentPresetId,
    topicTemplateId: draft.topicTemplateId,
    presenterPresetId: draft.presenterPresetId,
    assetOutputDir,
    plan: enrichedPlan,
    manifest,
    domain: draft.domainId && hasDomain(draft.domainId) ? resolveDomainProfile(draft.domainId) : undefined
  });
  if (draft.domainId) updatedDraft.domainId = draft.domainId;

  updatedDraft.characterBible = draft.characterBible;
  updatedDraft.visualDirectives = draft.visualDirectives;
  updatedDraft.narrativeReport = draft.narrativeReport;
  updatedDraft.motionBriefs = draft.motionBriefs;
  updatedDraft.planIterations = draft.planIterations;
  updatedDraft.hookVariants = draft.hookVariants;
  updatedDraft.assetQualityReport = assetQualityReport ?? undefined;
  updatedDraft.agentExecutionLog = draft.agentExecutionLog;

  await emitProgress(options.onProgress, "素材已生成，正在进行自主风险评估...");
  const resolvedDraft = await resolveHighRiskAutonomously(updatedDraft, {
    format,
    outputDir: assetOutputDir,
    options: {
      enableVideo: draft.enableVideo,
      videoSceneLimit: draft.videoSceneLimit,
      voicePresetId: draft.voicePresetId,
      contentPresetId: draft.contentPresetId,
      topicTemplateId: draft.topicTemplateId,
      outputDir: assetOutputDir,
      trace
    },
    trace,
    onProgress: options.onProgress ? (msg: string) => emitProgress(options.onProgress, msg) : undefined
  });

  const updatedResult: DraftVideoResult = {
    ...result,
    manifestPath: artifactPaths.manifestPath,
    enrichedPlanPath: artifactPaths.enrichedPlanPath,
    usedAssets: true,
    draft: resolvedDraft
  };

  await persistDraftArtifacts(updatedResult);
  await trace?.log("draft.assets.complete", "Asset generation for approved plan completed.", {
    sceneCount: resolvedDraft.plan.scenes.length,
    autoApproved: resolvedDraft.autoApprovalEligible
  });

  return updatedResult;
};

// ── Agent Framework V2 Pipeline ────────────────────────────

/**
 * Build a DraftVideoResult from orchestrator output (AgentState).
 * Maps the unified AgentState back to the existing DraftVideoResult format.
 */
const buildDraftResultFromState = (
  ctx: {
    idea: string;
    format: RenderFormat;
    provider: "openai" | "ark";
    qualityMode: "fast" | "pro";
    generateAssets: boolean;
    enableVideo: boolean;
    videoSceneLimit: number;
    voicePresetId: string;
    contentPresetId: string;
    topicTemplateId: string;
    presenterPresetId: string;
    assetOutputDir?: string;
  },
  state: AgentState,
  artifactPaths: ReturnType<typeof getArtifactPaths>,
  tracePath: string,
  executionLog: AgentExecutionLog
): DraftVideoResult => {
  if (!state.plan) {
    // Fix #2: The iterative-plan agent is the root of the pipeline. If it
    // failed, every downstream agent also fails and we end up here with no
    // plan. Previously this threw a generic "Ark 欠费 / OPENAI not configured"
    // blurb that buried the real cause (usually a 180s HTTP timeout).
    //
    // Now: look up the FIRST failed agent's error in the execution log and
    // classify it into a human-readable category.
    const firstFailed = executionLog.entries.find((e) => !e.skipped && e.error);
    const rawErr = firstFailed?.error ?? "未捕获的 LLM 调用错误";
    const agentName = firstFailed?.agentName ?? "脚本管线";

    const classifyScriptError = (err: string): string => {
      const s = err.toLowerCase();
      if (s.includes("aborted") && s.includes("timeout")) {
        return `**脚本生成超时**（${agentName} 单次 LLM 调用超过 180s 被终止）\n建议：\n  · 重试（多数是 Ark 临时网络抖动）\n  · 或在主题输入框右侧「高级选项」切换到 Fast 模式\n  · 或 .env 里改 VIDEO_HTTP_TIMEOUT_MS=300000 提高单次上限`;
      }
      if (s.includes("401") || s.includes("403") || s.includes("invalid api key") || s.includes("unauthorized")) {
        return `**LLM 鉴权失败**（${agentName}）：${err}\n建议：检查 ARK_API_KEY / OPENAI_API_KEY 是否过期或欠费`;
      }
      if (s.includes("429") || s.includes("rate limit")) {
        return `**LLM 触发限流**（${agentName}）：${err}\n建议：稍后重试，或切换到 Fast 模式减少 LLM 调用次数`;
      }
      if (s.includes("econnrefused") || s.includes("enotfound") || s.includes("fetch failed") || s.includes("network")) {
        return `**网络无法连接 LLM 提供方**（${agentName}）：${err}\n建议：检查本机网络 / 代理；Ark 域名为 ark.cn-beijing.volces.com`;
      }
      if (s.includes("json") && (s.includes("parse") || s.includes("invalid"))) {
        return `**LLM 返回无法解析的 JSON**（${agentName}）：${err.slice(0, 200)}\n建议：重试一次通常能过；持续失败请贴 trace.json`;
      }
      return `**${agentName} 失败**：${err.slice(0, 400)}\n建议：查看 out/traces/*.trace.json 的 orchestrator.agent.error 事件获取完整上下文`;
    };

    throw new Error(
      `脚本生成失败：\n${classifyScriptError(rawErr)}`
    );
  }
  const plan = state.plan;
  const usedAssets = ctx.generateAssets && !!state.manifest;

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
    sceneReviews: state.sceneReviews ?? plan.scenes.map((scene, sceneIndex) =>
      buildSceneReview({
        scene,
        sceneIndex,
        contentPresetId: ctx.contentPresetId,
        generateAssets: ctx.generateAssets,
        generatedAssetSignature: ctx.generateAssets ? buildSceneAssetSignature(scene) : undefined
      })
    ),
    keyNodeSceneIds: [],
    autoApprovalEligible: state.autoApprovalEligible ?? false,
    autoApprovalReason: state.autoApprovalReason ?? "",
    platformFit: state.platformFit ?? {score: 0, strengths: [], risks: [], recommendations: []},
    // Agent framework data
    characterBible: state.characterBible,
    visualDirectives: state.visualDirectives,
    narrativeReport: state.narrativeReport,
    motionBriefs: state.motionBriefs,
    planIterations: state.planIterations,
    assetQualityReport: state.assetQualityReport,
    agentExecutionLog: executionLog
  };

  // Apply review policy if not already applied by resolver
  const finalDraft = state.autoApprovalEligible !== undefined
    ? draft
    : applyDraftReviewPolicy(draft);

  return {
    planPath: artifactPaths.planPath,
    manifestPath: usedAssets ? artifactPaths.manifestPath : undefined,
    enrichedPlanPath: usedAssets ? artifactPaths.enrichedPlanPath : undefined,
    draftPath: artifactPaths.draftPath,
    usedAssets,
    tracePath,
    draft: finalDraft
  };
};

/**
 * Prepare a video draft (plan + assets) using the Agent Framework orchestrator.
 * Replaces the hardcoded sequential pipeline (deleted in Phase 3 cleanup) with
 * dependency-resolved parallel execution. Previously named `prepareVideoDraftV2`.
 */
export const prepareVideoDraft = async (options: ProduceVideoOptions): Promise<DraftVideoResult> => {
  const format = options.format ?? "portrait";
  const stem = getArtifactStem(format, options.artifactStem);
  const trace = options.trace ?? await createTraceWriter(stem);
  const canUseAssets = !(options.disableAssets ?? false) && canGenerateAssetPack();
  const assetOutputDir = canUseAssets
    ? getDraftAssetOutputDir(stem, format)
    : undefined;

  await mkdir(path.resolve("out"), {recursive: true});

  const ctx = await createAgentContext({
    ...options,
    format,
    disableAssets: options.disableAssets,
    domainId: options.domainId,
    assetOutputDir,
    trace
  });

  await trace.log("draft-v2.start", "Starting V2 agent framework pipeline.", {
    idea: options.idea,
    format,
    generateAssets: ctx.generateAssets
  });

  const registry = createDefaultPipeline();
  const orchestrator = new AgentOrchestrator(registry);
  const {state, executionLog} = await orchestrator.run(ctx);

  const artifactPaths = getArtifactPaths(stem);
  const result = buildDraftResultFromState(
    ctx,
    state,
    artifactPaths,
    trace.filePath,
    executionLog
  );

  // Enrich plan with brand identity, visual style, topic transitions, and motion brief Ken Burns presets
  const plan = result.draft.plan;

  // Visual style enrichment
  if (options.visualStyle && !plan.visualStyle) {
    plan.visualStyle = options.visualStyle;
  }
  if (plan.visualStyle === "ink-painting") {
    if (!plan.brandIdentity) {
      plan.brandIdentity = {
        brandName: "古韵养生",
        seriesName: "四季中式养生"
      };
    }
    if (!plan.persistentTitle) {
      plan.persistentTitle = plan.hook || plan.title;
    }
    plan.fontPreset = "classical";
  } else if (!plan.brandIdentity) {
    plan.brandIdentity = {
      brandName: "银龄健康",
      seriesName: plan.title.replace(/[：:].*/g, "").slice(0, 8)
    };
  }

  // Domain-driven disclaimer enforcement. Previously the LLM freely wrote
  // `plan.healthDisclaimer` (trained to add medical disclaimers on any
  // elder-adjacent topic), which leaked "如有不适请及时就医" onto
  // retirement-life / family-cooking videos. Now the domain's compliance
  // profile is authoritative:
  //   disclaimerRequired: true  → force-set to disclaimerText
  //   disclaimerRequired: false → strip any LLM-inserted disclaimer
  const compliance = ctx.domain.complianceProfile;
  if (compliance.disclaimerRequired && compliance.disclaimerText) {
    plan.healthDisclaimer = compliance.disclaimerText;
  } else if (!compliance.disclaimerRequired) {
    // Drop whatever the LLM wrote — the domain explicitly opts out.
    plan.healthDisclaimer = undefined;
  }

  const topicLib = resolveTopicAssetLibrary(ctx.contentPresetId);
  if (!plan.defaultTransition) {
    plan.defaultTransition = resolveSceneTransition(topicLib, 0);
  }
  const briefs = generateMotionBriefs(plan);
  for (let i = 0; i < plan.scenes.length; i++) {
    if (!plan.scenes[i].transition) {
      plan.scenes[i] = {...plan.scenes[i], transition: resolveSceneTransition(topicLib, i)};
    }
    const brief = briefs.find((b) => b.sceneId === plan.scenes[i].id);
    if (brief && plan.scenes[i].kenBurnsPresetIndex == null) {
      plan.scenes[i] = {...plan.scenes[i], kenBurnsPresetIndex: brief.kenBurnsPresetIndex};
    }
  }

  // ── Channel Studio: domain compliance gate ─────────────────────
  // Stamp the active domain id up-front so every downstream mutator
  // (scene edit / autonomous resolver) can look up presenter-overlay /
  // disclaimer policy even without receiving the DomainProfile explicitly.
  result.draft.domainId = ctx.domain.id;

  // Run the active domain's ComplianceProfile over every user-visible text
  // field on the plan. Apply soften rewrites in place; keep block-severity
  // flags on the draft so the UI audit drawer can surface them before the
  // operator approves.
  {
    const {validatePlan, applyRewrites} = await import("./compliance/engine");
    const {aggregateComplianceDeltas} = await import("./compliance/delta-aggregator");

    // §3.3.1 — CRITICAL ordering: deepClone BEFORE validatePlan so that
    // soften deltas carry the raw LLM text as originalFullText, not the
    // already-rewritten text. If the clone happens after validatePlan the
    // audit drawer will show "before === after" for every soften hit —
    // making the diff meaningless to the operator.
    const planBeforeRewrite = structuredClone(plan);

    const report = validatePlan(plan, ctx.domain.complianceProfile, ctx.domain.id);
    if (Object.keys(report.rewrites).length > 0) {
      const rewritten = applyRewrites(plan, report);
      // Mutate in place so the rest of this function picks up the softened copy
      Object.assign(plan, rewritten);
    }
    // A late compliance rewrite may have changed narration after asset generation.
    result.draft.sceneReviews = rebuildDraftReviews(result.draft);
    result.draft = applyDraftReviewPolicy({...result.draft, domainCompliance: report}, ctx.domain);
    // Retain the original soften flags for the audit drawer.
    result.draft.domainCompliance = report;
    await trace.log("compliance.domain.validated", "Domain compliance gate complete.", {
      domainId: ctx.domain.id,
      profileId: ctx.domain.complianceProfile.id,
      blockingCount: report.blockingCount,
      softenCount: report.softenCount,
      warnCount: report.warnCount,
      passed: report.passed
    });

    // Cross-domain vocabulary-leak scan. Catches the "retirement-life plan
    // mentions 分格药盒" class of bug even when the compliance profile
    // didn't fire — this is a stability backstop, not a hard gate.
    const {scanDomainDrift} = await import("./compliance/domain-drift");
    const {listDomains} = await import("../domains");
    // Drift scans the post-soften plan (so "已改写" words don't fire drift
    // warnings), but originalFullText in each delta still comes from planBeforeRewrite.
    const driftReport = scanDomainDrift(plan, ctx.domain, listDomains());
    result.draft.domainDrift = driftReport;
    if (driftReport.totalHits > 0) {
      await trace.log("compliance.domain.drift", "Cross-domain vocabulary leak detected.", {
        domainId: ctx.domain.id,
        totalHits: driftReport.totalHits,
        topOffenders: driftReport.warnings.slice(0, 5)
      });
    }

    // Aggregate flags + drift into UI-consumable delta list.
    const deltas = aggregateComplianceDeltas(report, driftReport, planBeforeRewrite);
    result.draft.complianceDeltas = deltas;

    // Emit SSE event so the UI audit drawer can update immediately without
    // waiting for a job.snapshot round-trip on the next reconnect. Prefer
    // the real JobRecord.id (passed by ui-server pipeline.ts:runJob); fall
    // back to artifactStem for CLI / test callers without a job context.
    const {bus} = await import("./event-bus");
    const jobId = options.jobId ?? options.artifactStem ?? stem;
    bus.emit({
      type: "job.compliance",
      jobId,
      payload: {
        softenCount: report.softenCount,
        blockCount: report.blockingCount,
        warnCount: report.warnCount,
        driftCount: driftReport.totalHits,
        deltas
      }
    });
  }

  if (!canUseAssets) {
    await emitProgress(
      options.onProgress,
      options.disableAssets
        ? "已按配置跳过素材生成，正在准备文本复核草稿。"
        : "素材服务未完全配置，已生成可复核脚本文案。"
    );
  }

  await persistDraftArtifacts(result);
  await trace.log("draft-v2.complete", "V2 draft preparation completed.", {
    draftPath: result.draftPath,
    autoApproved: result.draft.autoApprovalEligible,
    agentLayers: executionLog.totalLayers,
    agentDurationMs: executionLog.totalDurationMs
  });

  return result;
};

// ── Main entry points ──────────────────────────────────────

export const produceVideo = async (options: ProduceVideoOptions): Promise<ProduceVideoResult> => {
  const format = options.format ?? "portrait";
  const stem = getArtifactStem(format, options.artifactStem);
  const trace = options.trace ?? (await createTraceWriter(stem));

  const draftResult = await prepareVideoDraft({...options, format, artifactStem: stem, trace});

  await emitProgress(
    options.onProgress,
    draftResult.usedAssets ? "素材复核草稿已完成，正在渲染最终成片..." : "草稿已完成，正在渲染视频..."
  );

  const outputPath =
    options.outputPath ?? path.resolve("out", `${stem}.mp4`);
  const result = await renderVideoDraft(draftResult, outputPath, trace);
  await emitProgress(options.onProgress, "商业化成片已输出。");
  return result;
};
