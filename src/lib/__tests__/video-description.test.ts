import {describe, it, expect, vi, beforeEach} from "vitest";
import type {VideoPlan, VideoScene} from "../../types";

// Mock the openai module before importing video-description
vi.mock("../openai", () => ({
  requestJson: vi.fn()
}));

const makeScene = (overrides: Partial<VideoScene> = {}): VideoScene => ({
  id: "scene-1",
  title: "测试场景",
  summary: "场景摘要",
  bullets: ["要点一"],
  voiceover: "这是一段测试旁白内容，用来检查描述生成是否正常工作",
  imagePrompt: "test image prompt",
  durationInSeconds: 10,
  palette: {backgroundFrom: "#fff", backgroundTo: "#eee", text: "#000", accent: "#f00"},
  ...overrides
});

const makePlan = (overrides: Partial<VideoPlan> = {}): VideoPlan => ({
  title: "春季养生饮食小贴士",
  subtitle: "健康生活从饮食开始",
  hook: "春天到了，你知道该怎么吃才最养生吗？",
  callToAction: "收藏转发给家人",
  fps: 30,
  scenes: [
    makeScene({id: "s1", title: "开场引入"}),
    makeScene({id: "s2", title: "饮食要点一"}),
    makeScene({id: "s3", title: "饮食要点二"}),
    makeScene({id: "s4", title: "总结"}),
  ],
  ...overrides
});

describe("generateVideoDescription", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it("returns description from LLM response", async () => {
    const {requestJson} = await import("../openai");
    const mocked = vi.mocked(requestJson);
    mocked.mockResolvedValueOnce({
      description: "春天养生从饮食开始！3个简单方法帮你和家人吃得更健康 #养生 #健康饮食"
    });

    const {generateVideoDescription} = await import("../video-description");
    const result = await generateVideoDescription({plan: makePlan()});

    expect(result).toBe("春天养生从饮食开始！3个简单方法帮你和家人吃得更健康 #养生 #健康饮食");
    expect(mocked).toHaveBeenCalledOnce();
  });

  it("passes correct schema name to requestJson", async () => {
    const {requestJson} = await import("../openai");
    const mocked = vi.mocked(requestJson);
    mocked.mockResolvedValueOnce({description: "test"});

    const {generateVideoDescription} = await import("../video-description");
    await generateVideoDescription({plan: makePlan()});

    const call = mocked.mock.calls[0][0];
    expect(call.schemaName).toBe("video_description");
  });

  it("includes plan title, hook, and callToAction in prompt", async () => {
    const {requestJson} = await import("../openai");
    const mocked = vi.mocked(requestJson);
    mocked.mockResolvedValueOnce({description: "test"});

    const {generateVideoDescription} = await import("../video-description");
    const plan = makePlan({
      title: "独特标题",
      hook: "独特开场白",
      callToAction: "独特行动号召"
    });
    await generateVideoDescription({plan});

    const prompt = mocked.mock.calls[0][0].userPrompt;
    expect(prompt).toContain("独特标题");
    expect(prompt).toContain("独特开场白");
    expect(prompt).toContain("独特行动号召");
  });

  it("includes scene summaries (up to 4) in prompt", async () => {
    const {requestJson} = await import("../openai");
    const mocked = vi.mocked(requestJson);
    mocked.mockResolvedValueOnce({description: "test"});

    const {generateVideoDescription} = await import("../video-description");
    const scenes = Array.from({length: 6}, (_, i) =>
      makeScene({id: `s${i}`, title: `场景${i + 1}`})
    );
    await generateVideoDescription({plan: makePlan({scenes})});

    const prompt = mocked.mock.calls[0][0].userPrompt;
    expect(prompt).toContain("场景1");
    expect(prompt).toContain("场景4");
    // Should only include first 4
    expect(prompt).not.toContain("场景5");
  });

  it("uses ark provider when VIDEO_SCRIPT_PROVIDER=ark", async () => {
    const {requestJson} = await import("../openai");
    const mocked = vi.mocked(requestJson);
    mocked.mockResolvedValueOnce({description: "test"});

    process.env.VIDEO_SCRIPT_PROVIDER = "ark";
    const {generateVideoDescription} = await import("../video-description");
    await generateVideoDescription({plan: makePlan()});
    delete process.env.VIDEO_SCRIPT_PROVIDER;

    expect(mocked.mock.calls[0][0].provider).toBe("ark");
  });

  it("uses explicit provider over env var", async () => {
    const {requestJson} = await import("../openai");
    const mocked = vi.mocked(requestJson);
    mocked.mockResolvedValueOnce({description: "test"});

    process.env.VIDEO_SCRIPT_PROVIDER = "ark";
    const {generateVideoDescription} = await import("../video-description");
    await generateVideoDescription({plan: makePlan(), provider: "openai"});
    delete process.env.VIDEO_SCRIPT_PROVIDER;

    expect(mocked.mock.calls[0][0].provider).toBe("openai");
  });

  it("propagates LLM errors", async () => {
    const {requestJson} = await import("../openai");
    const mocked = vi.mocked(requestJson);
    mocked.mockRejectedValueOnce(new Error("API rate limit"));

    const {generateVideoDescription} = await import("../video-description");
    await expect(generateVideoDescription({plan: makePlan()})).rejects.toThrow("API rate limit");
  });

  it("handles plan with empty scenes array", async () => {
    const {requestJson} = await import("../openai");
    const mocked = vi.mocked(requestJson);
    mocked.mockResolvedValueOnce({description: "minimal"});

    const {generateVideoDescription} = await import("../video-description");
    const result = await generateVideoDescription({plan: makePlan({scenes: []})});

    expect(result).toBe("minimal");
    // Should not crash with empty scenes
    expect(mocked).toHaveBeenCalledOnce();
  });

  it("truncates long voiceover text in scene summaries", async () => {
    const {requestJson} = await import("../openai");
    const mocked = vi.mocked(requestJson);
    mocked.mockResolvedValueOnce({description: "test"});

    const longVoiceover = "这".repeat(200);
    const {generateVideoDescription} = await import("../video-description");
    await generateVideoDescription({
      plan: makePlan({scenes: [makeScene({voiceover: longVoiceover})]})
    });

    const prompt = mocked.mock.calls[0][0].userPrompt;
    // voiceover.slice(0, 40) means the 200-char voiceover should be truncated to 40
    // The full prompt includes boilerplate, but should NOT contain the full 200 chars
    expect(prompt).not.toContain(longVoiceover);
    // Should contain only the first 40 chars of the voiceover
    expect(prompt).toContain(longVoiceover.slice(0, 40));
  });

  it("includes WeChat-specific guidelines in prompt", async () => {
    const {requestJson} = await import("../openai");
    const mocked = vi.mocked(requestJson);
    mocked.mockResolvedValueOnce({description: "test"});

    const {generateVideoDescription} = await import("../video-description");
    await generateVideoDescription({plan: makePlan()});

    const prompt = mocked.mock.calls[0][0].userPrompt;
    expect(prompt).toContain("100");
    expect(prompt).toContain("话题标签");
    expect(prompt).toContain("微信");
  });
});
