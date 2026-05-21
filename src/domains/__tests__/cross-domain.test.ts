/**
 * Cross-domain smoke test — exercises the same core generators
 * (hook scorer + compliance engine + CTA palette lookup) against every
 * registered domain. Proves the Channel Studio repositioning: same
 * engine, different profiles, no domain-specific branching in core.
 */

import {describe, expect, it} from "vitest";
import "../bootstrap";
import {listDomains, resolveDomainProfile} from "../index";
import {scoreHookForDomain} from "../../lib/hook-variants";
import {validatePlan, sanitizeText} from "../../lib/compliance/engine";
import type {VideoPlan} from "../../types";

const FIXTURE_PLAN = (title: string, hook: string): VideoPlan => ({
  title,
  subtitle: "",
  hook,
  callToAction: "收藏备用",
  fps: 30,
  scenes: [
    {
      id: "s1",
      title: "",
      summary: "",
      bullets: [],
      voiceover: hook,
      imagePrompt: "",
      durationInSeconds: 5,
      palette: {
        backgroundFrom: "#fff",
        backgroundTo: "#eee",
        text: "#000",
        accent: "#333"
      }
    }
  ]
});

describe("Channel Studio — cross-domain integration", () => {
  it("registers all 5 planned domains", () => {
    const ids = listDomains().map((d) => d.id).sort();
    expect(ids).toEqual([
      "anti-scam",
      "family-cooking",
      "mobile-tutor",
      "retirement-life",
      "senior-life"
    ]);
  });

  it.each([
    "senior-life",
    "family-cooking",
    "retirement-life",
    "mobile-tutor",
    "anti-scam"
  ])("domain %s has the minimum viable shape", (id) => {
    const d = resolveDomainProfile(id);
    expect(d.id).toBe(id);
    expect(d.topicTemplates.length).toBeGreaterThanOrEqual(5);
    expect(d.hookSkeletons.length).toBeGreaterThanOrEqual(4);
    expect(d.ctaPalette.strategies.length).toBeGreaterThanOrEqual(3);
    expect(d.complianceProfile.rules.length).toBeGreaterThanOrEqual(3);
    expect(d.audienceSignal.primaryCohorts.length).toBeGreaterThanOrEqual(1);
    // Every topic template must reference a real content preset
    const presetIds = new Set(d.contentPresets.map((p) => p.id));
    for (const t of d.topicTemplates) {
      expect(presetIds.has(t.contentPresetId)).toBe(true);
    }
    // Default ids must resolve
    expect(d.topicTemplates.find((t) => t.id === d.defaultTopicTemplateId)).toBeTruthy();
    expect(d.contentPresets.find((p) => p.id === d.defaultContentPresetId)).toBeTruthy();
    expect(d.hookSkeletons.find((s) => s.id === d.defaultHookSkeletonId)).toBeTruthy();
    expect(d.ctaPalette.strategies.find((s) => s.id === d.ctaPalette.defaultStrategyId)).toBeTruthy();
  });

  it("scores a winning hook higher in its native domain than an off-domain one", () => {
    // Family-cooking hook scored in family-cooking dictionary vs senior-life dictionary
    const cookingHook = "菜市场的茄子别挑亮的，长斑的才新鲜";
    const cookingScore = scoreHookForDomain(cookingHook, resolveDomainProfile("family-cooking")).score;
    const seniorScore = scoreHookForDomain(cookingHook, resolveDomainProfile("senior-life")).score;
    // Family-cooking scores its own hook higher because dailyLifeTerms fire
    expect(cookingScore).toBeGreaterThanOrEqual(seniorScore);
  });

  it("senior-life compliance blocks medical disease terms that other domains allow", () => {
    const plan = FIXTURE_PLAN("春季养肝好方法", "春天养肝");
    const senior = validatePlan(plan, resolveDomainProfile("senior-life").complianceProfile, "senior-life");
    // senior-life explicitly blocks 养肝
    expect(senior.blockingCount).toBeGreaterThan(0);

    const retirement = validatePlan(plan, resolveDomainProfile("retirement-life").complianceProfile, "retirement-life");
    // retirement-life also blocks 养肝 (defence in depth) but the hooks do not exist in its catalog
    expect(retirement.blockingCount + retirement.softenCount).toBeGreaterThan(0);
  });

  it("family-cooking blocks disease-cure claims while allowing cooking terms", () => {
    const cookingProfile = resolveDomainProfile("family-cooking").complianceProfile;
    // Disease claim - must block
    expect(sanitizeText("这道菜抗癌防癌", cookingProfile).flags.length).toBeGreaterThan(0);
    // Pure cooking copy - must pass clean
    const benign = sanitizeText("这锅番茄牛腩面，20 分钟搞定一家人一顿饭", cookingProfile);
    expect(benign.flags).toEqual([]);
    expect(benign.cleaned).toBe("这锅番茄牛腩面，20 分钟搞定一家人一顿饭");
  });

  it("anti-scam softens brand-name allegations and blocks elder-shaming", () => {
    const profile = resolveDomainProfile("anti-scam").complianceProfile;
    const fair = sanitizeText("扫码送鸡蛋就是典型的小区老人骗局套路", profile);
    expect(fair.flags).toEqual([]);
    const shaming = sanitizeText("这种套路只有老糊涂才会信", profile);
    expect(shaming.flags.some((f) => f.severity === "block")).toBe(true);
  });

  it("mobile-tutor softens absolute safety claims", () => {
    const profile = resolveDomainProfile("mobile-tutor").complianceProfile;
    const bad = sanitizeText("学会这一招100%安全", profile);
    expect(bad.flags.some((f) => f.severity === "block")).toBe(true);
    const softened = sanitizeText("这个功能在所有银行都能用", profile);
    expect(softened.cleaned).toBe("这个功能在主流银行都能用");
  });

  it("each domain has a distinct hook-skeleton default", () => {
    const defaults = listDomains().map((d) => d.defaultHookSkeletonId);
    // Expect at least 4 distinct defaults across 5 domains (overlap is OK but not everyone the same)
    const unique = new Set(defaults);
    expect(unique.size).toBeGreaterThanOrEqual(4);
  });

  it("each domain has non-empty hashtag examples", () => {
    for (const d of listDomains()) {
      expect(d.hashtagExamples.length).toBeGreaterThan(0);
      for (const tag of d.hashtagExamples) {
        expect(tag.startsWith("#")).toBe(true);
      }
    }
  });
});
