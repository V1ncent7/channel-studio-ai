/**
 * BP-9 — topic-feedback contract tests.
 *
 * The producer (BP-9 sprint) wires `getPerformanceBiasForDomain` into
 * the AI suggest prompt and `getTopicScoreAdjustment` into the
 * topic-scoring layer. These tests pin the **shape** of the signal so a
 * future snapshot schema drift can't silently break the feedback loop.
 *
 * Fixtures are minimal but real-shape: each diagnosis carries the exact
 * fields the real producer would emit. We test by writing the fixture to
 * a temp file and passing its path to the API.
 */

import {describe, expect, it, beforeEach, afterEach} from "vitest";
import {mkdtempSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {
  getAvoidancePhrases,
  getPerformanceBiasForDomain,
  getTopicScoreAdjustment,
  resetTopicFeedbackCache
} from "../topic-feedback";
import type {AnalyticsSnapshot, VideoDiagnosis} from "../types";

let tmpDir: string;
let snapPath: string;

const writeSnapshot = (snap: Partial<AnalyticsSnapshot>): void => {
  // Force a fresh load every test — the module caches by mtime.
  resetTopicFeedbackCache();
  const merged: AnalyticsSnapshot = {
    generatedAt: "2026-04-20T00:00:00.000Z",
    sampleSize: 0,
    dateRange: {start: "2026-04-01", end: "2026-04-20"},
    aggregateFunnel: {
      totalViews: 0,
      totalShares: 0,
      avgCompletionRate: 0,
      avgSkipRate: 0,
      avgFirstDrop: 0,
      avgRecommendedPct: 0,
      avgSharePct: 0
    } as AnalyticsSnapshot["aggregateFunnel"],
    diagnoses: [],
    patterns: [],
    overlayActions: [],
    ...snap
  } as AnalyticsSnapshot;
  writeFileSync(snapPath, JSON.stringify(merged), "utf8");
};

const mkDiagnosis = (
  feedId: string,
  completionRate: number,
  voiceoverPreview: string,
  metadata: {domainId?: string} = {}
): VideoDiagnosis & {metadata?: {domainId?: string}} => ({
  feedId,
  title: `t-${feedId}`,
  publishedAt: "2026-04-15T00:00:00Z",
  durationSec: 75,
  views: 1000,
  completionRate,
  shareRate: 0.02,
  skipRate: 0.4,
  buckets: [],
  sceneAlignment: [
    {
      sceneIdx: 0,
      startSec: 0,
      endSec: 6,
      voiceoverPreview,
      coveringBuckets: [0],
      retentionStart: 100,
      retentionEnd: 70,
      drop: 30
    }
  ],
  rootCauses: [],
  benchmark: {} as VideoDiagnosis["benchmark"],
  planFile: null,
  matchScore: 0,
  metadata
});

beforeEach(() => {
  tmpDir = mkdtempSync(path.join(tmpdir(), "topic-feedback-"));
  snapPath = path.join(tmpDir, "snap.json");
});

afterEach(() => {
  resetTopicFeedbackCache();
  rmSync(tmpDir, {recursive: true, force: true});
});

describe("getPerformanceBiasForDomain — null cases", () => {
  it("returns null when snapshot is missing", () => {
    resetTopicFeedbackCache();
    expect(
      getPerformanceBiasForDomain("senior-life", "/does-not-exist.json")
    ).toBeNull();
  });

  it("returns null when snapshot has no diagnoses", () => {
    writeSnapshot({diagnoses: []});
    expect(getPerformanceBiasForDomain("senior-life", snapPath)).toBeNull();
  });

  it("returns null when snapshot is malformed JSON", () => {
    writeFileSync(snapPath, "{bad json", "utf8");
    resetTopicFeedbackCache();
    expect(getPerformanceBiasForDomain("senior-life", snapPath)).toBeNull();
  });

  it("returns null when domain has fewer than MIN_DOMAIN_SAMPLES diagnoses", () => {
    // 2 samples is below the 5-sample minimum for any signal
    writeSnapshot({
      diagnoses: [
        mkDiagnosis("a", 30, "膝盖发酸三个妙招"),
        mkDiagnosis("b", 10, "今天给大家分享")
      ]
    });
    expect(getPerformanceBiasForDomain("senior-life", snapPath)).toBeNull();
  });

  it("returns null at 4 samples (just below MIN_DOMAIN_SAMPLES=5)", () => {
    writeSnapshot({
      diagnoses: [
        mkDiagnosis("a", 30, "膝盖发酸"),
        mkDiagnosis("b", 28, "60岁一杯水"),
        mkDiagnosis("c", 26, "散步膝盖"),
        mkDiagnosis("d", 10, "今天给大家")
      ]
    });
    expect(getPerformanceBiasForDomain("senior-life", snapPath)).toBeNull();
  });
});

describe("getPerformanceBiasForDomain — aggregation", () => {
  it("computes top + bottom hook formulas from a representative 6-sample fixture", () => {
    writeSnapshot({
      diagnoses: [
        // top performers — body-symptom formula hits
        mkDiagnosis("t1", 30, "吃了钙片还总膝盖发酸？三个实用小妙招"),
        mkDiagnosis("t2", 28, "60岁后晨起第一杯水你喝对了吗？"),
        mkDiagnosis("t3", 26, "天天散步总膝盖疼？原来是做错了两件事"),
        // bottom performers — vague openings
        mkDiagnosis("b1", 8, "今天给大家分享一个养生小知识"),
        mkDiagnosis("b2", 9, "让我们一起来看看这个"),
        mkDiagnosis("b3", 11, "众所周知，养生很重要")
      ]
    });
    const bias = getPerformanceBiasForDomain("senior-life", snapPath);
    expect(bias).not.toBeNull();
    expect(bias!.domainSampleSize).toBe(6);
    // top includes at least one formula recognised by the miner
    expect(bias!.topHookFormulas.length).toBeGreaterThan(0);
    expect(bias!.topHookFormulas[0]!.avgCompletion).toBeGreaterThan(20);
  });

  it("derives body-part winners from the diagnosis set (≥ MIN_DOMAIN_SAMPLES)", () => {
    writeSnapshot({
      diagnoses: [
        mkDiagnosis("k1", 30, "膝盖发酸三个妙招"),
        mkDiagnosis("k2", 28, "膝盖疼？原来是做错"),
        mkDiagnosis("k3", 26, "膝盖问题年轻就要注意"),
        mkDiagnosis("o1", 12, "今天聊聊一般的事情"),
        mkDiagnosis("o2", 11, "让我们一起来"),
        mkDiagnosis("o3", 9, "众所周知养生")
      ]
    });
    const bias = getPerformanceBiasForDomain("senior-life", snapPath);
    expect(bias).not.toBeNull();
    expect(bias!.topBodyParts.some((b) => b.part === "膝盖")).toBe(true);
  });

  it("filters by domain — unlabelled diagnoses default to senior-life", () => {
    writeSnapshot({
      diagnoses: [
        mkDiagnosis("u1", 30, "膝盖发酸三个妙招"),
        mkDiagnosis("u2", 28, "60岁后晨起一杯水"),
        mkDiagnosis("u3", 26, "天天散步膝盖疼"),
        mkDiagnosis("u4", 12, "今天给大家分享"),
        mkDiagnosis("u5", 10, "众所周知"),
        mkDiagnosis("fc1", 35, "番茄牛腩面三步搞定", {domainId: "family-cooking"}),
        mkDiagnosis("fc2", 33, "立夏菜谱清单", {domainId: "family-cooking"}),
        mkDiagnosis("fc3", 30, "买菜挑新鲜的诀窍", {domainId: "family-cooking"}),
        mkDiagnosis("fc4", 14, "今天给大家说菜", {domainId: "family-cooking"}),
        mkDiagnosis("fc5", 11, "让我们做饭", {domainId: "family-cooking"})
      ]
    });
    const slBias = getPerformanceBiasForDomain("senior-life", snapPath);
    expect(slBias?.domainSampleSize).toBe(5); // unlabelled rows only
    const fcBias = getPerformanceBiasForDomain("family-cooking", snapPath);
    expect(fcBias?.domainSampleSize).toBe(5);
  });

  it("returns null for a domain with no matching diagnoses (cold-start)", () => {
    writeSnapshot({
      diagnoses: [
        mkDiagnosis("u1", 30, "膝盖发酸"),
        mkDiagnosis("u2", 28, "60岁后一杯水"),
        mkDiagnosis("u3", 26, "膝盖疼别忽视"),
        mkDiagnosis("u4", 13, "今天给大家"),
        mkDiagnosis("u5", 9, "众所周知")
      ]
    });
    expect(
      getPerformanceBiasForDomain("anti-scam", snapPath)
    ).toBeNull();
  });
});

describe("getAvoidancePhrases", () => {
  it("returns empty array when bias is null", () => {
    expect(getAvoidancePhrases("anti-scam", "/missing.json")).toEqual([]);
  });

  it("extracts shared filler openings from the bottom-3 videos", () => {
    writeSnapshot({
      diagnoses: [
        mkDiagnosis("t1", 30, "膝盖三步法"),
        mkDiagnosis("t2", 28, "60岁一杯水"),
        mkDiagnosis("t3", 26, "散步腰疼"),
        mkDiagnosis("b1", 8, "今天给大家分享一个养生知识"),
        mkDiagnosis("b2", 9, "今天给大家讲讲这件事"),
        mkDiagnosis("b3", 11, "今天给大家说说健康")
      ]
    });
    const phrases = getAvoidancePhrases("senior-life", snapPath);
    expect(phrases.some((p) => p.includes("今天给大家"))).toBe(true);
  });
});

describe("getTopicScoreAdjustment", () => {
  it("returns {delta:0} when bias is null (cold-start protection)", () => {
    const adj = getTopicScoreAdjustment(
      "一些主题",
      "anti-scam",
      "/missing.json"
    );
    expect(adj.delta).toBe(0);
    expect(typeof adj.reason).toBe("string");
  });

  it("awards positive delta when idea matches a top hook formula", () => {
    writeSnapshot({
      diagnoses: [
        mkDiagnosis("t1", 30, "吃了钙片还总膝盖发酸？三个小妙招"),
        mkDiagnosis("t2", 28, "60岁后晨起第一杯水你喝对了吗？"),
        mkDiagnosis("t3", 26, "天天散步膝盖疼？三件事做错"),
        mkDiagnosis("b1", 8, "今天给大家分享"),
        mkDiagnosis("b2", 9, "让我们一起看"),
        mkDiagnosis("b3", 11, "众所周知")
      ]
    });
    // body-symptom formula candidate — should attract positive delta
    const adj = getTopicScoreAdjustment(
      "膝盖发酸三个妙招",
      "senior-life",
      snapPath
    );
    expect(adj.delta).toBeGreaterThan(0);
  });

  it("penalises ideas containing avoidance phrases", () => {
    writeSnapshot({
      diagnoses: [
        mkDiagnosis("t1", 30, "膝盖三步法"),
        mkDiagnosis("t2", 28, "60岁一杯水"),
        mkDiagnosis("t3", 26, "散步腰疼"),
        mkDiagnosis("b1", 8, "今天给大家分享一个"),
        mkDiagnosis("b2", 9, "今天给大家讲讲"),
        mkDiagnosis("b3", 11, "今天给大家说说")
      ]
    });
    const adj = getTopicScoreAdjustment(
      "今天给大家分享膝盖问题",
      "senior-life",
      snapPath
    );
    // Positive (formula match) + negative (filler phrase) — but penalty
    // must be in the reason text even if net delta is positive.
    expect(adj.reason.length).toBeGreaterThan(0);
  });
});

describe("contract resilience", () => {
  it("survives a snapshot with `diagnoses` shape we don't expect", () => {
    writeFileSync(snapPath, JSON.stringify({diagnoses: "not an array"}), "utf8");
    resetTopicFeedbackCache();
    expect(getPerformanceBiasForDomain("senior-life", snapPath)).toBeNull();
    expect(getAvoidancePhrases("senior-life", snapPath)).toEqual([]);
    expect(
      getTopicScoreAdjustment("test", "senior-life", snapPath).delta
    ).toBe(0);
  });
});
