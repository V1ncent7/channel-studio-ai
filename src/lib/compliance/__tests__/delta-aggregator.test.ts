/**
 * Unit tests for aggregateComplianceDeltas.
 *
 * Each test case exercises a specific behavioural contract described in
 * docs/COMPLIANCE-DELTA-FINAL.md §3.2 and §3.3. The tests use minimal
 * synthetic inputs so they remain fast and environment-free.
 */

import {describe, expect, it} from "vitest";
import {aggregateComplianceDeltas} from "../delta-aggregator";
import type {ComplianceReport, ComplianceFlag} from "../engine";
import type {DomainDriftReport} from "../domain-drift";
import type {VideoPlan} from "../../../types";

// ── Shared fixture builders ────────────────────────────────────────────────

const EMPTY_DRIFT: DomainDriftReport = {
  domainId: "test",
  totalHits: 0,
  warnings: [],
  passed: true
};

const EMPTY_REPORT: ComplianceReport = {
  domainProfileId: "test",
  profileId: "test-profile",
  flags: [],
  blockingCount: 0,
  softenCount: 0,
  warnCount: 0,
  passed: true,
  rewrites: {}
};

const buildPlan = (overrides: Partial<VideoPlan> = {}): VideoPlan => ({
  title: "测试标题",
  subtitle: "测试副标题",
  hook: "这是引言",
  callToAction: "点击关注",
  fps: 30,
  scenes: [
    {
      id: "s-0",
      title: "场景一",
      summary: "",
      bullets: [],
      voiceover: "每天喝可以彻底降低血糖，特别是老年人。",
      imagePrompt: "老人喝水",
      durationInSeconds: 5,
      palette: {backgroundFrom: "#fff", backgroundTo: "#eee", text: "#000", accent: "#333"}
    },
    {
      id: "s-1",
      title: "场景二",
      summary: "",
      bullets: [],
      voiceover: "三天根治高血压，无副作用！",
      imagePrompt: "医生展示",
      durationInSeconds: 5,
      palette: {backgroundFrom: "#fff", backgroundTo: "#eee", text: "#000", accent: "#333"}
    }
  ],
  ...overrides
});

const makeSoftenFlag = (overrides: Partial<ComplianceFlag> = {}): ComplianceFlag => ({
  field: "scene.voiceover",
  fieldPath: "scenes[0].voiceover",
  ruleId: "soften-blood-sugar",
  severity: "soften",
  matchedText: "彻底降低",
  reason: "禁止承诺彻底治愈或量化降低指标",
  ...overrides
});

const makeBlockFlag = (overrides: Partial<ComplianceFlag> = {}): ComplianceFlag => ({
  field: "scene.voiceover",
  fieldPath: "scenes[1].voiceover",
  ruleId: "block-cure",
  severity: "block",
  matchedText: "根治",
  reason: "硬性禁词：宣称根治慢性病",
  ...overrides
});

const makeWarnFlag = (overrides: Partial<ComplianceFlag> = {}): ComplianceFlag => ({
  field: "title",
  fieldPath: "title",
  ruleId: "warn-absolute",
  severity: "warn",
  matchedText: "彻底",
  reason: "绝对化用语",
  ...overrides
});

// ── 1. soften single flag → delta contains correct fields ─────────────────

describe("soften flag", () => {
  it("delta has correct originalFullText, matchedSpan, and rewrittenFullText", () => {
    const plan = buildPlan();
    const planBeforeRewrite = structuredClone(plan);

    const rewrittenVoiceover = "喝水有助于身体舒服，特别是老年人。";
    const report: ComplianceReport = {
      ...EMPTY_REPORT,
      softenCount: 1,
      flags: [makeSoftenFlag()],
      rewrites: {"scenes[0].voiceover": rewrittenVoiceover}
    };

    const deltas = aggregateComplianceDeltas(report, EMPTY_DRIFT, planBeforeRewrite);

    expect(deltas).toHaveLength(1);
    const d = deltas[0];
    expect(d.severity).toBe("soften");
    expect(d.source).toBe("compliance");
    expect(d.fieldPath).toBe("scenes[0].voiceover");
    expect(d.originalFullText).toBe("每天喝可以彻底降低血糖，特别是老年人。");
    // 每(0)天(1)喝(2)可(3)以(4)彻(5)底(6)降(7)低(8) — "彻底降低" starts at index 5
    expect(d.matchedSpan.start).toBe(5);
    expect(d.matchedSpan.end).toBe(9);
    expect(d.rewrittenFullText).toBe(rewrittenVoiceover);
    expect(d.rule).toBe("soften-blood-sugar");
    expect(d.reason).toBe("禁止承诺彻底治愈或量化降低指标");
  });
});

// ── 2. block single flag → rewrittenFullText is null ─────────────────────

describe("block flag", () => {
  it("delta has null rewrittenFullText and correct matchedSpan", () => {
    const plan = buildPlan();
    const planBeforeRewrite = structuredClone(plan);
    const report: ComplianceReport = {
      ...EMPTY_REPORT,
      blockingCount: 1,
      passed: false,
      flags: [makeBlockFlag()],
      rewrites: {}
    };

    const deltas = aggregateComplianceDeltas(report, EMPTY_DRIFT, planBeforeRewrite);

    expect(deltas).toHaveLength(1);
    const d = deltas[0];
    expect(d.severity).toBe("block");
    expect(d.rewrittenFullText).toBeNull();
    expect(d.originalFullText).toBe("三天根治高血压，无副作用！");
    // "根治" starts at index 2
    expect(d.matchedSpan.start).toBe(2);
    expect(d.matchedSpan.end).toBe(4);
  });
});

// ── 3. warn single flag → rewrittenFullText is null ───────────────────────

describe("warn flag", () => {
  it("delta has null rewrittenFullText and correct originalFullText from plan.title", () => {
    const plan = buildPlan({title: "彻底改善你的健康"});
    const planBeforeRewrite = structuredClone(plan);
    const report: ComplianceReport = {
      ...EMPTY_REPORT,
      warnCount: 1,
      flags: [makeWarnFlag({field: "title", fieldPath: "title", matchedText: "彻底"})],
      rewrites: {}
    };

    const deltas = aggregateComplianceDeltas(report, EMPTY_DRIFT, planBeforeRewrite);

    expect(deltas).toHaveLength(1);
    const d = deltas[0];
    expect(d.severity).toBe("warn");
    expect(d.rewrittenFullText).toBeNull();
    expect(d.originalFullText).toBe("彻底改善你的健康");
    expect(d.matchedSpan.start).toBe(0);
    expect(d.matchedSpan.end).toBe(2);
  });
});

// ── 4. same fieldPath, multiple flags → multiple deltas in order ──────────

describe("multiple flags on same field", () => {
  it("outputs one delta per flag, in flags array order", () => {
    const plan = buildPlan();
    const planBeforeRewrite = structuredClone(plan);
    const flag1 = makeSoftenFlag({ruleId: "rule-A", matchedText: "彻底降低"});
    const flag2 = makeWarnFlag({
      field: "scene.voiceover",
      fieldPath: "scenes[0].voiceover",
      ruleId: "rule-B",
      severity: "warn",
      matchedText: "特别是"
    });
    const report: ComplianceReport = {
      ...EMPTY_REPORT,
      softenCount: 1,
      warnCount: 1,
      flags: [flag1, flag2],
      rewrites: {"scenes[0].voiceover": "喝水有助于身体舒服，特别是老年人。"}
    };

    const deltas = aggregateComplianceDeltas(report, EMPTY_DRIFT, planBeforeRewrite);

    expect(deltas).toHaveLength(2);
    expect(deltas[0].rule).toBe("rule-A");
    expect(deltas[1].rule).toBe("rule-B");
  });
});

// ── 5. drift warning → correct shape ──────────────────────────────────────

describe("drift warning", () => {
  it("produces a drift delta with correct fieldPath, matchedSpan, and source", () => {
    const plan = buildPlan({
      scenes: [
        {
          id: "s-0",
          title: "场景一",
          summary: "",
          bullets: [],
          voiceover: "记得用分格药盒提前分好，吃饭后再来一勺。",
          imagePrompt: "药盒",
          durationInSeconds: 5,
          palette: {backgroundFrom: "#fff", backgroundTo: "#eee", text: "#000", accent: "#333"}
        }
      ]
    });
    const planBeforeRewrite = structuredClone(plan);
    const drift: DomainDriftReport = {
      domainId: "family-cooking",
      totalHits: 1,
      warnings: [
        {
          term: "分格药盒",
          sceneId: "s-0",
          field: "voiceover",
          owningDomainId: "senior-life"
        }
      ],
      passed: false
    };

    const deltas = aggregateComplianceDeltas(EMPTY_REPORT, drift, planBeforeRewrite);

    expect(deltas).toHaveLength(1);
    const d = deltas[0];
    expect(d.severity).toBe("drift");
    expect(d.source).toBe("drift");
    expect(d.fieldPath).toBe("scenes[0].voiceover");
    expect(d.field).toBe("scene.voiceover");
    expect(d.rule).toBe("foreign-term:分格药盒");
    expect(d.rewrittenFullText).toBeNull();
    expect(d.originalFullText).toBe("记得用分格药盒提前分好，吃饭后再来一勺。");
    // "分格药盒" starts at index 3
    expect(d.matchedSpan.start).toBe(3);
    expect(d.matchedSpan.end).toBe(7);
    expect(d.reason).toContain("senior-life");
  });
});

// ── 6. originalFullText comes from planBeforeRewrite, not post-rewrite plan ─

describe("deepClone timing invariant", () => {
  it("originalFullText reflects pre-rewrite text, not post-rewrite text", () => {
    const originalVoiceover = "每天补钙，腿脚更有力。";
    const rewrittenVoiceover = "每天走走路，腿脚更有力。";

    const plan = buildPlan({
      scenes: [
        {
          id: "s-0",
          title: "场景一",
          summary: "",
          bullets: [],
          voiceover: originalVoiceover,
          imagePrompt: "老人走路",
          durationInSeconds: 5,
          palette: {backgroundFrom: "#fff", backgroundTo: "#eee", text: "#000", accent: "#333"}
        }
      ]
    });

    // Simulate the correct producer.ts sequence: clone BEFORE rewrite
    const planBeforeRewrite = structuredClone(plan);

    // Now mutate the plan to simulate applyRewrites having run
    plan.scenes[0].voiceover = rewrittenVoiceover;

    const report: ComplianceReport = {
      ...EMPTY_REPORT,
      softenCount: 1,
      flags: [{
        field: "scene.voiceover",
        fieldPath: "scenes[0].voiceover",
        ruleId: "calcium-absorb",
        severity: "soften",
        matchedText: "补钙",
        reason: "保健品功效暗示"
      }],
      rewrites: {"scenes[0].voiceover": rewrittenVoiceover}
    };

    const deltas = aggregateComplianceDeltas(report, EMPTY_DRIFT, planBeforeRewrite);

    expect(deltas[0].originalFullText).toBe(originalVoiceover);
    expect(deltas[0].rewrittenFullText).toBe(rewrittenVoiceover);
    // They must be different — if planBeforeRewrite was taken after applyRewrites
    // these would be equal and the audit drawer would show no diff.
    expect(deltas[0].originalFullText).not.toBe(deltas[0].rewrittenFullText);
  });
});

// ── 7. readPath fails gracefully → delta is silently skipped ──────────────

describe("readFieldByPath fallback", () => {
  it("silently drops a delta when fieldPath does not resolve in the plan", () => {
    const plan = buildPlan();
    const planBeforeRewrite = structuredClone(plan);
    const badFlag: ComplianceFlag = {
      field: "scene.voiceover",
      fieldPath: "scenes[99].voiceover",  // out of bounds — no such scene
      ruleId: "block-cure",
      severity: "block",
      matchedText: "根治",
      reason: "治疗承诺"
    };
    const report: ComplianceReport = {
      ...EMPTY_REPORT,
      blockingCount: 1,
      passed: false,
      flags: [badFlag],
      rewrites: {}
    };

    // Must not throw; must return an empty array (not a delta with garbage data).
    const deltas = aggregateComplianceDeltas(report, EMPTY_DRIFT, planBeforeRewrite);
    expect(deltas).toHaveLength(0);
  });
});

// ── 8. Idempotency: same inputs → deeply equal output ─────────────────────

describe("idempotency", () => {
  it("produces deeply equal output on two calls with identical inputs", () => {
    const plan = buildPlan();
    const report: ComplianceReport = {
      ...EMPTY_REPORT,
      softenCount: 1,
      blockingCount: 1,
      flags: [makeSoftenFlag(), makeBlockFlag()],
      rewrites: {"scenes[0].voiceover": "喝水有助于身体舒服，特别是老年人。"}
    };
    const drift: DomainDriftReport = {
      domainId: "family-cooking",
      totalHits: 1,
      warnings: [{
        term: "分格药盒",
        sceneId: "s-0",
        field: "voiceover",
        owningDomainId: "senior-life"
      }],
      passed: false
    };

    // Use separate clones so the two calls don't share references.
    const clone1 = structuredClone(plan);
    const clone2 = structuredClone(plan);

    const result1 = aggregateComplianceDeltas(report, drift, clone1);
    const result2 = aggregateComplianceDeltas(report, drift, clone2);

    expect(result1).toEqual(result2);
  });
});
