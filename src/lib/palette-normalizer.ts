/**
 * Palette normalizer — defensive repair for LLM-emitted scene color palettes.
 *
 * Why this exists: the Zod `videoPlanSchema` requires every palette field
 * (`backgroundFrom`, `backgroundTo`, `text`, `accent`) to have length >= 4,
 * because a valid CSS hex color is at minimum `#rgb` (4 chars) and typically
 * `#rrggbb` (7 chars). LLMs occasionally emit short/malformed values like
 * `#f`, `""`, `red`, or `#FF F` (stray whitespace). Those blow up the entire
 * generation at parse time, even though the fix is deterministic.
 *
 * Contract:
 * - Accepts an unknown raw plan (shape before Zod validation).
 * - Returns the same plan with every palette value normalized to a valid
 *   `#rrggbb` 7-char string, OR falls back to a neutral default color.
 * - Never mutates the input — returns a new object.
 * - Emits telemetry when any repair happens, so downstream QA can correlate
 *   LLM drift to generation failures.
 *
 * This is a strict backstop. The LLM JSON schema in `src/schema.ts` is the
 * front line (we tell the LLM to emit `^#[0-9a-fA-F]{6}$` directly). This
 * normalizer catches what slips through.
 */

import type {TraceWriter} from "./trace";

/** Neutral fallbacks — used when a palette value is unrecoverable. */
const FALLBACK_PALETTE = {
  backgroundFrom: "#f5f0e8",
  backgroundTo: "#e8dfd0",
  text: "#2a2420",
  accent: "#c4531c"
} as const;

type PaletteField = keyof typeof FALLBACK_PALETTE;
const PALETTE_FIELDS: ReadonlyArray<PaletteField> = [
  "backgroundFrom",
  "backgroundTo",
  "text",
  "accent"
];

const HEX_FULL = /^#[0-9a-fA-F]{6}$/;
const HEX_FULL_ALPHA = /^#[0-9a-fA-F]{8}$/;
const HEX_SHORT = /^#[0-9a-fA-F]{3}$/;
const HEX_SHORT_ALPHA = /^#[0-9a-fA-F]{4}$/;

/** Map of common CSS named colors → hex. Small, curated list — this is a
 *  repair fallback, not a full CSS color parser. */
const NAMED_COLOR_MAP: Readonly<Record<string, string>> = {
  white: "#ffffff",
  black: "#000000",
  red: "#d93024",
  green: "#2e7d32",
  blue: "#1565c0",
  yellow: "#f9a825",
  orange: "#e65100",
  purple: "#6a1b9a",
  gray: "#616161",
  grey: "#616161",
  brown: "#6d4c41",
  pink: "#ec407a",
  cyan: "#00acc1",
  magenta: "#d81b60"
};

export type PaletteRepairEvent = {
  sceneId: string;
  field: PaletteField;
  original: string;
  repaired: string;
  strategy: "expand-short-hex" | "named-color" | "trim-whitespace" | "fallback";
};

export type NormalizePaletteResult<T> = {
  plan: T;
  repairs: PaletteRepairEvent[];
  /** Fields that were unrecoverable and replaced with FALLBACK_PALETTE. */
  fallbacks: number;
};

const expandShortHex = (input: string): string | null => {
  if (HEX_SHORT.test(input)) {
    const [, r, g, b] = input.match(/^#(.)(.)(.)$/) ?? [];
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  if (HEX_SHORT_ALPHA.test(input)) {
    const [, r, g, b] = input.match(/^#(.)(.)(.)(.)$/) ?? [];
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return null;
};

const normalizeHexField = (
  raw: unknown,
  fallback: string
): {value: string; strategy: PaletteRepairEvent["strategy"] | null} => {
  if (typeof raw !== "string") {
    return {value: fallback, strategy: "fallback"};
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return {value: fallback, strategy: "fallback"};
  }

  if (HEX_FULL.test(trimmed) || HEX_FULL_ALPHA.test(trimmed)) {
    if (trimmed === raw) return {value: trimmed, strategy: null};
    return {value: trimmed, strategy: "trim-whitespace"};
  }

  const expanded = expandShortHex(trimmed);
  if (expanded) return {value: expanded, strategy: "expand-short-hex"};

  const named = NAMED_COLOR_MAP[trimmed.toLowerCase()];
  if (named) return {value: named, strategy: "named-color"};

  return {value: fallback, strategy: "fallback"};
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Normalize every scene palette in a raw plan object. Returns a new plan
 * with repaired palettes and a structured repair log. Safe to call on any
 * shape — unknown fields pass through untouched.
 */
export const normalizePlanPalettes = <T extends Record<string, unknown>>(
  rawPlan: T
): NormalizePaletteResult<T> => {
  const repairs: PaletteRepairEvent[] = [];
  let fallbacks = 0;

  if (!isRecord(rawPlan) || !Array.isArray(rawPlan.scenes)) {
    return {plan: rawPlan, repairs, fallbacks};
  }

  const newScenes = rawPlan.scenes.map((scene, idx) => {
    if (!isRecord(scene)) return scene;
    const sceneId = typeof scene.id === "string" ? scene.id : `scene-${idx + 1}`;
    const rawPalette = isRecord(scene.palette) ? scene.palette : {};
    const newPalette: Record<PaletteField, string> = {...FALLBACK_PALETTE};

    for (const field of PALETTE_FIELDS) {
      const original = rawPalette[field];
      const {value, strategy} = normalizeHexField(original, FALLBACK_PALETTE[field]);
      newPalette[field] = value;
      if (strategy) {
        if (strategy === "fallback") fallbacks += 1;
        repairs.push({
          sceneId,
          field,
          original: typeof original === "string" ? original : JSON.stringify(original ?? null),
          repaired: value,
          strategy
        });
      }
    }

    return {...scene, palette: newPalette};
  });

  const newPlan = {...rawPlan, scenes: newScenes} as T;
  return {plan: newPlan, repairs, fallbacks};
};

/**
 * Convenience wrapper — normalizes palettes AND emits trace events. Use
 * this at the boundary between LLM output and Zod parse, so every repair
 * is audit-logged.
 */
export const normalizePlanPalettesWithTrace = async <T extends Record<string, unknown>>(
  rawPlan: T,
  trace?: TraceWriter
): Promise<T> => {
  const {plan, repairs, fallbacks} = normalizePlanPalettes(rawPlan);
  if (repairs.length > 0 && trace) {
    await trace.log(
      "plan.palette.repaired",
      `Repaired ${repairs.length} palette field(s); ${fallbacks} used fallback`,
      {repairs, fallbacks}
    );
  }
  return plan;
};

export const PALETTE_HEX_PATTERN = "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$";
