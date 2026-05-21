import {describe, it, expect} from "vitest";
import {validateBundle, renderValidationSummary} from "../bundle-validator";
import type {SplitTitle} from "../title-splitter";

const goodSplit: SplitTitle = {
  displayTitle: "散步总膝盖酸",
  fullTitle: "散步总膝盖酸？记住这3个护膝小细节",
  hashtags: ["#护膝", "#中老年养生"],
};

describe("validateBundle", () => {
  it("fails when video missing", () => {
    const v = validateBundle({
      videoPath: "/nonexistent.mp4",
      thumbnailPath: undefined,
      primaryCover: null,
      alternateCovers: [],
      coverScore: null,
      splitTitle: goodSplit,
      description: "a description long enough to pass the minimum length check",
    });
    expect(v.level).toBe("fail");
    expect(v.required.video).toBe(false);
    expect(v.errors.some((e) => e.includes("video"))).toBe(true);
  });

  it("warns on short description when required pass", () => {
    // Mocking real file existence — use __filename so checkFileExists returns true
    const real = __filename;
    const v = validateBundle({
      videoPath: real,
      thumbnailPath: real,
      primaryCover: {variantId: "opener", path: real, sceneIdx: 0, title: "t", subtitle: "s"},
      alternateCovers: [],
      coverScore: null,
      splitTitle: goodSplit,
      description: "太短",
    });
    expect(v.level).toBe("warn");
    expect(v.quality.warnings.some((w) => w.includes("过短"))).toBe(true);
  });

  it("passes when everything clean", () => {
    const real = __filename;
    const v = validateBundle({
      videoPath: real,
      thumbnailPath: real,
      primaryCover: {variantId: "opener", path: real, sceneIdx: 0, title: "t", subtitle: "s"},
      alternateCovers: [
        {variantId: "problem", path: real, sceneIdx: 1, title: "t", subtitle: "s"},
      ],
      coverScore: null,
      splitTitle: goodSplit,
      description: "这是一段合适长度的简介文案，它覆盖主要痛点并给出行动指引，帮助中老年观众理解视频核心价值和实用方法。",
    });
    expect(v.level).toBe("pass");
    expect(v.errors).toHaveLength(0);
    expect(v.quality.warnings).toHaveLength(0);
  });
});

describe("renderValidationSummary", () => {
  it("renders a readable summary", () => {
    const real = __filename;
    const v = validateBundle({
      videoPath: real,
      thumbnailPath: real,
      primaryCover: {variantId: "opener", path: real, sceneIdx: 0, title: "t", subtitle: "s"},
      alternateCovers: [],
      coverScore: null,
      splitTitle: goodSplit,
      description: "合适长度的简介文案，覆盖主要痛点并给出行动指引。",
    });
    const summary = renderValidationSummary(v);
    expect(summary).toContain("Bundle 验收");
    expect(summary).toContain("displayTitle");
  });
});
