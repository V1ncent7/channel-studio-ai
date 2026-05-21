import {describe, it, expect} from "vitest";
import {normalizePlanPalettes, PALETTE_HEX_PATTERN} from "../palette-normalizer";
import {videoPlanJsonSchema, videoPlanSchema} from "../../schema";

const buildRawPlan = (palette: Record<string, unknown>): Record<string, unknown> => ({
  title: "立夏茶蛋",
  subtitle: "孙子放学要吃",
  hook: "孙子放学喊着要吃立夏蛋",
  callToAction: "关注我",
  fps: 30,
  scenes: [
    {
      id: "s1",
      title: "开篇",
      summary: "开场",
      bullets: ["点 1", "点 2"],
      voiceover: "立夏到了孙子放学喊着要吃蛋奶奶翻出攒了半年的茶叶",
      imagePrompt: "一碗茶叶蛋",
      durationInSeconds: 5,
      palette
    },
    {
      id: "s2",
      title: "收尾",
      summary: "收尾",
      bullets: ["点 1", "点 2"],
      voiceover: "关注我每天分享家常味道",
      imagePrompt: "奶奶微笑",
      durationInSeconds: 4,
      palette: {
        backgroundFrom: "#ffffff",
        backgroundTo: "#f5f0e8",
        text: "#2a2420",
        accent: "#c4531c"
      }
    },
    {
      id: "s3",
      title: "主体",
      summary: "核心",
      bullets: ["点 1", "点 2"],
      voiceover: "说清楚立夏茶蛋怎么煮才入味",
      imagePrompt: "锅里煮蛋",
      durationInSeconds: 10,
      palette: {
        backgroundFrom: "#ffffff",
        backgroundTo: "#f5f0e8",
        text: "#2a2420",
        accent: "#c4531c"
      }
    }
  ]
});

describe("normalizePlanPalettes — Case 4 palette fix", () => {
  it("passes through already-valid palettes with no repairs", () => {
    const raw = buildRawPlan({
      backgroundFrom: "#f5f0e8",
      backgroundTo: "#e8dfd0",
      text: "#2a2420",
      accent: "#c4531c"
    });
    const {plan, repairs, fallbacks} = normalizePlanPalettes(raw);
    expect(repairs).toHaveLength(0);
    expect(fallbacks).toBe(0);
    const sceneOne = (plan.scenes as Array<Record<string, unknown>>)[0];
    expect(sceneOne.palette).toEqual({
      backgroundFrom: "#f5f0e8",
      backgroundTo: "#e8dfd0",
      text: "#2a2420",
      accent: "#c4531c"
    });
  });

  it("expands short 3-char hex (#fff → #ffffff)", () => {
    const raw = buildRawPlan({
      backgroundFrom: "#fff",
      backgroundTo: "#000",
      text: "#2a2420",
      accent: "#c4531c"
    });
    const {plan, repairs} = normalizePlanPalettes(raw);
    expect(repairs.filter((r) => r.strategy === "expand-short-hex")).toHaveLength(2);
    const sceneOne = (plan.scenes as Array<Record<string, unknown>>)[0];
    expect((sceneOne.palette as Record<string, string>).backgroundFrom).toBe("#ffffff");
    expect((sceneOne.palette as Record<string, string>).backgroundTo).toBe("#000000");
  });

  it("replaces malformed values with fallbacks (the original bug: too_small)", () => {
    const raw = buildRawPlan({
      backgroundFrom: "#f", // <4 chars — exactly the job-1776954618791-1lehav bug
      backgroundTo: "",
      text: "red",
      accent: "#c4531c"
    });
    const {plan, repairs, fallbacks} = normalizePlanPalettes(raw);
    expect(fallbacks).toBeGreaterThan(0);
    const sceneOne = (plan.scenes as Array<Record<string, unknown>>)[0];
    const palette = sceneOne.palette as Record<string, string>;
    // Every field must now be a valid hex
    expect(palette.backgroundFrom).toMatch(/^#[0-9a-fA-F]{6,8}$/);
    expect(palette.backgroundTo).toMatch(/^#[0-9a-fA-F]{6,8}$/);
    expect(palette.text).toMatch(/^#[0-9a-fA-F]{6,8}$/);
    expect(palette.accent).toBe("#c4531c");
    // 'red' is repaired via named-color, not fallback
    expect(repairs.some((r) => r.strategy === "named-color" && r.field === "text")).toBe(true);
    expect(palette.text).toBe("#d93024");
  });

  it("trims whitespace from otherwise-valid hex", () => {
    const raw = buildRawPlan({
      backgroundFrom: "  #f5f0e8  ",
      backgroundTo: "#e8dfd0",
      text: "#2a2420",
      accent: "#c4531c"
    });
    const {plan, repairs} = normalizePlanPalettes(raw);
    expect(repairs.some((r) => r.strategy === "trim-whitespace")).toBe(true);
    const sceneOne = (plan.scenes as Array<Record<string, unknown>>)[0];
    expect((sceneOne.palette as Record<string, string>).backgroundFrom).toBe("#f5f0e8");
  });

  it("output always passes the strict Zod schema", () => {
    const raw = buildRawPlan({
      backgroundFrom: "#f", // broken
      backgroundTo: "notacolor",
      text: "#abc", // short
      accent: "" // empty
    });
    const {plan} = normalizePlanPalettes(raw);
    // MUST parse — this is the end-to-end invariant
    const parsed = videoPlanSchema.parse(plan);
    expect(parsed.scenes[0].palette.backgroundFrom.length).toBeGreaterThanOrEqual(4);
    expect(parsed.scenes[0].palette.text.length).toBeGreaterThanOrEqual(4);
  });

  it("does not mutate the input", () => {
    const badPalette = {backgroundFrom: "#f", backgroundTo: "#fff", text: "red", accent: "#c4531c"};
    const raw = buildRawPlan(badPalette);
    normalizePlanPalettes(raw);
    // Original palette reference still carries the broken values
    expect(badPalette.backgroundFrom).toBe("#f");
    expect(badPalette.text).toBe("red");
  });
});

describe("videoPlanJsonSchema — LLM-side palette contract", () => {
  const paletteProps =
    videoPlanJsonSchema.properties.scenes.items.properties.palette.properties;

  it("every palette field declares minLength 4 and hex pattern", () => {
    for (const field of ["backgroundFrom", "backgroundTo", "text", "accent"] as const) {
      const schema = paletteProps[field] as {minLength: number; pattern: string};
      expect(schema.minLength).toBe(4);
      expect(schema.pattern).toBe("^#[0-9a-fA-F]{3,8}$");
    }
  });

  it("exported PALETTE_HEX_PATTERN matches short and long hex", () => {
    const re = new RegExp(PALETTE_HEX_PATTERN);
    expect(re.test("#fff")).toBe(true);
    expect(re.test("#ffffff")).toBe(true);
    expect(re.test("#ffffffff")).toBe(true);
    expect(re.test("#f")).toBe(false);
    expect(re.test("red")).toBe(false);
    expect(re.test("")).toBe(false);
  });
});
