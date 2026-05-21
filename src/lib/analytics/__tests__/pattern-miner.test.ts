import {describe, it, expect} from "vitest";
import {minePatterns, type PlanSummaryForMining} from "../pattern-miner";
import type {VideoDiagnosis} from "../types";

const makeDiagnosis = (feedId: string, views: number, planFile: string): VideoDiagnosis => ({
  feedId,
  title: `video ${feedId}`,
  publishedAt: "2026-04-16",
  durationSec: 80,
  views,
  completionRate: 10,
  shareRate: 1,
  skipRate: 60,
  buckets: [],
  sceneAlignment: null,
  rootCauses: [],
  benchmark: {completionRateDelta: 0, firstDropDelta: 0, shareRateDelta: 0},
  planFile,
  matchScore: 5,
});

const makePlan = (id: string, overrides: Partial<PlanSummaryForMining> = {}): PlanSummaryForMining => ({
  file: id,
  title: "普通标题",
  hook: "普通开头",
  callToAction: "欢迎关注",
  scenes: [{voiceover: "长长长长长长长长长长长长长长长长长长长长长长长长长"}],
  ...overrides,
});

describe("minePatterns", () => {
  it("detects Top-advantage when top videos share a feature that bottom lacks", () => {
    const diagnoses = [
      makeDiagnosis("top1", 500, "top1.json"),
      makeDiagnosis("top2", 400, "top2.json"),
      makeDiagnosis("top3", 350, "top3.json"),
      makeDiagnosis("bot1", 200, "bot1.json"),
      makeDiagnosis("bot2", 150, "bot2.json"),
      makeDiagnosis("bot3", 70, "bot3.json"),
    ];
    const plans = new Map<string, PlanSummaryForMining>([
      ["top1.json", makePlan("top1.json", {hook: "吃了钙片还总膝盖发酸？3个小妙招", callToAction: "收藏，转给爸妈"})],
      ["top2.json", makePlan("top2.json", {hook: "你家餐桌常吃的菜伤肾又伤胃？5种", callToAction: "转发给家人"})],
      ["top3.json", makePlan("top3.json", {hook: "谷雨时节别乱养，3件事", callToAction: "转发给家人", title: "谷雨时节别乱养"})],
      ["bot1.json", makePlan("bot1.json", {hook: "春天过敏怎么办", callToAction: "欢迎关注"})],
      ["bot2.json", makePlan("bot2.json", {hook: "失眠烦恼", callToAction: "点个赞"})],
      ["bot3.json", makePlan("bot3.json", {hook: "养生常识", callToAction: "留言讨论"})],
    ]);

    const patterns = minePatterns({diagnoses, plans, topN: 3});
    expect(patterns.length).toBeGreaterThan(0);

    // Should detect body_symptom + share_family patterns
    const ids = patterns.map((p) => p.id);
    expect(ids.some((id) => id.startsWith("hook_body_symptom"))).toBe(true);
    expect(ids.some((id) => id.startsWith("cta_share_family"))).toBe(true);

    // Top feedIds should be cited
    const bodyPattern = patterns.find((p) => p.id.startsWith("hook_body_symptom"));
    expect(bodyPattern?.supportingFeedIds.top.length).toBeGreaterThanOrEqual(2);
  });

  it("returns empty when no significant difference", () => {
    const diagnoses = [
      makeDiagnosis("v1", 300, "v1.json"),
      makeDiagnosis("v2", 200, "v2.json"),
      makeDiagnosis("v3", 100, "v3.json"),
    ];
    const plans = new Map<string, PlanSummaryForMining>([
      ["v1.json", makePlan("v1.json")],
      ["v2.json", makePlan("v2.json")],
      ["v3.json", makePlan("v3.json")],
    ]);
    const patterns = minePatterns({diagnoses, plans, topN: 1});
    expect(patterns).toHaveLength(0);
  });
});
