import {describe, it, expect} from "vitest";
import {
  buildRetentionBuckets,
  buildSceneAlignment,
  deriveRootCauses,
  diagnoseVideo,
  type DeepRecord,
  type PlanSummary,
} from "../cliff-detector";

const BASELINES = {
  sTierCompletionRate: 12,
  medianShareRate: 1.0,
  firstDropCritical: 85,
};

const makeVideo = (overrides: Partial<DeepRecord> = {}): DeepRecord => ({
  feedId: "test_1",
  title: "测试视频",
  publishedAt: "2026-04-16",
  durationSec: 79,
  baseline: {views: 310, completionRate: 6.77, skipRate: 55.93, shares: 0},
  retention: {
    items: [
      {sec: 0, rate: 1.0},
      {sec: 15, rate: 0.154},
      {sec: 31, rate: 0.115},
      {sec: 47, rate: 0.087},
      {sec: 63, rate: 0.026},
      {sec: 79, rate: 0.0},
    ],
    videoLen: 79,
    maxLostRateSec: 15,
  },
  ...overrides,
});

describe("buildRetentionBuckets", () => {
  it("produces 6 buckets with drops computed from previous", () => {
    const items = makeVideo().retention!.items;
    const buckets = buildRetentionBuckets(items);
    expect(buckets).toHaveLength(6);
    expect(buckets[0].dropFromPrev).toBeNull();
    expect(buckets[1].dropFromPrev).toBeCloseTo(0.846, 3);
    expect(buckets[1].attributedLayer).toBe("hook");
    expect(buckets[5].attributedLayer).toBe("cta");
  });
});

describe("buildSceneAlignment", () => {
  it("returns null when no plan", () => {
    const buckets = buildRetentionBuckets(makeVideo().retention!.items);
    expect(buildSceneAlignment(buckets, null, 79)).toBeNull();
  });

  it("maps scenes to buckets and interpolates retention", () => {
    const buckets = buildRetentionBuckets(makeVideo().retention!.items);
    const plan: PlanSummary = {
      file: "test.json",
      scenes: [
        {voiceover: "你散步后总膝盖疼？", actualAudioDurationInSeconds: 5},
        {voiceover: "第一别猛走急停", actualAudioDurationInSeconds: 6},
        {voiceover: "第二别硬爬陡坡", actualAudioDurationInSeconds: 6},
        {voiceover: "第三别硬撑走太久", actualAudioDurationInSeconds: 7},
        {voiceover: "我们家就这么做", actualAudioDurationInSeconds: 5},
        {voiceover: "转给家人", actualAudioDurationInSeconds: 5},
      ],
    };
    const alignment = buildSceneAlignment(buckets, plan, 79);
    expect(alignment).not.toBeNull();
    expect(alignment!).toHaveLength(6);
    // First scene covers the hook cliff
    expect(alignment![0].startSec).toBe(0);
    expect(alignment![0].retentionStart).toBeCloseTo(1.0, 1);
    // Last scene ends at videoLen
    expect(alignment![5].endSec).toBeCloseTo(79, 0);
  });
});

describe("deriveRootCauses", () => {
  it("flags critical hook drop above 85%", () => {
    const buckets = buildRetentionBuckets([
      {sec: 0, rate: 1.0},
      {sec: 20, rate: 0.08},
      {sec: 40, rate: 0.05},
      {sec: 60, rate: 0.03},
      {sec: 80, rate: 0.01},
      {sec: 100, rate: 0},
    ]);
    const causes = deriveRootCauses(buckets, null);
    expect(causes[0].severity).toBe("critical");
    expect(causes[0].layer).toBe("hook");
  });

  it("returns empty when drops are all under threshold", () => {
    const buckets = buildRetentionBuckets([
      {sec: 0, rate: 1.0},
      {sec: 20, rate: 0.95},
      {sec: 40, rate: 0.9},
      {sec: 60, rate: 0.85},
      {sec: 80, rate: 0.8},
      {sec: 100, rate: 0.75},
    ]);
    const causes = deriveRootCauses(buckets, null);
    expect(causes).toHaveLength(0);
  });
});

describe("diagnoseVideo", () => {
  it("produces a complete diagnosis with benchmarks", () => {
    const video = makeVideo();
    const d = diagnoseVideo({
      video,
      plan: null,
      planFile: null,
      matchScore: 0,
      sourceShare: {sharePct: 0.32},
      baselines: BASELINES,
    });
    expect(d.feedId).toBe("test_1");
    expect(d.buckets).toHaveLength(6);
    expect(d.rootCauses.length).toBeGreaterThan(0);
    // Real hook drop is 84.6% → "high" (threshold for critical is 85%)
    expect(d.rootCauses[0].severity).toBe("high");
    expect(d.rootCauses[0].layer).toBe("hook");
    expect(d.benchmark.completionRateDelta).toBeCloseTo(-5.23, 1);
    expect(d.benchmark.shareRateDelta).toBeCloseTo(-0.68, 1);
  });
});
