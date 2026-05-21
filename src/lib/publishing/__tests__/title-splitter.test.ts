import {describe, it, expect} from "vitest";
import {
  extractHashtags,
  pickDisplayCut,
  splitTitle,
  validateSplitTitle,
} from "../title-splitter";

describe("extractHashtags", () => {
  it("extracts multiple distinct tags", () => {
    expect(extractHashtags("xxx #护膝 #中老年养生 #散步")).toEqual([
      "#护膝",
      "#中老年养生",
      "#散步",
    ]);
  });

  it("deduplicates", () => {
    expect(extractHashtags("#a #a #b")).toEqual(["#a", "#b"]);
  });

  it("returns empty when no tags", () => {
    expect(extractHashtags("散步总膝盖酸")).toEqual([]);
  });
});

describe("pickDisplayCut", () => {
  it("cuts at question mark in window", () => {
    const title = "散步总膝盖酸？3 招护膝小细节，别再伤膝了";
    const cut = pickDisplayCut(title);
    expect(title.slice(0, cut)).toBe("散步总膝盖酸？");
  });

  it("falls back to hard cut at 15", () => {
    const title = "一二三四五六七八九十零零零零零零零零零零零";
    expect(pickDisplayCut(title)).toBe(15);
  });

  it("returns full length when short enough", () => {
    expect(pickDisplayCut("散步护膝三招")).toBe(6);
  });
});

describe("splitTitle", () => {
  it("splits a real WeChat-style title with hashtags", () => {
    const raw =
      "散步总膝盖发酸？记住这3个护膝小细节，不用麻烦儿女自己就能做到 #中老年养生 #护膝 #健康生活";
    const s = splitTitle(raw);
    expect(s.hashtags).toEqual(["#中老年养生", "#护膝", "#健康生活"]);
    expect(s.fullTitle.includes("#")).toBe(false);
    expect(s.displayTitle.length).toBeGreaterThanOrEqual(6);
    expect(s.displayTitle.length).toBeLessThanOrEqual(15);
    expect(s.fullTitle.startsWith(s.displayTitle)).toBe(true);
  });

  it("uses fallback hashtags when title has none", () => {
    const s = splitTitle("散步总膝盖酸的3个护膝方法啊啊啊", ["#护膝", "#养生"]);
    expect(s.hashtags).toEqual(["#护膝", "#养生"]);
  });

  it("strips trailing punct from displayTitle but keeps prefix relation", () => {
    const raw = "春天总乏力嘴发苦？几招养肝小方法";
    const s = splitTitle(raw);
    expect(s.fullTitle.startsWith(s.displayTitle)).toBe(true);
    expect(s.displayTitle.endsWith("？")).toBe(false);
  });
});

describe("validateSplitTitle", () => {
  it("passes a good split", () => {
    const warnings = validateSplitTitle({
      displayTitle: "散步总膝盖酸",
      fullTitle: "散步总膝盖酸？记住这3个护膝小细节",
      hashtags: ["#护膝", "#养生"],
    });
    expect(warnings).toEqual([]);
  });

  it("warns on short displayTitle", () => {
    const warnings = validateSplitTitle({
      displayTitle: "短",
      fullTitle: "短的标题",
      hashtags: ["#a", "#b"],
    });
    expect(warnings.some((w) => w.includes("过短"))).toBe(true);
  });

  it("warns when hashtags missing", () => {
    const warnings = validateSplitTitle({
      displayTitle: "散步总膝盖酸",
      fullTitle: "散步总膝盖酸？记住这3个护膝小细节",
      hashtags: [],
    });
    expect(warnings.some((w) => w.includes("hashtags 数量过少"))).toBe(true);
  });
});
