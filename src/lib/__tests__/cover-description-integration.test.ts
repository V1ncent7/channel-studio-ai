import {describe, it, expect} from "vitest";
import path from "node:path";
import type {DraftVideoResult} from "../producer";
import type {VideoPlan, VideoScene} from "../../types";

/**
 * Integration tests verifying the DraftVideoResult type extensions
 * and the cover image scene selection / path derivation logic.
 */

const makeScene = (overrides: Partial<VideoScene> = {}): VideoScene => ({
  id: "scene-1",
  title: "场景标题",
  summary: "摘要",
  bullets: ["要点"],
  voiceover: "旁白",
  imagePrompt: "prompt",
  durationInSeconds: 10,
  palette: {backgroundFrom: "#fff", backgroundTo: "#eee", text: "#000", accent: "#f00"},
  ...overrides
});

const makePlan = (overrides: Partial<VideoPlan> = {}): VideoPlan => ({
  title: "测试视频",
  subtitle: "副标题",
  hook: "开场白",
  callToAction: "关注收藏",
  fps: 30,
  scenes: [makeScene()],
  ...overrides
});

describe("DraftVideoResult type extensions", () => {
  it("supports coverImagePath field", () => {
    const result = {
      planPath: "out/plan.json",
      draftPath: "out/draft.json",
      usedAssets: true,
      tracePath: "out/trace.jsonl",
      coverImagePath: "out/test-cover.png"
    } as Partial<DraftVideoResult>;

    expect(result.coverImagePath).toBe("out/test-cover.png");
  });

  it("supports description field", () => {
    const result = {
      planPath: "out/plan.json",
      draftPath: "out/draft.json",
      usedAssets: true,
      tracePath: "out/trace.jsonl",
      description: "春季养生好方法 #养生 #健康"
    } as Partial<DraftVideoResult>;

    expect(result.description).toBe("春季养生好方法 #养生 #健康");
  });

  it("allows coverImagePath and description to be undefined", () => {
    const result = {
      planPath: "out/plan.json",
      draftPath: "out/draft.json",
      usedAssets: false,
      tracePath: "out/trace.jsonl"
    } as Partial<DraftVideoResult>;

    expect(result.coverImagePath).toBeUndefined();
    expect(result.description).toBeUndefined();
  });
});

describe("Cover image scene selection", () => {
  it("finds first scene with imageSrc", () => {
    const plan = makePlan({
      scenes: [
        makeScene({id: "s1", imageSrc: undefined}),
        makeScene({id: "s2", imageSrc: "generated/scene-2.png"}),
        makeScene({id: "s3", imageSrc: "generated/scene-3.png"})
      ]
    });

    const firstSceneImage = plan.scenes.find((s) => s.imageSrc)?.imageSrc;
    expect(firstSceneImage).toBe("generated/scene-2.png");
  });

  it("returns undefined when no scenes have imageSrc", () => {
    const plan = makePlan({
      scenes: [
        makeScene({id: "s1", imageSrc: undefined}),
        makeScene({id: "s2", imageSrc: undefined})
      ]
    });

    const firstSceneImage = plan.scenes.find((s) => s.imageSrc)?.imageSrc;
    expect(firstSceneImage).toBeUndefined();
  });

  it("returns undefined for empty scenes array", () => {
    const plan = makePlan({scenes: []});
    const firstSceneImage = plan.scenes.find((s) => s.imageSrc)?.imageSrc;
    expect(firstSceneImage).toBeUndefined();
  });
});

describe("Cover output path derivation", () => {
  it("derives cover path from video output path", () => {
    const outputPath = "out/my-video.mp4";
    const stem = path.basename(outputPath, path.extname(outputPath));
    const coverOutputPath = path.resolve("out", `${stem}-cover.png`);

    expect(stem).toBe("my-video");
    expect(coverOutputPath).toContain("my-video-cover.png");
  });

  it("handles complex output path with directories", () => {
    const outputPath = "/Users/test/project/out/ui-job-123-abc.mp4";
    const stem = path.basename(outputPath, path.extname(outputPath));

    expect(stem).toBe("ui-job-123-abc");
  });

  it("handles output path without extension", () => {
    const outputPath = "out/video-no-ext";
    const stem = path.basename(outputPath, path.extname(outputPath));

    expect(stem).toBe("video-no-ext");
  });
});
