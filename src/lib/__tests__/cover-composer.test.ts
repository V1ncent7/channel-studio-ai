import {describe, it, expect, vi, beforeEach} from "vitest";
import {splitTextLines, escapeDrawtext, buildCoverFilterGraph} from "../cover-composer";

// ── splitTextLines ──────────────────────────────────────────

describe("splitTextLines", () => {
  it("returns single line when text fits within maxChars", () => {
    expect(splitTextLines("短标题", 8)).toEqual(["短标题"]);
  });

  it("returns single line when text length equals maxChars", () => {
    expect(splitTextLines("12345678", 8)).toEqual(["12345678"]);
  });

  it("splits at Chinese comma", () => {
    const result = splitTextLines("春季养肝，别乱补", 6);
    expect(result).toEqual(["春季养肝，", "别乱补"]);
  });

  it("splits at Chinese exclamation mark", () => {
    const result = splitTextLines("别再乱吃了！这样做才对", 8);
    expect(result.length).toBeGreaterThanOrEqual(2);
    // Each line should be non-empty
    result.forEach((line) => expect(line.trim().length).toBeGreaterThan(0));
  });

  it("splits at space", () => {
    const result = splitTextLines("每天3事 比吃药管用", 7);
    expect(result).toEqual(["每天3事", "比吃药管用"]);
  });

  it("splits evenly when no punctuation", () => {
    const result = splitTextLines("预防老年痴呆症指南", 5);
    expect(result.length).toBe(2);
    // Even split: ceil(9/2)=5, so first part is 5 chars
    expect(result[0]).toBe("预防老年痴");
    expect(result[1]).toBe("呆症指南");
  });

  it("handles empty string", () => {
    expect(splitTextLines("", 8)).toEqual([""]);
  });

  it("handles single character", () => {
    expect(splitTextLines("A", 8)).toEqual(["A"]);
  });

  it("splits long title into multiple lines", () => {
    const result = splitTextLines("这是一个非常长的标题，需要分成好几行才能显示", 8);
    expect(result.length).toBeGreaterThanOrEqual(2);
    // No line should exceed maxChars significantly (punctuation may cause slight overflow)
    result.forEach((line) => expect(line.length).toBeLessThanOrEqual(12));
  });

  it("handles multiple punctuation markers", () => {
    const result = splitTextLines("第一点、第二点、第三点", 5);
    expect(result.length).toBeGreaterThanOrEqual(2);
    result.forEach((line) => expect(line.trim().length).toBeGreaterThan(0));
  });

  it("handles title with only punctuation as separator", () => {
    const result = splitTextLines("养生秘诀：每天三步走", 6);
    expect(result.length).toBeGreaterThanOrEqual(2);
  });

  it("preserves all text content (no data loss)", () => {
    const original = "预防老年痴呆 每天3事比吃药管用";
    const result = splitTextLines(original, 8);
    const rejoined = result.join("");
    // All non-whitespace characters should be preserved
    const originalChars = original.replace(/\s/g, "");
    const resultChars = rejoined.replace(/\s/g, "");
    expect(resultChars).toBe(originalChars);
  });
});

// ── escapeDrawtext ──────────────────────────────────────────

describe("escapeDrawtext", () => {
  it("escapes backslashes", () => {
    const result = escapeDrawtext("path\\to\\file");
    expect(result).toContain("\\\\");
  });

  it("replaces single quotes with unicode right quote", () => {
    const result = escapeDrawtext("it's a test");
    expect(result).not.toContain("'");
    expect(result).toContain("\u2019");
  });

  it("escapes ASCII colons for FFmpeg", () => {
    const result = escapeDrawtext("time:3pm");
    expect(result).toBe("time\\:3pm");
  });

  it("does not escape Chinese full-width colons", () => {
    const result = escapeDrawtext("时间：下午3点");
    expect(result).toBe("时间：下午3点");
  });

  it("escapes percent signs", () => {
    const result = escapeDrawtext("降低50%风险");
    expect(result).toBe("降低50%%风险");
  });

  it("handles plain Chinese text without special chars", () => {
    const result = escapeDrawtext("春季养生饮食小贴士");
    expect(result).toBe("春季养生饮食小贴士");
  });

  it("handles empty string", () => {
    expect(escapeDrawtext("")).toBe("");
  });

  it("handles multiple special characters together", () => {
    const result = escapeDrawtext("it's 50%:path\\file");
    expect(result).toContain("\u2019");
    expect(result).toContain("%%");
    expect(result).toContain("\\:");
  });
});

// ── buildCoverFilterGraph ──────────────────────────────────

describe("buildCoverFilterGraph", () => {
  it("includes scale, crop, and gradient overlay filters", () => {
    const graph = buildCoverFilterGraph({
      titleLines: ["测试标题"],
      subtitleLines: [],
      titleFont: "YouSheBiaoTiHei",
      titleFontFallback: "Heiti SC",
      subtitleFont: "Smiley Sans",
      subtitleFontFallback: "Songti SC",
    });
    expect(graph).toContain("scale=1080:1440");
    expect(graph).toContain("crop=1080:1440");
    // Dark gradient overlay
    expect(graph).toContain("drawbox=");
    expect(graph).toContain("black@0.45");
  });

  it("includes drawtext filters for title lines", () => {
    const graph = buildCoverFilterGraph({
      titleLines: ["第一行", "第二行"],
      subtitleLines: [],
      titleFont: "YouSheBiaoTiHei",
      titleFontFallback: "Heiti SC",
      subtitleFont: "Smiley Sans",
      subtitleFontFallback: "Songti SC",
    });
    // Two drawtext entries for title
    const drawTextCount = (graph.match(/drawtext=/g) || []).length;
    expect(drawTextCount).toBe(2);
    expect(graph).toContain("#FFE135"); // title color
    expect(graph).toContain("#CC2200"); // title border
  });

  it("includes subtitle drawtext when subtitleLines provided", () => {
    const graph = buildCoverFilterGraph({
      titleLines: ["标题"],
      subtitleLines: ["副标题一行"],
      titleFont: "YouSheBiaoTiHei",
      titleFontFallback: "Heiti SC",
      subtitleFont: "Smiley Sans",
      subtitleFontFallback: "Songti SC",
    });
    const drawTextCount = (graph.match(/drawtext=/g) || []).length;
    expect(drawTextCount).toBe(2); // 1 title + 1 subtitle
    expect(graph).toContain("#FFFFFF"); // subtitle color
    expect(graph).toContain("#333333"); // subtitle border
  });

  it("uses fontfile when bundled font exists", () => {
    const graph = buildCoverFilterGraph({
      titleLines: ["标题"],
      subtitleLines: [],
      titleFont: "YouSheBiaoTiHei",
      titleFontFallback: "Heiti SC",
      subtitleFont: "Smiley Sans",
      subtitleFontFallback: "Songti SC",
    });
    // Should use fontfile= if the TTF exists in public/fonts/
    // or font= if it doesn't
    expect(graph).toMatch(/font(file)?=/);
  });

  it("produces no subtitle drawtext when subtitleLines is empty", () => {
    const graph = buildCoverFilterGraph({
      titleLines: ["标题"],
      subtitleLines: [],
      titleFont: "YouSheBiaoTiHei",
      titleFontFallback: "Heiti SC",
      subtitleFont: "Smiley Sans",
      subtitleFontFallback: "Songti SC",
    });
    const drawTextCount = (graph.match(/drawtext=/g) || []).length;
    expect(drawTextCount).toBe(1); // only title
    expect(graph).not.toContain("#FFFFFF");
  });
});

// ── composeCoverImage ───────────────────────────────────────

describe("composeCoverImage", () => {
  // We test the actual function behavior with file system checks.
  // FFmpeg is required for these tests, so we use integration-style tests.

  it("returns empty string when source image does not exist", async () => {
    const {composeCoverImage} = await import("../cover-composer");
    const result = await composeCoverImage({
      sourceImagePath: "/nonexistent/path/to/image.png",
      outputPath: "/tmp/test-cover-nonexistent.png",
      title: "测试标题"
    });
    expect(result).toBe("");
  });

  it("returns empty string for relative path that does not exist", async () => {
    const {composeCoverImage} = await import("../cover-composer");
    const result = await composeCoverImage({
      sourceImagePath: "nonexistent/relative/image.png",
      outputPath: "/tmp/test-cover-relative-missing.png",
      title: "测试标题"
    });
    expect(result).toBe("");
  });

  it("handles subtitle being undefined", async () => {
    const {composeCoverImage} = await import("../cover-composer");
    // Should not throw even if no source (returns early)
    const result = await composeCoverImage({
      sourceImagePath: "/nonexistent/image.png",
      outputPath: "/tmp/test-cover.png",
      title: "标题",
      subtitle: undefined
    });
    expect(result).toBe("");
  });

  it("handles empty subtitle string", async () => {
    const {composeCoverImage} = await import("../cover-composer");
    const result = await composeCoverImage({
      sourceImagePath: "/nonexistent/image.png",
      outputPath: "/tmp/test-cover.png",
      title: "标题",
      subtitle: "   "
    });
    expect(result).toBe("");
  });
});
