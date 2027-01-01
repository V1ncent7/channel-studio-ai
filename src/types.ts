import type {TraceWriter} from "./lib/trace";
import type {GenerationLineage, SceneLineage} from "./schema";

export type ScenePalette = {
  backgroundFrom: string;
  backgroundTo: string;
  text: string;
  accent: string;
};

export type TimedSubtitleSegment = {
  text: string;
  startMs: number;
  endMs: number;
};

export type VideoScene = {
  id: string;
  title: string;
  summary: string;
  bullets: string[];
  voiceover: string;
  imagePrompt: string;
  durationInSeconds: number;
  palette: ScenePalette;
  imageSrc?: string;
  videoSrc?: string;
  audioSrc?: string;
  actualAudioDurationInSeconds?: number;
  actualVideoDurationInSeconds?: number;
  subtitleSegments?: TimedSubtitleSegment[];
  /** Transition INTO this scene (overrides plan.defaultTransition) */
  transition?: TransitionConfig;
  /** Ken Burns motion preset index (0-6), injected from motion brief */
  kenBurnsPresetIndex?: number;
  /** Per-scene A/B lineage: role, hook/cta style, rewrite iterations */
  sceneLineage?: SceneLineage;
};

export type BrandIdentity = {
  brandName: string;
  seriesName?: string;
  episodeNumber?: number;
};

export type VideoPlan = {
  title: string;
  subtitle: string;
  hook: string;
  callToAction: string;
  /** Comment hook question — drives engagement in WeChat comment section */
  commentHookQuestion?: string;
  fps: number;
  bgmSrc?: string;
  presenterOverlay?: PresenterOverlay;
  scenes: VideoScene[];
  /** Default transition between scenes (default: fade at 15 frames) */
  defaultTransition?: TransitionConfig;
  /** Subtitle display layout (default: "band") */
  subtitleLayout?: SubtitleLayout;
  /** Font preset (default: "clean" = Noto Sans SC) */
  fontPreset?: FontPreset;
  /** Enable motion blur on Ken Burns scenes (default: false, increases render time ~4x) */
  enableMotionBlur?: boolean;
  /** Brand identity for corner badge and series numbering */
  brandIdentity?: BrandIdentity;
  /** Teaser text for next episode (shown in outro) */
  nextEpisodeTeaser?: string;
  /** Visual style (default: "realistic") */
  visualStyle?: VisualStyle;
  /** Persistent title overlay text — shown across all scenes (ink-painting style) */
  persistentTitle?: string;
  /** Health disclaimer text shown at bottom of scenes */
  healthDisclaimer?: string;
  /** Deterministic generation lineage — presets, models, prompt versions, runId */
  generationLineage?: GenerationLineage;
};

export type RenderFormat = "landscape" | "portrait";

export type SceneAsset = {
  sceneId: string;
  imageSrc: string;
  audioSrc: string;
  actualAudioDurationInSeconds: number;
  videoSrc?: string;
  actualVideoDurationInSeconds?: number;
  subtitleSegments?: TimedSubtitleSegment[];
};

export type AssetManifest = {
  format: RenderFormat;
  generatedAt: string;
  bgmSrc?: string;
  assets: SceneAsset[];
};

export type AssetGenerationOptions = {
  enableVideo?: boolean;
  videoSceneLimit?: number;
  voicePresetId?: string;
  contentPresetId?: string;
  topicTemplateId?: string;
  outputDir?: string;
  trace?: TraceWriter;
  /** Visual Director composedPrompts keyed by sceneId */
  visualDirectivePrompts?: Map<string, string>;
  /** Setting consistency clause from character bible — injected into every scene's image prompt */
  settingAnchor?: string;
};

export type SubtitleCue = {
  text: string;
  startFrame: number;
  endFrame: number;
};

// ── Remotion ecosystem integration types ──────────────────────────

export type TransitionType = "fade" | "slide" | "wipe" | "clock-wipe";

export type TransitionConfig = {
  type: TransitionType;
  durationInFrames: number;
};

export type SubtitleLayout = "band" | "tiktok";

export type FontPreset = "clean" | "warm" | "classical";

export type VisualStyle = "realistic" | "ink-painting" | "warm-illustration";

export type ConsistencyRiskLevel = "low" | "medium" | "high";

export type SceneConsistencyReport = {
  score: number;
  riskLevel: ConsistencyRiskLevel;
  matchedKeywords: string[];
  missingKeywords: string[];
  reasons: string[];
  recommendedFixes: string[];
};

export type SceneAssetSyncState = "synced" | "stale" | "missing";

export type SceneReview = {
  sceneId: string;
  sceneIndex: number;
  assetSyncState: SceneAssetSyncState;
  generatedAssetSignature?: string;
  /** Operator-approved visuals for a pending narration edit, retained through retry/resume. */
  pendingNarration?: Pick<SceneAsset, "imageSrc" | "videoSrc">;
  consistency: SceneConsistencyReport;
};

export type VideoDraft = {
  idea: string;
  format: RenderFormat;
  qualityMode: "fast" | "pro";
  provider: "openai" | "ark";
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
  sceneReviews: SceneReview[];
  keyNodeSceneIds: string[];
  autoApprovalEligible: boolean;
  autoApprovalReason: string;
  platformFit: PlatformFitReport;
  // Agent framework extensions (all optional for backward compat)
  characterBible?: import("./lib/character-workshop").CharacterBible;
  visualDirectives?: import("./lib/visual-director").VisualDirective[];
  narrativeReport?: import("./lib/narrative-continuity").NarrativeContinuityReport;
  motionBriefs?: import("./lib/motion-brief").MotionBrief[];
  planIterations?: import("./lib/iterative-plan-agent").PlanQualityAssessment[];
  assetQualityReport?: import("./lib/quality-gate").AssetQualityReport;
  hookVariants?: import("./lib/hook-variants").HookVariant[];
  coverReadabilityReport?: {overallScore: number; pass: boolean; issues: string[]};
  agentExecutionLog?: import("./lib/agent-framework/types").AgentExecutionLog;
  healthCompliance?: import("./lib/health-content-compliance").HealthComplianceReport;
  /** Channel Studio — per-job compliance report produced by running the
   *  active domain's ComplianceProfile against the generated plan. UI
   *  surfaces blocking flags in the review drawer before asset generation. */
  domainCompliance?: import("./lib/compliance/engine").ComplianceReport;
  /** Channel Studio — cross-domain vocabulary-leak report. Non-empty when
   *  the plan contains terms that belong to a different domain (e.g. a
   *  retirement-life plan mentioning 分格药盒). Non-blocking but surfaced
   *  to the UI so operators can catch drift before approval. */
  domainDrift?: import("./lib/compliance/domain-drift").DomainDriftReport;
  /** Channel Studio — the domain id this draft was generated under. */
  domainId?: string;
  /**
   * Channel Studio — flat list of compliance and drift deltas produced by
   * aggregateComplianceDeltas() in producer.ts. Stored here so the UI
   * can recover the full audit trail from a job.snapshot after a
   * disconnect (SSE retry path).
   */
  complianceDeltas?: import("./lib/compliance/compliance-delta").ComplianceDelta[];
  goldenScriptReport?: import("./lib/golden-script-formula").GoldenScriptReport;
  contentType?: import("./lib/content-type-classifier").ContentType;
};

export type PresenterOverlay = {
  enabled: boolean;
  imageSrc: string;
  label: string;
  anchor: "bottom-right";
  widthPortrait: number;
  widthLandscape: number;
  bottomPortrait: number;
  bottomLandscape: number;
  rightPortrait: number;
  rightLandscape: number;
  opacity: number;
};

export type PlatformFitReport = {
  score: number;
  strengths: string[];
  risks: string[];
  recommendations: string[];
};
