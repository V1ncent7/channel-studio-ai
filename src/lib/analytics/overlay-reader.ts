/**
 * Reads the analytics optimization overlay and converts its actions into a
 * HookScoreBias map consumable by scoreHook().
 *
 * Closed-loop path:
 *   analytics pipeline → optimization-overlay.json → loadHookBiasFromOverlay()
 *   → scoreHook(hook, {bias}) → winning hook factors get boosted in future plans.
 *
 * Only actions with status "proposed" or "applied" are honored ("dismissed" is
 * skipped). Delta is interpreted as additive weight above 1× baseline:
 *   delta 1 → 1.5×,  delta 2 → 2.0×,  delta 3 → 2.5× (clamped 0.5×–3.0×).
 */
import {readFileSync, statSync} from "node:fs";
import {resolve} from "node:path";
import type {HookScoreBias, HookScoreBreakdown} from "../hook-variants";

const DEFAULT_OVERLAY_PATH = resolve(process.cwd(), "data_analysis/analytics/optimization-overlay.json");

interface OverlayActionShape {
  operation: string;
  parameters: {factor?: string; delta?: number};
  status?: "proposed" | "applied" | "dismissed";
}

interface OverlayShape {
  actions?: OverlayActionShape[];
}

// Overlay factor names → HookScoreBreakdown keys. The overlay generator uses
// the same key names, so this is mostly identity, but the explicit whitelist
// prevents a typo in overlay.json from silently mutating scoring.
const FACTOR_WHITELIST: ReadonlySet<keyof HookScoreBreakdown> = new Set([
  "length", "dailyLife", "benefit", "question", "specificCount", "bareNumber",
  "bodyOrSymptom", "counterIntuitive", "caution", "ageMarker",
  "weakFiller", "excessBang", "noSpecificity",
]);

const deltaToMultiplier = (delta: number): number => {
  const m = 1 + delta * 0.5;
  return Math.max(0.5, Math.min(3.0, m));
};

let cache: {mtimeMs: number; bias: HookScoreBias} | null = null;

export const loadHookBiasFromOverlay = (overlayPath: string = DEFAULT_OVERLAY_PATH): HookScoreBias => {
  let mtimeMs: number;
  try {
    mtimeMs = statSync(overlayPath).mtimeMs;
  } catch {
    return {};
  }
  if (cache && cache.mtimeMs === mtimeMs) return cache.bias;

  let parsed: OverlayShape;
  try {
    parsed = JSON.parse(readFileSync(overlayPath, "utf8")) as OverlayShape;
  } catch {
    return {};
  }

  const bias: HookScoreBias = {};
  for (const action of parsed.actions ?? []) {
    if (action.status === "dismissed") continue;
    if (action.operation !== "upweight-hook-factor" && action.operation !== "downweight-hook-factor") continue;
    const factor = action.parameters.factor as keyof HookScoreBreakdown | undefined;
    if (!factor || !FACTOR_WHITELIST.has(factor)) continue;
    const delta = Number(action.parameters.delta ?? 0);
    const signed = action.operation === "downweight-hook-factor" ? -delta : delta;
    bias[factor] = deltaToMultiplier(signed);
  }

  cache = {mtimeMs, bias};
  return bias;
};

export const resetHookBiasCache = (): void => {
  cache = null;
};
