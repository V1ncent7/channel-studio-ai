import {describe, expect, it} from "vitest";
import type {ComplianceProfile} from "../../../domains/types";
import type {VideoPlan} from "../../../types";
import {applyRewrites, sanitizeText, validatePlan} from "../engine";

const FIXTURE_PROFILE: ComplianceProfile = {
  id: "test-profile",
  label: "Test",
  description: "",
  rules: [
    {
      id: "block-cure",
      pattern: "治愈",
      severity: "block",
      reason: "治疗承诺"
    },
    {
      id: "soften-nourish",
      pattern: "养肝",
      severity: "soften",
      reason: "疗效暗示",
      replacement: "春天吃得舒坦"
    },
    {
      id: "warn-promise",
      pattern: "百分百",
      severity: "warn",
      reason: "绝对化用语"
    }
  ],
  softenMap: {养肝: "春天吃得舒坦"},
  presenterConstraints: [],
  tagBlacklist: [],
  disclaimerRequired: false
};

const buildFixturePlan = (overrides: Partial<VideoPlan> = {}): VideoPlan => ({
  title: "默认标题",
  subtitle: "",
  hook: "",
  callToAction: "",
  fps: 30,
  scenes: [
    {
      id: "scene-1",
      title: "场景 1",
      summary: "",
      bullets: [],
      voiceover: "",
      imagePrompt: "",
      durationInSeconds: 5,
      palette: {backgroundFrom: "#fff", backgroundTo: "#eee", text: "#000", accent: "#333"}
    }
  ],
  ...overrides
});

describe("sanitizeText", () => {
  it("flags block-severity matches without rewriting", () => {
    const res = sanitizeText("三天包治愈咳嗽", FIXTURE_PROFILE, "title");
    expect(res.cleaned).toBe("三天包治愈咳嗽");
    expect(res.flags).toHaveLength(1);
    expect(res.flags[0].severity).toBe("block");
    expect(res.flags[0].matchedText).toBe("治愈");
  });

  it("rewrites soften-severity matches in place", () => {
    const res = sanitizeText("春天养肝最重要", FIXTURE_PROFILE, "hook");
    expect(res.cleaned).toBe("春天春天吃得舒坦最重要");
    expect(res.flags).toHaveLength(1);
    expect(res.flags[0].severity).toBe("soften");
  });

  it("flags warn-severity matches without rewriting", () => {
    const res = sanitizeText("百分百有效", FIXTURE_PROFILE, "callToAction");
    expect(res.cleaned).toBe("百分百有效");
    expect(res.flags[0].severity).toBe("warn");
  });

  it("returns cleanly when no rules fire", () => {
    const res = sanitizeText("寻常一餐饭", FIXTURE_PROFILE);
    expect(res.cleaned).toBe("寻常一餐饭");
    expect(res.flags).toEqual([]);
  });

  it("handles empty strings", () => {
    const res = sanitizeText("", FIXTURE_PROFILE);
    expect(res.cleaned).toBe("");
    expect(res.flags).toEqual([]);
  });
});

describe("validatePlan", () => {
  it("scans title, hook, CTA and every scene field", () => {
    const plan = buildFixturePlan({
      title: "神奇治愈法",
      hook: "春天养肝很重要？",
      callToAction: "收藏起来就百分百有效",
      scenes: [
        {
          id: "s1",
          title: "开篇",
          summary: "",
          bullets: ["养肝小窍门"],
          voiceover: "今天教大家治愈小技巧",
          imagePrompt: "kitchen scene",
          durationInSeconds: 5,
          palette: {backgroundFrom: "#fff", backgroundTo: "#eee", text: "#000", accent: "#333"}
        }
      ]
    });

    const report = validatePlan(plan, FIXTURE_PROFILE, "test-domain");

    expect(report.passed).toBe(false);
    expect(report.blockingCount).toBe(2);  // title + scene voiceover
    expect(report.softenCount).toBe(2);    // hook + bullet
    expect(report.warnCount).toBe(1);      // cta
    expect(report.rewrites["hook"]).toBe("春天春天吃得舒坦很重要？");
    expect(report.rewrites["scenes[0].bullets[0]"]).toBe("春天吃得舒坦小窍门");
    expect(report.rewrites["title"]).toBeUndefined();  // block doesn't rewrite
  });

  it("passes = true when only soften/warn fire", () => {
    const plan = buildFixturePlan({
      hook: "春天养肝很重要？",
      callToAction: "百分百不错"
    });
    const report = validatePlan(plan, FIXTURE_PROFILE, "test");
    expect(report.passed).toBe(true);
    expect(report.blockingCount).toBe(0);
  });
});

describe("applyRewrites", () => {
  it("returns a new plan with soften rewrites applied", () => {
    const plan = buildFixturePlan({
      hook: "春天养肝很重要",
      scenes: [
        {
          id: "s1",
          title: "",
          summary: "",
          bullets: ["养肝小窍门"],
          voiceover: "",
          imagePrompt: "",
          durationInSeconds: 5,
          palette: {backgroundFrom: "#fff", backgroundTo: "#eee", text: "#000", accent: "#333"}
        }
      ]
    });
    const report = validatePlan(plan, FIXTURE_PROFILE, "t");
    const next = applyRewrites(plan, report);
    expect(next).not.toBe(plan);
    expect(next.hook).toBe("春天春天吃得舒坦很重要");
    expect(next.scenes[0].bullets[0]).toBe("春天吃得舒坦小窍门");
    // Original untouched
    expect(plan.hook).toBe("春天养肝很重要");
  });

  it("no-ops when report has no rewrites", () => {
    const plan = buildFixturePlan({title: "寻常一餐饭"});
    const report = validatePlan(plan, FIXTURE_PROFILE, "t");
    const next = applyRewrites(plan, report);
    expect(next).toBe(plan);
  });
});
