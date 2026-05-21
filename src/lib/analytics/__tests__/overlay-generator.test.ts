import {describe, it, expect} from "vitest";
import {generateOverlayActions} from "../overlay-generator";
import type {Pattern} from "../types";

const makePattern = (id: string, dimension: Pattern["dimension"], overrides: Partial<Pattern> = {}): Pattern => ({
  id,
  dimension,
  finding: "finding",
  topFrequency: 1,
  bottomFrequency: 0,
  multiplier: 5,
  supportingFeedIds: {top: ["t1", "t2"], bottom: []},
  recommendedAction: "do something",
  ...overrides,
});

describe("generateOverlayActions", () => {
  it("maps body-symptom pattern to upweight action", () => {
    const actions = generateOverlayActions([makePattern("hook_body_symptom__top_advantage", "hook")]);
    expect(actions).toHaveLength(1);
    expect(actions[0].operation).toBe("upweight-hook-factor");
    expect(actions[0].parameters.factor).toBe("bodyOrSymptom");
    expect(actions[0].status).toBe("proposed");
  });

  it("maps cta share-family pattern to pin-cta-strategy", () => {
    const actions = generateOverlayActions([makePattern("cta_share_family__top_advantage", "cta")]);
    expect(actions[0].operation).toBe("pin-cta-strategy");
    expect(actions[0].parameters.strategyId).toBe("child_sharing_v1");
  });

  it("deduplicates actions with same operation and factor", () => {
    const actions = generateOverlayActions([
      makePattern("hook_body_symptom__top_advantage", "hook", {multiplier: 5}),
      makePattern("hook_body_symptom__bottom_absence", "hook", {multiplier: Infinity}),
    ]);
    expect(actions).toHaveLength(1);
  });

  it("skips patterns with no mapping", () => {
    const actions = generateOverlayActions([
      makePattern("unknown_feature__top_advantage", "hook"),
    ]);
    expect(actions).toHaveLength(0);
  });
});
