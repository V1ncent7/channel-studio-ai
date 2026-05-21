/**
 * Iterative Plan Agent — multi-turn LLM reasoning loop for video plan generation.
 *
 * Replaces the single-pass generateVideoPlan() with a loop that:
 * 1. Generates initial plan
 * 2. Validates via Narrative Continuity Harness + local assessment + character alignment
 * 3. Aggregates feedback
 * 4. Re-prompts LLM with specific revision notes
 * 5. Repeats until quality threshold met (max N iterations)
 *
 * Fast mode: maxIterations=1 (single pass, same as before)
 * Pro mode: up to 3 iterations with cross-module feedback
 */

import {
  createCreativeBrief,
  createVideoPlan,
  type ScriptProvider
} from "./openai";
import {refineVideoPlanLocally, assessVideoPlan} from "./planning-harness";
import {assessNarrativeContinuity, type NarrativeContinuityReport} from "./narrative-continuity";
import type {CharacterBible} from "./character-workshop";
import {buildCharacterConsistencyClause, buildSettingConsistencyClause} from "./character-workshop";
import {buildPresenterVoiceBrief} from "./presenter-voice";
import {inferContentType, buildContentTypeGuide} from "./content-type-classifier";
import {detectSeasonalAlignment} from "./solar-term-calendar";
import {assessWechatVideoChannelFit} from "./wechat-video-channel";
import {buildSceneReview} from "./consistency";
import {
  selectBestHook,
  scoreHook,
  renderHookPrompt,
  type HookVariant,
  type HookVariantId
} from "./hook-variants";
import {renderBridgePromptClause, validateSceneBridge} from "./golden-script-formula";
import {loadHookBiasFromOverlay} from "./analytics/overlay-reader";
import type {TraceWriter} from "./trace";
import type {VideoDraft, VideoPlan, VideoScene} from "../types";
import {buildKnowledgeBrief} from "./knowledge-base";
import {enrichVoiceovers} from "./voiceover-rewriter";
import {ENRICHMENT_TRIGGER_MIN} from "./voiceover-limits";
import {
  renderCtaPromptClause,
  validateCtaAgainstBannedPhrases,
  type CtaStrategyId
} from "./cta-strategies";

// ── Structural variation directives (anti-fingerprinting) ─────

const STRUCTURAL_VARIANTS = [
  "Place the emotional resonance beat in scene 3 or 4, not scene 2.",
  "Start with a personal anecdote before the hook question.",
  "Use exactly 2 core content points with deeper detail each instead of 3 quick ones.",
  "Include a brief 'old wisdom' moment (老一辈常说……) before the modern explanation.",
  "Open with a counter-intuitive fact, then immediately cut to a family scene.",
  "Let the last core point be an emotional story rather than a practical tip.",
  "Use a question-and-answer rhythm: pose a viewer question, then answer it, for each core point.",
  "Place the family connection framing at the opening, not the closing."
];

const selectStructuralVariant = (idea: string): string => {
  let hash = 0;
  for (let i = 0; i < idea.length; i++) {
    hash = ((hash << 5) - hash + idea.charCodeAt(i)) | 0;
  }
  return STRUCTURAL_VARIANTS[Math.abs(hash) % STRUCTURAL_VARIANTS.length];
};

// ── Types ───────────────────────────────────────────────────

export type PlanQualityAssessment = {
  overallScore: number;
  passesThreshold: boolean;
  narrativeIssues: string[];
  consistencyIssues: string[];
  characterAlignmentIssues: string[];
  aggregatedFeedback: string[];
  iteration: number;
};

export type IterativePlanResult = {
  finalPlan: VideoPlan;
  iterations: PlanQualityAssessment[];
  totalIterations: number;
  converged: boolean;
  narrativeReport: NarrativeContinuityReport;
  hookVariants?: HookVariant[];
};

// ── Scene lineage helper (Hook Agent) ───────────────────────

/**
 * Attach the chosen hook variant ID to scene[0].sceneLineage.hookStyle.
 *
 * `sceneLineage` is landing in a parallel PR from the Observability agent.
 * This helper writes through a safe cast so it is forward-compatible both
 * before and after that PR merges. Returns a shallow-copied plan and
 * never mutates the input.
 */
const attachHookStyleToScene0 = (
  plan: VideoPlan,
  hookVariantId: HookVariantId
): VideoPlan => {
  if (!plan.scenes || plan.scenes.length === 0) return plan;

  const firstScene = plan.scenes[0];
  const existingLineage =
    (firstScene as unknown as {sceneLineage?: Record<string, unknown>}).sceneLineage ?? {};

  const updatedFirstScene = {
    ...firstScene,
    sceneLineage: {
      ...existingLineage,
      hookStyle: hookVariantId
    }
  };

  return {
    ...plan,
    scenes: plan.scenes.map((scene, i) =>
      i === 0 ? (updatedFirstScene as typeof scene) : scene
    )
  };
};

/**
 * Attach the chosen CTA strategy ID to scenes[-1].sceneLineage.ctaStyle.
 * Same forward-compatibility pattern as attachHookStyleToScene0.
 */
const attachCtaStyleToLastScene = (
  plan: VideoPlan,
  ctaStrategyId: CtaStrategyId
): VideoPlan => {
  if (!plan.scenes || plan.scenes.length === 0) return plan;

  const lastIdx = plan.scenes.length - 1;
  const lastScene = plan.scenes[lastIdx];
  const existingLineage =
    (lastScene as unknown as {sceneLineage?: Record<string, unknown>}).sceneLineage ?? {};

  const updatedLastScene = {
    ...lastScene,
    sceneLineage: {
      ...existingLineage,
      ctaStyle: ctaStrategyId
    }
  };

  return {
    ...plan,
    scenes: plan.scenes.map((scene, i) =>
      i === lastIdx ? (updatedLastScene as VideoScene) : scene
    )
  };
};

// ── Character alignment check ───────────────────────────────

const CHARACTER_KEYWORDS_MIN = 3;

const checkCharacterAlignment = (
  plan: VideoPlan,
  bible: CharacterBible | undefined
): string[] => {
  if (!bible) return [];

  const issues: string[] = [];
  const anchorTerms = bible.consistencyAnchor
    .match(/[\u4e00-\u9fff]{2,6}/g)
    ?.filter((t) => t.length >= 2) ?? [];

  // Check that at least CHARACTER_KEYWORDS_MIN anchor terms appear in each scene's imagePrompt
  for (let i = 0; i < plan.scenes.length; i++) {
    const prompt = plan.scenes[i].imagePrompt.toLowerCase();
    const matched = anchorTerms.filter((t) => prompt.includes(t.toLowerCase()));
    if (matched.length < CHARACTER_KEYWORDS_MIN) {
      issues.push(
        `场景${i + 1}(${plan.scenes[i].id})的imagePrompt缺少角色关键词(仅匹配${matched.length}/${CHARACTER_KEYWORDS_MIN})。`
      );
    }
  }

  return issues;
};

// ── Score aggregation ───────────────────────────────────────

const QUALITY_THRESHOLD = 80;

const aggregateAssessment = (
  narrativeReport: NarrativeContinuityReport,
  localIssues: string[],
  charIssues: string[],
  iteration: number,
  hookText?: string
): PlanQualityAssessment => {
  const narrativeIssues = [
    ...narrativeReport.globalIssues,
    ...narrativeReport.sceneChecks.flatMap((c) => c.issues)
  ];

  // Score: start at 100, deduct per issue type (recalibrated for fewer false rejections)
  // Short voiceover issues are weighted heavier since they critically impact video quality
  const shortVoiceoverCount = localIssues.filter((i) => i.includes("旁白过短")).length;
  let score = 100;
  score -= narrativeIssues.length * 3;
  score -= localIssues.length * 3;
  score -= shortVoiceoverCount * 5; // extra penalty for short voiceovers
  score -= charIssues.length * 2;
  if (!narrativeReport.overallArcValid) score -= 8;
  if (!narrativeReport.hasHook) score -= 6;
  if (!narrativeReport.hasCta) score -= 4;

  // Data-driven hook quality penalty (validated against 2026-04 channel data):
  // weak hooks correlate with >80% skip rate. Hook score <55 = revision required.
  // Bias from analytics optimization overlay is applied so factors flagged by
  // Top/Bottom pattern mining actively steer iterative revision.
  if (hookText) {
    const {score: hs} = scoreHook(hookText, {bias: loadHookBiasFromOverlay()});
    if (hs < 45)       score -= 10;   // severely weak hook
    else if (hs < 55)  score -= 6;    // weak hook
    else if (hs < 65)  score -= 2;    // mediocre hook
  }

  score = Math.max(0, Math.min(100, score));

  const aggregatedFeedback = [
    ...narrativeIssues,
    ...localIssues,
    ...charIssues,
    ...narrativeReport.globalSuggestions,
    ...narrativeReport.sceneChecks.flatMap((c) => c.suggestions)
  ].filter(Boolean).slice(0, 10); // cap at 10 items for LLM context

  return {
    overallScore: score,
    passesThreshold: score >= QUALITY_THRESHOLD,
    narrativeIssues,
    consistencyIssues: localIssues,
    characterAlignmentIssues: charIssues,
    aggregatedFeedback,
    iteration
  };
};

// ── Main agent loop ─────────────────────────────────────────

export const runIterativePlanAgent = async ({
  idea,
  provider,
  qualityMode,
  contentPresetId,
  topicTemplateId,
  presenterPresetId,
  visualStyle,
  characterBible,
  seriesContinuityBrief,
  domain,
  trace,
  onProgress
}: {
  idea: string;
  provider: ScriptProvider;
  qualityMode: "fast" | "pro";
  contentPresetId?: string;
  topicTemplateId?: string;
  presenterPresetId?: string;
  visualStyle?: import("../types").VisualStyle;
  characterBible?: CharacterBible;
  seriesContinuityBrief?: string;
  /** Channel Studio domain profile active for this run. Required — the
   *  agent's hook dictionary, CTA palette and scoring bias all come from
   *  this profile. */
  domain: import("../domains/types").DomainProfile;
  trace?: TraceWriter;
  /** UI-friendly progress callback. Called with Chinese status strings
   *  at each iteration milestone so the UI job card reflects live state
   *  instead of sitting on a single "迭代中..." line while LLM blocks. */
  onProgress?: (message: string) => void | Promise<void>;
}): Promise<IterativePlanResult> => {
  // Fast mode: 1 initial + 1 revision max. Doubao does not reliably respond to
  // voiceover-length feedback, so extra iterations waste LLM calls. The mandatory
  // enrichVoiceovers() step in buildFinalResult handles short voiceovers deterministically.
  // Pro mode: up to 3 iterations for structural/narrative improvements.
  const maxIterations = qualityMode === "fast" ? 2 : 3;
  const iterations: PlanQualityAssessment[] = [];

  await trace?.log("agent.start", "Starting iterative plan agent.", {
    maxIterations,
    qualityMode,
    hasCharacterBible: !!characterBible
  });

  await onProgress?.(`准备创作脑暴（最多 ${maxIterations} 轮迭代）…`);

  // Step 1: Generate creative brief (once). domain propagates vertical-
  // specific content/topic briefs + audience cohorts to the LLM so non-
  // senior-life verticals don't inherit elderly-health defaults.
  const brief = await createCreativeBrief(provider, idea, contentPresetId, topicTemplateId, trace, undefined, domain);
  await trace?.log("agent.brief", "Creative brief generated.", {domainId: domain?.id});
  await onProgress?.("创意纲要已生成，开始写第 1 版脚本…");

  // Build character clause for LLM prompt injection
  const characterClause = characterBible
    ? `\n\nCHARACTER DESIGN BRIEF (use this character in ALL scene imagePrompts):\n${buildCharacterConsistencyClause(characterBible)}`
    : "";

  // Build presenter voice clause — shapes how voiceover lines are written
  const voiceBrief = buildPresenterVoiceBrief(presenterPresetId);
  const voiceClause = voiceBrief ? `\n\n${voiceBrief}` : "";

  // Build content type emotional arc guide
  const contentType = inferContentType(idea);
  const contentTypeClause = `\n\nCONTENT TYPE GUIDE:\n${buildContentTypeGuide(contentType)}`;

  // Setting consistency clause — ensures same environment across all scenes
  const settingClause = characterBible
    ? `\n\n${buildSettingConsistencyClause(characterBible)}`
    : "";

  // Structural variation directive (anti-fingerprinting — each topic gets a unique structure seed)
  const structuralClause = `\n\nSTRUCTURAL DIRECTIVE FOR THIS VIDEO: ${selectStructuralVariant(idea)}`;

  // Seasonal content boost — inject seasonal/festival context when topic aligns with upcoming events
  const seasonalBoostEnabled = process.env.SEASONAL_BOOST_ENABLED !== "false";
  const seasonal = seasonalBoostEnabled ? detectSeasonalAlignment(idea) : {matched: false};
  const seasonalClause = seasonal.matched && seasonal.seasonalClause
    ? `\n\n${seasonal.seasonalClause}`
    : "";
  if (seasonal.matched) {
    await trace?.log("agent.seasonal", "Seasonal alignment detected.", {
      event: seasonal.event?.name,
      daysUntil: seasonal.event?.daysUntil
    });
  }

  // Series continuity — inject cross-episode references when part of a series
  const seriesClause = seriesContinuityBrief
    ? `\n\nSERIES CONTINUITY:\n${seriesContinuityBrief}\nWhen appropriate, include a brief reference to previous episodes (e.g., "上期我们讲了…") to connect episodes. Each episode must still stand alone.`
    : "";

  // Build knowledge base clause — inject authoritative reference material
  const knowledgeBriefText = buildKnowledgeBrief(idea);
  const knowledgeClause = knowledgeBriefText
    ? `\n\nKNOWLEDGE BASE (use as authoritative reference — synthesize naturally, do not quote verbatim):\n${knowledgeBriefText}`
    : "";

  // Pick a deterministic hook variant constrained to the active domain's
  // declared hook skeleton catalog — the legacy keyword-based picker is
  // only used as a tiebreaker when its winner happens to exist in the
  // domain's skeletons too.
  const {pickHookVariantForDomain} = await import("./hook-variants");
  const {pickCtaStrategyForDomain} = await import("./cta-strategies");
  const hookVariantId = pickHookVariantForDomain(idea, contentPresetId ?? "", domain) as HookVariantId;
  const hookPromptClause = `\n\n${renderHookPrompt(hookVariantId, idea, {
    contentPreset: contentPresetId,
    presenterPreset: presenterPresetId,
    season: seasonal.matched ? seasonal.event?.name : undefined
  }, domain)}`;

  // Scene 1 → Scene 2 bridge requirement — defeats the 15.8s retention cliff
  const bridgeClause = `\n\n${renderBridgePromptClause()}`;

  // Domain-constrained CTA strategy pick — the choice is snapped to the
  // domain's CTA palette so a retirement-life video can't end with a
  // senior-life medical share template.
  const ctaStrategyId = pickCtaStrategyForDomain(idea, contentPresetId ?? "", undefined, domain) as CtaStrategyId;
  const ctaClause = `\n\n${renderCtaPromptClause(ctaStrategyId, idea, domain)}`;

  await trace?.log("agent.hook-variant", "Hook variant selected.", {
    hookVariantId,
    topic: idea.slice(0, 60)
  });
  await trace?.log("agent.cta-strategy", "CTA strategy selected.", {
    ctaStrategyId,
    topic: idea.slice(0, 60)
  });

  const enrichedIdea =
    idea +
    characterClause +
    settingClause +
    voiceClause +
    contentTypeClause +
    structuralClause +
    seasonalClause +
    seriesClause +
    knowledgeClause +
    hookPromptClause +
    bridgeClause +
    ctaClause;

  // Step 2: Generate initial plan
  let plan = await createVideoPlan({
    provider,
    idea: enrichedIdea,
    brief,
    contentPresetId,
    topicTemplateId,
    visualStyle,
    trace,
    domain
  });
  plan = refineVideoPlanLocally(plan);

  // Attach hookStyle to scene[0].sceneLineage for the Observability agent.
  // sceneLineage is not yet in the schema (landing in a parallel PR) — we
  // write it via a safe-cast so this is forward-compatible whether or not
  // the schema update has merged.
  plan = attachHookStyleToScene0(plan, hookVariantId);
  plan = attachCtaStyleToLastScene(plan, ctaStrategyId);

  // Validate the Scene 1 → Scene 2 bridge; the loop below will surface this
  // as aggregatedFeedback so the next LLM revision picks it up.
  const initialBridgeCheck = validateSceneBridge(
    plan.scenes[0]?.voiceover ?? "",
    plan.scenes[1]?.voiceover ?? ""
  );
  if (!initialBridgeCheck.hasBridge) {
    await trace?.log("agent.bridge-missing", "Scene 1→2 bridge missing after initial plan.", {
      weakOpener: initialBridgeCheck.weakOpener,
      suggestion: initialBridgeCheck.suggestion
    });
  }

  // Validate the CTA against banned phrases (audience-aware — only flags
  // anti-examples of the active strategy + universally banned fragments).
  const initialCtaVoiceover = plan.scenes[plan.scenes.length - 1]?.voiceover ?? "";
  const initialCtaCheck = validateCtaAgainstBannedPhrases(initialCtaVoiceover, ctaStrategyId, domain);
  if (!initialCtaCheck.passed) {
    await trace?.log("agent.cta-banned", "CTA contains banned phrases.", {
      strategyId: ctaStrategyId,
      detected: initialCtaCheck.detectedBanned,
      cta: initialCtaVoiceover
    });
  }

  await trace?.log("agent.initial-plan", "Initial plan generated and refined.", {
    sceneCount: plan.scenes.length,
    hookVariantId,
    bridgeOk: initialBridgeCheck.hasBridge
  });
  await onProgress?.(`第 1 版脚本草稿完成（${plan.scenes.length} 个场景），进入质量评估…`);

  // Step 3: Iterative improvement loop
  let bestPlan = plan;
  let bestScore = 0;
  let narrativeReport = assessNarrativeContinuity(plan);

  const wechatFitEnabled = process.env.WECHAT_FIT_REVISION !== "false";

  for (let i = 0; i < maxIterations; i++) {
    const localIssues = assessVideoPlan(plan);
    const charIssues = checkCharacterAlignment(plan, characterBible);
    const assessment = aggregateAssessment(narrativeReport, localIssues, charIssues, i, plan.hook);

    // Scene 1 → Scene 2 bridge check — feed a rewrite suggestion into the
    // revision pipeline so the next LLM call re-opens Scene 2 with a
    // high-momentum bridge phrase (defeats the 15.8s retention cliff).
    const iterBridgeCheck = validateSceneBridge(
      plan.scenes[0]?.voiceover ?? "",
      plan.scenes[1]?.voiceover ?? ""
    );
    if (!iterBridgeCheck.hasBridge && iterBridgeCheck.suggestion) {
      assessment.aggregatedFeedback.push(
        `[Scene桥接] Scene 2 voiceover 缺少气势衔接词（当前开头"${iterBridgeCheck.weakOpener ?? plan.scenes[1]?.voiceover?.slice(0, 6) ?? ""}"）。建议改写为："${iterBridgeCheck.suggestion}"`
      );
    }

    // CTA banned-phrase check — surface violations as revision feedback so the
    // next LLM pass replaces the generic "觉得有用就收藏" trap with the chosen
    // audience-aware strategy. See cta-strategies.ts for the strategy catalog.
    const iterCtaVoiceover = plan.scenes[plan.scenes.length - 1]?.voiceover ?? "";
    const iterCtaCheck = validateCtaAgainstBannedPhrases(iterCtaVoiceover, ctaStrategyId, domain);
    if (!iterCtaCheck.passed) {
      assessment.aggregatedFeedback.push(
        `[CTA禁用] 末尾 CTA 命中禁用短语：${iterCtaCheck.detectedBanned.join("、")}。按 "${ctaStrategyId}" 策略重写，去掉模板化表达。`
      );
    }

    // WeChat platform fit feedback: score the plan and feed low-scoring recommendations back
    if (wechatFitEnabled) {
      const mockDraft = {
        idea,
        format: "portrait" as const,
        provider,
        qualityMode,
        generateAssets: false,
        enableVideo: false,
        videoSceneLimit: 0,
        voicePresetId: domain.voiceConstraint.defaultVoiceId,
        contentPresetId: contentPresetId ?? domain.defaultContentPresetId,
        topicTemplateId: topicTemplateId ?? domain.defaultTopicTemplateId,
        presenterPresetId: presenterPresetId ?? domain.presenterConstraint.defaultPersonaId,
        plan,
        sceneReviews: plan.scenes.map((scene, sceneIndex) =>
          buildSceneReview({scene, sceneIndex, contentPresetId, generateAssets: false})
        ),
        keyNodeSceneIds: [],
        autoApprovalEligible: false,
        autoApprovalReason: "",
        platformFit: {score: 0, strengths: [], risks: [], recommendations: []}
      } as VideoDraft;

      const fitReport = assessWechatVideoChannelFit(mockDraft);
      if (fitReport.score < 75) {
        assessment.aggregatedFeedback.push(
          ...fitReport.recommendations.map((r) => `[微信视频号优化] ${r}`)
        );
      }

      await trace?.log("agent.wechat-fit", `WeChat platform fit score: ${fitReport.score}.`, {
        score: fitReport.score,
        recommendations: fitReport.recommendations
      });
    }

    iterations.push(assessment);

    await trace?.log("agent.assess", `Iteration ${i} assessment.`, {
      score: assessment.overallScore,
      passes: assessment.passesThreshold,
      issueCount: assessment.aggregatedFeedback.length
    });
    await onProgress?.(
      `第 ${i + 1} 轮评估：得分 ${assessment.overallScore}/100，` +
        `${assessment.aggregatedFeedback.length} 条建议待修订。`
    );

    // Track best plan
    if (assessment.overallScore > bestScore) {
      bestScore = assessment.overallScore;
      bestPlan = plan;
    }

    // If quality threshold met, stop
    if (assessment.passesThreshold) {
      await trace?.log("agent.converged", `Plan converged at iteration ${i}.`, {
        score: assessment.overallScore
      });
      await onProgress?.(`脚本达标（${assessment.overallScore}/100），进入旁白打磨…`);
      return buildFinalResult(plan, iterations, true, narrativeReport, {provider, qualityMode, idea, domain, trace, onProgress});
    }

    // If not last iteration, revise
    if (i < maxIterations - 1) {
      await trace?.log("agent.revise", `Revising plan. ${assessment.aggregatedFeedback.length} feedback items.`);
      await onProgress?.(`正在根据 ${assessment.aggregatedFeedback.length} 条建议重写第 ${i + 2} 版…`);

      try {
        plan = await createVideoPlan({
          provider,
          idea: enrichedIdea,
          brief,
          contentPresetId,
          topicTemplateId,
          visualStyle,
          revisionNotes: assessment.aggregatedFeedback,
          previousPlan: plan,
          trace,
          domain
        });
        plan = refineVideoPlanLocally(plan);
        plan = attachHookStyleToScene0(plan, hookVariantId);
        plan = attachCtaStyleToLastScene(plan, ctaStrategyId);
        narrativeReport = assessNarrativeContinuity(plan);
      } catch (error) {
        await trace?.log("agent.revise-failed", "Revision failed, keeping best plan.", {
          error: error instanceof Error ? error.message : String(error)
        });
        break;
      }
    }
  }

  await trace?.log("agent.done", "Iterative agent finished.", {
    totalIterations: iterations.length,
    converged: false,
    bestScore
  });
  await onProgress?.(`迭代结束，采用最高得分版本（${bestScore}/100），进入旁白打磨…`);

  return buildFinalResult(bestPlan, iterations, false, narrativeReport, {provider, qualityMode, idea, domain, trace, onProgress});
};

// ── Post-loop finalization: enrich → hook A/B → return ──────────

const buildFinalResult = async (
  plan: VideoPlan,
  iterations: PlanQualityAssessment[],
  converged: boolean,
  narrativeReport: NarrativeContinuityReport,
  opts: {
    provider: ScriptProvider;
    qualityMode: string;
    idea: string;
    domain: import("../domains/types").DomainProfile;
    trace?: TraceWriter;
    onProgress?: (message: string) => void | Promise<void>;
  }
): Promise<IterativePlanResult> => {

  // ── Step A: Mandatory voiceover enrichment (runs BEFORE hook A/B) ──
  // The primary LLM (Doubao) consistently generates 18-32 char voiceovers for core scenes
  // despite explicit prompt instructions. This deterministic post-processing step ensures
  // all core scene voiceovers meet the minimum before proceeding to asset generation.
  const coreScenes = plan.scenes.slice(1, -1); // exclude hook + CTA
  const shortCoreCount = coreScenes.filter((s) => s.voiceover.length < ENRICHMENT_TRIGGER_MIN).length;

  if (shortCoreCount > 0) {
    await opts.trace?.log("agent.voiceover-enrich", "Core voiceovers too short, running mandatory enrichment.", {
      shortCount: shortCoreCount,
      lengths: plan.scenes.map((s) => s.voiceover.length)
    });
    await opts.onProgress?.(`检测到 ${shortCoreCount} 个场景旁白偏短，正在扩写…`);

    try {
      plan = await enrichVoiceovers(plan, opts.idea, opts.trace, {domain: opts.domain});
      plan = refineVideoPlanLocally(plan);

      await opts.trace?.log("agent.voiceover-enrich.done", "Voiceover enrichment complete.", {
        newLengths: plan.scenes.map((s) => s.voiceover.length)
      });
    } catch (error) {
      await opts.trace?.log("agent.voiceover-enrich.error", "Voiceover enrichment failed, keeping original.", {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  // ── Step B: Hook A/B selection (runs AFTER enrichment so hook is not overwritten) ──
  const hookAbEnabled = process.env.HOOK_AB_ENABLED !== "false";
  let hookVariants: HookVariant[] | undefined;

  if (hookAbEnabled && opts.qualityMode === "pro") {
    await opts.onProgress?.("正在做钩子 A/B 选型，挑最抓眼的开场…");
    try {
      const result = await selectBestHook({plan, provider: opts.provider, trace: opts.trace, domain: opts.domain});
      hookVariants = result.variants;

      if (result.selectedIndex > 0) {
        plan = {
          ...plan,
          hook: result.selectedHook,
          scenes: plan.scenes.map((scene, i) =>
            i === 0
              ? {...scene, voiceover: result.selectedHook}
              : scene
          )
        };
        await opts.trace?.log("agent.hook-swapped", "Hook replaced with higher-scoring variant.", {
          original: result.variants[0].text.slice(0, 40),
          selected: result.selectedHook.slice(0, 40),
          improvement: result.variants[result.selectedIndex].score - result.variants[0].score
        });
      }
    } catch (error) {
      await opts.trace?.log("agent.hook-ab-error", "Hook A/B selection failed, keeping original.", {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  return {
    finalPlan: plan,
    iterations,
    totalIterations: iterations.length,
    converged,
    narrativeReport,
    hookVariants
  };
};
