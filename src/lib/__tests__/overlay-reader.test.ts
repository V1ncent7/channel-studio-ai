import {describe, it, expect, beforeEach, afterEach} from "vitest";
import {mkdtempSync, writeFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {loadHookBiasFromOverlay, resetHookBiasCache} from "../analytics/overlay-reader";
import {scoreHook} from "../hook-variants";

const writeOverlay = (path: string, body: unknown): void => {
  writeFileSync(path, JSON.stringify(body), "utf8");
};

describe("overlay-reader → scoreHook bias loop", () => {
  let dir: string;
  let overlayPath: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "overlay-"));
    overlayPath = join(dir, "overlay.json");
    resetHookBiasCache();
  });

  afterEach(() => {
    rmSync(dir, {recursive: true, force: true});
    resetHookBiasCache();
  });

  it("returns empty bias when overlay file is missing", () => {
    const bias = loadHookBiasFromOverlay(join(dir, "does-not-exist.json"));
    expect(bias).toEqual({});
  });

  it("translates upweight-hook-factor action into a multiplier >1", () => {
    writeOverlay(overlayPath, {
      actions: [
        {operation: "upweight-hook-factor", parameters: {factor: "bodyOrSymptom", delta: 1}, status: "proposed"}
      ]
    });
    const bias = loadHookBiasFromOverlay(overlayPath);
    expect(bias.bodyOrSymptom).toBe(1.5);
  });

  it("skips dismissed actions", () => {
    writeOverlay(overlayPath, {
      actions: [
        {operation: "upweight-hook-factor", parameters: {factor: "counterIntuitive", delta: 2}, status: "dismissed"}
      ]
    });
    expect(loadHookBiasFromOverlay(overlayPath)).toEqual({});
  });

  it("ignores unknown factor names (whitelist)", () => {
    writeOverlay(overlayPath, {
      actions: [
        {operation: "upweight-hook-factor", parameters: {factor: "not_a_real_factor", delta: 1}, status: "proposed"}
      ]
    });
    expect(loadHookBiasFromOverlay(overlayPath)).toEqual({});
  });

  it("clamps extreme deltas to the allowed multiplier range", () => {
    writeOverlay(overlayPath, {
      actions: [
        {operation: "upweight-hook-factor", parameters: {factor: "bodyOrSymptom", delta: 99}, status: "proposed"}
      ]
    });
    expect(loadHookBiasFromOverlay(overlayPath).bodyOrSymptom).toBe(3.0);
  });

  it("scoreHook with bias boosts a body-symptom hook above its unbiased score", () => {
    const hook = "早上吃完钙片去买菜，走两步就膝盖发酸？";
    const base = scoreHook(hook).score;
    const boosted = scoreHook(hook, {bias: {bodyOrSymptom: 2.0, dailyLife: 2.0}}).score;
    expect(boosted).toBeGreaterThan(base);
  });

  it("scoreHook with bias=1 for every factor matches the unbiased score", () => {
    const hook = "谷雨时节别乱养，做好三件事整个春天都舒服";
    const base = scoreHook(hook).score;
    const identity = scoreHook(hook, {
      bias: {
        length: 1, dailyLife: 1, benefit: 1, question: 1, specificCount: 1, bareNumber: 1,
        bodyOrSymptom: 1, counterIntuitive: 1, caution: 1, ageMarker: 1,
        weakFiller: 1, excessBang: 1, noSpecificity: 1
      }
    }).score;
    expect(identity).toBe(base);
  });
});
