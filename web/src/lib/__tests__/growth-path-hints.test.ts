/**
 * @vitest-environment happy-dom
 *
 * M3+ Tier-2 sample-input flow — growth-path hint contract tests.
 *
 * The hint generator is pure (info → strings), so these are unit-level
 * checks against the three growth tiers + edge cases. The thresholds
 * (10 / 30) match `src/domains/types.ts` GROWTH_THRESHOLDS — if either
 * file changes, both should change in lockstep.
 */

import {describe, expect, it} from "vitest";
import {
  getComposePlaceholder,
  getGrowthHint,
  getKanbanEmptyHint,
  GROWTH_THRESHOLDS
} from "../growth-path-hints";
import type {ClientDomainInfo} from "../../types/api";

const mkInfo = (
  override: Partial<ClientDomainInfo["capabilities"]> = {}
): ClientDomainInfo => ({
  id: "test-domain",
  label: "测试域",
  topicTemplateCount: 5,
  safeTopicCount: 5,
  blockedTopicCount: 0,
  complianceRuleCount: 10,
  capabilities: {
    redoFromData: false,
    hasAnalyticsDashboard: false,
    aiTopicSuggestion: false,
    llmTopicClassifier: false,
    ...override
  }
});

describe("getGrowthHint — tier derivation", () => {
  it("treats missing publishedSampleCount as cold-start with 0 samples", () => {
    const hint = getGrowthHint(mkInfo({}));
    expect(hint.tier).toBe("cold-start");
    expect(hint.current).toBe(0);
    expect(hint.remaining).toBe(GROWTH_THRESHOLDS.warmingUpAt);
    expect(hint.aiSuggestUsable).toBe(false);
  });

  it("treats undefined info as cold-start (safe default)", () => {
    const hint = getGrowthHint(undefined);
    expect(hint.tier).toBe("cold-start");
    expect(hint.current).toBe(0);
  });

  it("classifies 0-9 samples as cold-start", () => {
    expect(getGrowthHint(mkInfo({publishedSampleCount: 0})).tier).toBe("cold-start");
    expect(getGrowthHint(mkInfo({publishedSampleCount: 5})).tier).toBe("cold-start");
    expect(getGrowthHint(mkInfo({publishedSampleCount: 9})).tier).toBe("cold-start");
  });

  it("classifies 10-29 samples as warming-up", () => {
    expect(getGrowthHint(mkInfo({publishedSampleCount: 10})).tier).toBe("warming-up");
    expect(getGrowthHint(mkInfo({publishedSampleCount: 19})).tier).toBe("warming-up");
    expect(getGrowthHint(mkInfo({publishedSampleCount: 29})).tier).toBe("warming-up");
  });

  it("classifies 30+ samples as production", () => {
    expect(getGrowthHint(mkInfo({publishedSampleCount: 30})).tier).toBe("production");
    expect(getGrowthHint(mkInfo({publishedSampleCount: 100})).tier).toBe("production");
  });

  it("respects explicit growthTier override (backend authoritative)", () => {
    // Backend can flip a domain to production even with <30 samples for
    // manual promotion. The hint generator must respect that.
    const hint = getGrowthHint(
      mkInfo({publishedSampleCount: 5, growthTier: "production"})
    );
    expect(hint.tier).toBe("production");
    expect(hint.aiSuggestUsable).toBe(true);
  });
});

describe("getGrowthHint — remaining + AI usable flag per tier", () => {
  it("cold-start: remaining counts up to warmingUpAt threshold", () => {
    const hint = getGrowthHint(mkInfo({publishedSampleCount: 3}));
    expect(hint.remaining).toBe(GROWTH_THRESHOLDS.warmingUpAt - 3);
  });

  it("warming-up: remaining counts up to productionAt threshold", () => {
    const hint = getGrowthHint(mkInfo({publishedSampleCount: 15}));
    expect(hint.remaining).toBe(GROWTH_THRESHOLDS.productionAt - 15);
  });

  it("production: remaining is null (no further tier)", () => {
    expect(getGrowthHint(mkInfo({publishedSampleCount: 50})).remaining).toBeNull();
  });

  it("only warming-up + production have aiSuggestUsable=true", () => {
    expect(getGrowthHint(mkInfo({publishedSampleCount: 0})).aiSuggestUsable).toBe(false);
    expect(getGrowthHint(mkInfo({publishedSampleCount: 15})).aiSuggestUsable).toBe(true);
    expect(getGrowthHint(mkInfo({publishedSampleCount: 40})).aiSuggestUsable).toBe(true);
  });

  it("only production has analyticsMeaningful=true", () => {
    expect(getGrowthHint(mkInfo({publishedSampleCount: 0})).analyticsMeaningful).toBe(false);
    expect(getGrowthHint(mkInfo({publishedSampleCount: 15})).analyticsMeaningful).toBe(false);
    expect(getGrowthHint(mkInfo({publishedSampleCount: 40})).analyticsMeaningful).toBe(true);
  });
});

describe("getGrowthHint — copy quality", () => {
  it("longGuidance always mentions current + threshold numbers", () => {
    const hint = getGrowthHint(mkInfo({publishedSampleCount: 5}));
    expect(hint.longGuidance).toContain("5");
    expect(hint.longGuidance).toContain(String(GROWTH_THRESHOLDS.warmingUpAt));
  });

  it("shortLabel stays under 5 chars", () => {
    for (const count of [0, 5, 10, 25, 30, 100]) {
      const hint = getGrowthHint(mkInfo({publishedSampleCount: count}));
      expect(hint.shortLabel.length).toBeLessThanOrEqual(4);
    }
  });
});

describe("getComposePlaceholder", () => {
  it("appends sample count suffix when cold-start", () => {
    const result = getComposePlaceholder(
      mkInfo({publishedSampleCount: 3}),
      "输入主题…"
    );
    expect(result).toContain("输入主题…");
    expect(result).toContain("冷启动期");
    expect(result).toContain("3");
  });

  it("returns plain placeholder when warming-up or production", () => {
    expect(
      getComposePlaceholder(mkInfo({publishedSampleCount: 15}), "输入主题…")
    ).toBe("输入主题…");
    expect(
      getComposePlaceholder(mkInfo({publishedSampleCount: 50}), "输入主题…")
    ).toBe("输入主题…");
  });

  it("returns default placeholder when info is undefined", () => {
    expect(getComposePlaceholder(undefined, "输入主题…")).toBe("输入主题…");
  });
});

describe("getKanbanEmptyHint", () => {
  it("returns multi-line guidance for cold-start", () => {
    const hint = getKanbanEmptyHint(mkInfo({publishedSampleCount: 0}));
    expect(hint).toBeTruthy();
    expect(hint).toContain("冷启动期");
    expect(hint!.split("\n").length).toBeGreaterThanOrEqual(2);
  });

  it("returns multi-line guidance for warming-up", () => {
    const hint = getKanbanEmptyHint(mkInfo({publishedSampleCount: 15}));
    expect(hint).toBeTruthy();
    expect(hint).toContain("预热期");
  });

  it("returns null for production (no banner needed)", () => {
    expect(getKanbanEmptyHint(mkInfo({publishedSampleCount: 50}))).toBeNull();
  });
});
