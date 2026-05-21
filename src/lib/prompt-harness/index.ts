/**
 * Phase 3 Prompt Harness — parallel A/B runner for hook variants.
 *
 * Given a topic idea and a list of HookVariantId values, fires one plan
 * generation per variant IN PARALLEL (all variants share the same idea),
 * then scores each variant's hook, validates the Scene 1 -> Scene 2 bridge,
 * and checks the CTA against the banned-phrase registry.
 *
 * The winner is the highest-scoring variant that also passes both the
 * bridge check AND the CTA banned-phrase check. If no variant passes both
 * guards the highest scorer is still returned, with a note in
 * `winnerRationale` describing the guard violation.
 *
 * Outputs
 * -------
 *   <outputDir>/01-plan.json ... NN-plan.json  (one per variant)
 *   <outputDir>/_summary.json                   (winner + all variant scores)
 *   out/telemetry/<harnessId>.jsonl             (event stream)
 */

import {mkdir, writeFile} from "node:fs/promises";
import path from "node:path";
import {generateVideoPlan} from "../openai";
import {createRunLogger, type RunLogger} from "../generation-logger";
import {
  HOOK_VARIANTS,
  scoreHook,
  type HookScoreBreakdown,
  type HookVariantId
} from "../hook-variants";
import {validateSceneBridge} from "../golden-script-formula";
// The harness drives CTA strategy selection itself so it can force the Prompt
// injection on the simple `generateVideoPlan` path (which otherwise skips it).
// UNIVERSAL_BANNED_FRAGMENTS is the audience-neutral ban list — strategy-
// specific anti-examples like "发给爸妈" are good for child-audience and bad
// only for self-audience, so the harness applies them per-strategy.
import {
  UNIVERSAL_BANNED_FRAGMENTS,
  pickCtaStrategy,
  validateCtaAgainstBannedPhrases,
  type CtaStrategyId
} from "../cta-strategies";
import type {VideoPlan} from "../../types";

// ── Types ───────────────────────────────────────────────────

export interface HarnessVariantInput {
  idea: string;
  hookVariantIds?: HookVariantId[];
  contentPresetId?: string;
  outputDir?: string;
  /** Channel Studio domain id. Defaults to the registry's default domain
   *  when omitted. Passed through to every variant's CTA validator so
   *  non-senior-life harness runs honour the right palette. */
  domainId?: string;
}

export interface HarnessVariantResult {
  variantIndex: number;
  hookVariantId: HookVariantId;
  runId: string;
  planPath: string;
  hookScore: number;
  hookBreakdown: Record<string, number>;
  bridgeOk: boolean;
  bridgeSuggestion: string | null;
  ctaBannedHits: string[];
  sceneCount: number;
  latencyMs: number;
  error?: string;
}

export interface HarnessRunResult {
  harnessId: string;
  idea: string;
  outputDir: string;
  variants: HarnessVariantResult[];
  winnerIndex: number;
  winnerRationale: string;
}

// ── Constants ───────────────────────────────────────────────

const MAX_COUNT = Object.keys(HOOK_VARIANTS).length;
const DEFAULT_VARIANT_IDS: HookVariantId[] = (
  Object.keys(HOOK_VARIANTS) as HookVariantId[]
).slice(0, 3);

// ── Helpers ─────────────────────────────────────────────────

const randomSuffix = (len: number): string =>
  Math.random().toString(36).slice(2, 2 + len).padEnd(len, "0");

const newHarnessId = (): string => `harness-${Date.now()}-${randomSuffix(6)}`;

const defaultOutputDir = (harnessId: string): string =>
  path.resolve("out", "harness", harnessId);

const toPlainBreakdown = (breakdown: HookScoreBreakdown): Record<string, number> => {
  return Object.fromEntries(Object.entries(breakdown).map(([k, v]) => [k, v]));
};

/**
 * Scan a CTA-like text for any fragment from the banned-phrase registry.
 * Pure function — shared with tests.
 */
export const detectBannedCtaFragments = (text: string): string[] => {
  if (!text) return [];
  const hits = new Set<string>();
  for (const phrase of UNIVERSAL_BANNED_FRAGMENTS) {
    if (text.includes(phrase)) {
      hits.add(phrase);
    }
  }
  return Array.from(hits);
};

/**
 * Extract the CTA surface to validate. We check both plan.callToAction and
 * the last scene's voiceover/bullets because the LLM sometimes places the
 * CTA copy in slightly different slots.
 */
const extractCtaSurface = (plan: VideoPlan): string => {
  const parts: string[] = [];
  if (plan.callToAction) parts.push(plan.callToAction);
  const last = plan.scenes[plan.scenes.length - 1];
  if (last) {
    if (last.voiceover) parts.push(last.voiceover);
    if (Array.isArray(last.bullets)) parts.push(last.bullets.join(" "));
  }
  return parts.join(" ");
};

const normalizeVariantIds = (ids: HookVariantId[] | undefined): HookVariantId[] => {
  const resolved = Array.isArray(ids) && ids.length > 0 ? ids : DEFAULT_VARIANT_IDS;
  if (resolved.length > MAX_COUNT) {
    throw new Error(
      `count > ${MAX_COUNT} is invalid — only ${MAX_COUNT} hook variants exist.`
    );
  }
  for (const id of resolved) {
    if (!(id in HOOK_VARIANTS)) {
      throw new Error(`Unknown hook variant id: ${String(id)}`);
    }
  }
  return resolved;
};

// ── Per-variant runner ──────────────────────────────────────

type RunOneArgs = {
  idea: string;
  contentPresetId?: string;
  variantIndex: number;
  hookVariantId: HookVariantId;
  outputDir: string;
  harnessLog: RunLogger;
  domain: import("../../domains/types").DomainProfile;
};

const runOneVariant = async ({
  idea,
  contentPresetId,
  variantIndex,
  hookVariantId,
  outputDir,
  harnessLog,
  domain
}: RunOneArgs): Promise<HarnessVariantResult> => {
  const startedAt = Date.now();
  const padded = String(variantIndex + 1).padStart(2, "0");
  const planPath = path.join(outputDir, `${padded}-plan.json`);

  harnessLog.event({
    step: "harness.variant.started",
    status: "started",
    meta: {variantIndex, hookVariantId, idea}
  });

  const base: HarnessVariantResult = {
    variantIndex,
    hookVariantId,
    runId: harnessLog.runId,
    planPath,
    hookScore: 0,
    hookBreakdown: {},
    bridgeOk: false,
    bridgeSuggestion: null,
    ctaBannedHits: [],
    sceneCount: 0,
    latencyMs: 0
  };

  // Pick the CTA strategy deterministically per variant (same topic + preset
  // → same strategy). Forward as override so generateVideoPlan injects the
  // strategy's Prompt clause via createVideoPlan.
  const ctaStrategyId: CtaStrategyId = pickCtaStrategy(idea, contentPresetId ?? "", undefined);

  try {
    const plan = await generateVideoPlan(idea, {
      contentPresetId,
      hookVariantOverride: hookVariantId,
      ctaStrategyOverride: ctaStrategyId
    });

    const hookScoreResult = scoreHook(plan.hook ?? "");
    const scene1Voiceover = plan.scenes[0]?.voiceover ?? "";
    const scene2Voiceover = plan.scenes[1]?.voiceover ?? "";
    const bridgeCheck = validateSceneBridge(scene1Voiceover, scene2Voiceover);
    // Strategy-aware CTA check: hits include universal bans + this strategy's
    // own anti-examples (e.g. "发给爸妈" is only banned when self_empowerment
    // is the active strategy; family_protection uses it legitimately).
    const ctaSurface = extractCtaSurface(plan);
    const universalHits = detectBannedCtaFragments(ctaSurface);
    const strategyCheck = validateCtaAgainstBannedPhrases(ctaSurface, ctaStrategyId, domain);
    const ctaBannedHits = Array.from(new Set([...universalHits, ...strategyCheck.detectedBanned]));

    await writeFile(planPath, `${JSON.stringify(plan, null, 2)}\n`, "utf8");

    const latencyMs = Date.now() - startedAt;
    const result: HarnessVariantResult = {
      ...base,
      hookScore: hookScoreResult.score,
      hookBreakdown: toPlainBreakdown(hookScoreResult.breakdown),
      bridgeOk: bridgeCheck.hasBridge,
      bridgeSuggestion: bridgeCheck.suggestion,
      ctaBannedHits,
      sceneCount: plan.scenes.length,
      latencyMs
    };

    harnessLog.event({
      step: "harness.variant.completed",
      status: "completed",
      latencyMs,
      meta: {
        variantIndex,
        hookVariantId,
        hookScore: result.hookScore,
        bridgeOk: result.bridgeOk,
        ctaBannedHits: result.ctaBannedHits,
        sceneCount: result.sceneCount,
        planPath
      }
    });

    return result;
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const message = err instanceof Error ? err.message : String(err);
    harnessLog.event({
      step: "harness.variant.completed",
      status: "failed",
      latencyMs,
      error: message,
      meta: {variantIndex, hookVariantId}
    });
    return {...base, latencyMs, error: message};
  }
};

// ── Winner selection ────────────────────────────────────────

type WinnerPick = {
  index: number;
  rationale: string;
};

const pickWinner = (variants: HarnessVariantResult[]): WinnerPick => {
  if (variants.length === 0) {
    return {index: -1, rationale: "No variants were produced."};
  }

  const successful = variants.filter((v) => !v.error);
  if (successful.length === 0) {
    return {
      index: 0,
      rationale: "All variants errored — returning variant 0 as placeholder winner."
    };
  }

  const qualified = successful.filter(
    (v) => v.bridgeOk && v.ctaBannedHits.length === 0
  );

  if (qualified.length > 0) {
    let best = qualified[0];
    for (const v of qualified) {
      if (v.hookScore > best.hookScore) best = v;
    }
    return {
      index: best.variantIndex,
      rationale: `Winner ${best.hookVariantId} passed both guards with hook score ${best.hookScore}.`
    };
  }

  // Fallback: highest score among successful, guard violation noted.
  let best = successful[0];
  for (const v of successful) {
    if (v.hookScore > best.hookScore) best = v;
  }
  const reasons: string[] = [];
  if (!best.bridgeOk) reasons.push("Scene 1->2 bridge missing");
  if (best.ctaBannedHits.length > 0) {
    reasons.push(`CTA banned fragments: ${best.ctaBannedHits.join(", ")}`);
  }
  return {
    index: best.variantIndex,
    rationale: `No variant passed both guards. Highest score wins (${best.hookVariantId}, score ${best.hookScore}). Violations: ${reasons.join("; ")}.`
  };
};

// ── Public API ──────────────────────────────────────────────

export const generateVariants = async (
  input: HarnessVariantInput
): Promise<HarnessRunResult> => {
  const idea = (input.idea ?? "").trim();
  if (!idea) {
    throw new Error("generateVariants: idea must be a non-empty string.");
  }

  const variantIds = normalizeVariantIds(input.hookVariantIds);
  const harnessId = newHarnessId();
  const outputDir = input.outputDir ? path.resolve(input.outputDir) : defaultOutputDir(harnessId);

  await mkdir(outputDir, {recursive: true});

  const harnessLog = createRunLogger(harnessId);
  harnessLog.event({
    step: "harness.run.started",
    status: "started",
    input: {idea, contentPresetId: input.contentPresetId},
    meta: {harnessId, variantIds, outputDir}
  });

  await import("../../domains/bootstrap");
  const {resolveDomainProfile: resolveDomainForHarness} = await import("../../domains");
  const harnessDomain = resolveDomainForHarness(input.domainId);

  const variants = await Promise.all(
    variantIds.map((hookVariantId, variantIndex) =>
      runOneVariant({
        idea,
        contentPresetId: input.contentPresetId,
        variantIndex,
        hookVariantId,
        outputDir,
        harnessLog,
        domain: harnessDomain
      })
    )
  );

  const {index: winnerIndex, rationale: winnerRationale} = pickWinner(variants);

  harnessLog.event({
    step: "harness.winner.selected",
    status: "completed",
    meta: {winnerIndex, winnerRationale, harnessId}
  });

  const result: HarnessRunResult = {
    harnessId,
    idea,
    outputDir,
    variants,
    winnerIndex,
    winnerRationale
  };

  const summaryPath = path.join(outputDir, "_summary.json");
  await writeFile(summaryPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");

  const failedCount = variants.filter((v) => v.error).length;
  harnessLog.finalize({
    totalSteps: variants.length,
    totalLatencyMs: variants.reduce((sum, v) => sum + v.latencyMs, 0),
    failed: failedCount
  });

  return result;
};

export {HOOK_VARIANTS} from "../hook-variants";
export type {HookVariantId} from "../hook-variants";
