/**
 * Rewrite voiceovers for an existing plan using LLM enrichment + TTS regeneration.
 * Preserves all images — only regenerates text, audio, and BGM.
 */
import {writeFileSync} from "node:fs";
import path from "node:path";
import OpenAI from "openai";
import {synthesizeSpeechWithFallback} from "./tts-engine";
import {humanizeVoiceoverText} from "./tts-humanizer";
import {resolveVoiceProfile} from "./voice-presets";
import {getMediaDurationInSeconds} from "./media";
import {generateManifestBackgroundMusic} from "./assets";
import {buildKnowledgeBrief} from "./knowledge-base";
import {CONFIG} from "./config";
import {VOICEOVER_LIMITS} from "./voiceover-limits";
import {
  pickCtaStrategy,
  renderCtaPromptClause,
  validateCtaAgainstBannedPhrases,
  type CtaStrategyId
} from "./cta-strategies";
import type {TraceWriter} from "./trace";
import type {VideoPlan, VideoScene} from "../types";

const createArkClient = (): {client: OpenAI; model: string} => {
  const apiKey = process.env.ARK_API_KEY;
  if (!apiKey) throw new Error("Missing ARK_API_KEY");
  const baseURL = CONFIG.arkBaseUrl;
  const model = process.env.ARK_MODEL ?? "doubao-1-5-pro-256k-250115";
  return {client: new OpenAI({apiKey, baseURL}), model};
};

export type EnrichVoiceoverOptions = {
  /** Content preset id (e.g. "health_habit_explainer"); used by the CTA-strategy picker. */
  contentPreset?: string;
  /** Channel Studio domain profile (required) — CTA picker + validator use
   *  the domain's own palette, so a retirement-life rewrite can't fall
   *  back to senior-life "发给爸妈" templates. */
  domain: import("../domains/types").DomainProfile;
};

export const enrichVoiceovers = async (
  plan: VideoPlan,
  topic: string,
  trace?: TraceWriter,
  options?: EnrichVoiceoverOptions
): Promise<VideoPlan> => {
  if (!options?.domain) {
    throw new Error("[voiceover-rewriter] enrichVoiceovers requires options.domain");
  }
  const {domain} = options;
  const {pickCtaStrategyForDomain} = await import("./cta-strategies");
  const {client, model} = createArkClient();
  const knowledgeBrief = buildKnowledgeBrief(topic);
  const knowledgeClause = knowledgeBrief
    ? `\n\nKNOWLEDGE BASE (use as authoritative reference):\n${knowledgeBrief}`
    : "";

  // ── CTA Strategy (Share-Value Agent) ──
  // Domain-constrained pick so retirement-life / family-cooking / etc
  // videos get the right CTA palette instead of the senior-life default.
  const ctaStrategyId = pickCtaStrategyForDomain(
    topic,
    options.contentPreset ?? "",
    plan.commentHookQuestion,
    domain
  ) as CtaStrategyId;
  const ctaPromptClause = renderCtaPromptClause(ctaStrategyId, topic, domain);
  await trace?.log("cta.strategy.picked", `CTA strategy: ${ctaStrategyId}`, {
    strategyId: ctaStrategyId,
    topic
  });

  const sceneSummaries = plan.scenes
    .map(
      (s, i) =>
        `Scene ${i + 1} (id="${s.id}"): title="${s.title}", current voiceover="${s.voiceover}", imagePrompt="${s.imagePrompt.slice(0, 60)}..."`
    )
    .join("\n");

  const lastSceneId = plan.scenes[plan.scenes.length - 1]?.id ?? "";

  const prompt = `You are a Chinese elderly wellness video scriptwriter. Rewrite the voiceovers for each scene to be SUBSTANTIALLY richer and longer, while keeping the same scene structure and meaning.

TOPIC: ${topic}
TITLE: ${plan.title}
${knowledgeClause}

CURRENT SCENES:
${sceneSummaries}

REQUIREMENTS:
- Each core scene voiceover MUST be ${VOICEOVER_LIMITS.core.min}-${VOICEOVER_LIMITS.core.max} Chinese characters (currently they are only 18-32 chars — far too short!)
- Hook scene (scene 1): ${VOICEOVER_LIMITS.hook.min}-${VOICEOVER_LIMITS.hook.max} chars, punchy and attention-grabbing
- CTA/closing scene (last scene, id="${lastSceneId}"): ${VOICEOVER_LIMITS.cta.min}-${VOICEOVER_LIMITS.cta.max} chars. Follow the CTA STRATEGY below — the CTA is the share lever and must NOT fall back to generic 收藏转发 templates.
- Core scenes (2 through N-1): ${VOICEOVER_LIMITS.core.min}-${VOICEOVER_LIMITS.core.max} chars each with DEPTH:
  * Include a factual claim + a common misconception correction
  * Add a concrete daily-life example or anecdote
  * End with an actionable tip
- Keep the language warm, conversational, elderly-friendly (no jargon)
- Each sentence should be under 25 chars with commas for natural pauses
- Do NOT change the scene IDs, titles, or number of scenes

${ctaPromptClause}

CROSS-SCENE DEDUPLICATION (CRITICAL):
- Each scene MUST cover a DIFFERENT knowledge point or angle. Read all scene titles carefully — they define what each scene should focus on.
- NEVER repeat the same fact, tip, example, or misconception across scenes. If scene 2 mentions a food (e.g. 菊花枸杞茶), scene 3 and 4 must NOT mention it again.
- Before writing each scene's voiceover, mentally list what the OTHER scenes already cover, and ensure zero overlap.
- Diversity checklist: different foods, different body parts, different daily habits, different time-of-day references across scenes.

Return ONLY a JSON array of objects: [{"id": "scene-id", "voiceover": "new voiceover text"}, ...]
No markdown, no explanation, just the JSON array.`;

  await trace?.log("voiceover.enrich.start", "Enriching voiceovers via LLM...");

  const response = await client.chat.completions.create({
    model,
    messages: [{role: "user", content: prompt}],
    temperature: 0.8,
    max_tokens: 4000
  });

  const content = response.choices[0]?.message?.content?.trim() ?? "[]";
  const jsonStr = content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();

  let enriched: Array<{id: string; voiceover: string}>;
  try {
    enriched = JSON.parse(jsonStr);
  } catch {
    throw new Error("LLM returned invalid JSON for voiceover enrichment");
  }

  // Build candidate list, then run cross-scene deduplication check
  const candidates = plan.scenes.map((scene): {scene: VideoScene; enrichedVo: string | null} => {
    const match = enriched.find((e) => e.id === scene.id);
    if (match && match.voiceover.length > scene.voiceover.length) {
      return {scene, enrichedVo: match.voiceover};
    }
    return {scene, enrichedVo: null};
  });

  // Extract 4-char n-grams from Chinese text for overlap detection
  const extractNgrams = (text: string, n: number = 4): Set<string> => {
    const grams = new Set<string>();
    for (let i = 0; i <= text.length - n; i++) {
      grams.add(text.slice(i, i + n));
    }
    return grams;
  };

  const ngramOverlapRatio = (a: string, b: string): number => {
    const gramsA = extractNgrams(a);
    const gramsB = extractNgrams(b);
    if (gramsA.size === 0 || gramsB.size === 0) return 0;
    let overlap = 0;
    for (const g of gramsA) {
      if (gramsB.has(g)) overlap++;
    }
    return overlap / Math.min(gramsA.size, gramsB.size);
  };

  // Check pairwise overlap among enriched core voiceovers (scenes 2..N-1)
  const enrichedVoiceovers = candidates
    .map((c, i) => ({index: i, text: c.enrichedVo ?? c.scene.voiceover}))
    .filter((_, i) => i > 0 && i < candidates.length - 1); // core scenes only

  const duplicatePairs: Array<[number, number]> = [];
  for (let i = 0; i < enrichedVoiceovers.length; i++) {
    for (let j = i + 1; j < enrichedVoiceovers.length; j++) {
      const ratio = ngramOverlapRatio(enrichedVoiceovers[i].text, enrichedVoiceovers[j].text);
      if (ratio > 0.35) {
        duplicatePairs.push([enrichedVoiceovers[i].index, enrichedVoiceovers[j].index]);
      }
    }
  }

  // If duplicates found, reject the later scene's enrichment (keep original)
  const rejectedIndices = new Set<number>();
  for (const [, laterIdx] of duplicatePairs) {
    rejectedIndices.add(laterIdx);
  }

  const updatedScenes = candidates.map((c, i): VideoScene => {
    if (c.enrichedVo && !rejectedIndices.has(i)) {
      return {...c.scene, voiceover: c.enrichedVo};
    }
    return c.scene;
  });

  // ── CTA validation + single-retry (Share-Value Agent) ──
  const lastIndex = updatedScenes.length - 1;
  const lastScene = lastIndex >= 0 ? updatedScenes[lastIndex] : undefined;
  let finalScenes = updatedScenes;
  if (lastScene) {
    const initialCheck = validateCtaAgainstBannedPhrases(lastScene.voiceover, ctaStrategyId, domain);
    if (!initialCheck.passed) {
      await trace?.log("cta.banned_phrase.detected", "Retrying CTA once.", {
        detected: initialCheck.detectedBanned,
        strategyId: ctaStrategyId
      });
      const retriedVo = await retryCtaOnce({
        client,
        model,
        topic,
        ctaStrategyId,
        currentCta: lastScene.voiceover,
        detectedBanned: initialCheck.detectedBanned,
        domain
      });
      if (retriedVo) {
        const rerun = validateCtaAgainstBannedPhrases(retriedVo, ctaStrategyId, domain);
        finalScenes = updatedScenes.map((s, i) =>
          i === lastIndex ? {...s, voiceover: retriedVo} : s
        );
        await trace?.log("cta.retry.result", "CTA retry complete.", {
          retryPassed: rerun.passed,
          stillBanned: rerun.detectedBanned
        });
      }
    }
  }

  // Tag the last scene with the chosen strategy id via sceneLineage.ctaStyle.
  // The Observability agent owns the sceneLineage schema; we attach defensively.
  const taggedScenes = finalScenes.map((s, i): VideoScene => {
    if (i !== finalScenes.length - 1) return s;
    return tagSceneWithCtaStyle(s, ctaStrategyId);
  });

  await trace?.log("voiceover.enrich.done", "Voiceovers enriched.", {
    lengths: taggedScenes.map((s) => s.voiceover.length),
    rejectedForDuplication: [...rejectedIndices],
    ctaStrategyId
  });

  return {...plan, scenes: taggedScenes};
};

// ── CTA Strategy helpers (Share-Value Agent) ─────────────────────

const retryCtaOnce = async (args: {
  client: OpenAI;
  model: string;
  topic: string;
  ctaStrategyId: CtaStrategyId;
  currentCta: string;
  detectedBanned: string[];
  domain: import("../domains/types").DomainProfile;
}): Promise<string | null> => {
  const {client, model, topic, ctaStrategyId, currentCta, detectedBanned, domain} = args;
  const ctaClause = renderCtaPromptClause(ctaStrategyId, topic, domain);
  const retryPrompt = `The previous CTA voiceover contains BANNED generic templated phrases: ${detectedBanned
    .map((p) => `"${p}"`)
    .join(", ")}.

Rewrite the CTA below so it STRICTLY follows this strategy and avoids all banned phrases.

PREVIOUS CTA (rewrite this):
${currentCta}

${ctaClause}

Return ONLY the new CTA voiceover text — no JSON, no quotes, no explanation. Keep it under ${VOICEOVER_LIMITS.cta.max} Chinese characters.`;

  try {
    const response = await client.chat.completions.create({
      model,
      messages: [{role: "user", content: retryPrompt}],
      temperature: 0.6,
      max_tokens: 200
    });
    const raw = response.choices[0]?.message?.content?.trim() ?? "";
    if (!raw) return null;
    // Strip code-fence / leading-quote contamination, defensively.
    return raw.replace(/^["'`]+/, "").replace(/["'`]+$/, "").trim() || null;
  } catch {
    return null;
  }
};

/**
 * Attach the chosen CTA strategy id to `sceneLineage.ctaStyle`. The Observability
 * agent owns the typed schema; we use a defensive Record cast so this code
 * runs whether or not that field has landed in the VideoScene type yet.
 */
const tagSceneWithCtaStyle = (scene: VideoScene, strategyId: CtaStrategyId): VideoScene => {
  const sceneWithLineage = scene as VideoScene & {
    sceneLineage?: Record<string, unknown>;
  };
  const existingLineage: Record<string, unknown> =
    (sceneWithLineage.sceneLineage && typeof sceneWithLineage.sceneLineage === "object"
      ? sceneWithLineage.sceneLineage
      : {}) ?? {};
  const nextLineage = {...existingLineage, ctaStyle: strategyId};
  return {...scene, sceneLineage: nextLineage} as VideoScene;
};

export const regenerateTtsForPlan = async (
  plan: VideoPlan,
  voicePresetId: string,
  trace?: TraceWriter
): Promise<VideoPlan> => {
  const voiceProfile = resolveVoiceProfile(voicePresetId);
  await trace?.log("tts.regen.start", `Regenerating TTS with voice: ${voiceProfile.label}`);

  const updatedScenes: VideoScene[] = [];
  for (let i = 0; i < plan.scenes.length; i++) {
    const scene = plan.scenes[i];
    if (!scene.audioSrc) {
      updatedScenes.push(scene);
      continue;
    }

    const audioPath = path.resolve("public", scene.audioSrc);
    const text = humanizeVoiceoverText(scene.voiceover, {
      seed: scene.id.length + scene.id.charCodeAt(0)
    });

    const result = await synthesizeSpeechWithFallback(text, {voiceProfile});
    writeFileSync(audioPath, result.audioBuffer);

    const duration = await getMediaDurationInSeconds(audioPath);
    const actualDuration = Math.max(result.durationInSeconds, duration);

    updatedScenes.push({
      ...scene,
      actualAudioDurationInSeconds: actualDuration,
      subtitleSegments: result.subtitleSegments,
      durationInSeconds: Number((actualDuration + 0.5).toFixed(2))
    });
  }

  await trace?.log("tts.regen.done", "TTS regeneration complete.", {
    totalDuration: updatedScenes.reduce((sum, s) => sum + s.durationInSeconds, 0)
  });

  return {...plan, scenes: updatedScenes};
};

export type RewriteVoiceoverResult = {
  plan: VideoPlan;
  bgmSrc: string;
};

export const rewriteVoiceover = async (options: {
  plan: VideoPlan;
  topic: string;
  voicePresetId: string;
  assetOutputDir: string;
  contentPreset?: string;
  domain: import("../domains/types").DomainProfile;
  trace?: TraceWriter;
}): Promise<RewriteVoiceoverResult> => {
  const {plan, topic, voicePresetId, assetOutputDir, contentPreset, domain, trace} = options;

  // Step 1: Enrich voiceovers via LLM (CTA strategy picked by Share-Value Agent)
  const enrichedPlan = await enrichVoiceovers(plan, topic, trace, {contentPreset, domain});

  // Step 2: Regenerate TTS
  const ttsUpdatedPlan = await regenerateTtsForPlan(enrichedPlan, voicePresetId, trace);

  // Step 3: Regenerate BGM
  await trace?.log("bgm.regen.start", "Regenerating BGM...");
  const bgmSrc = await generateManifestBackgroundMusic({
    plan: ttsUpdatedPlan,
    outputDir: assetOutputDir,
    trace
  });

  const finalPlan: VideoPlan = {...ttsUpdatedPlan, bgmSrc};
  await trace?.log("bgm.regen.done", "BGM regeneration complete.", {bgmSrc});

  return {plan: finalPlan, bgmSrc};
};
