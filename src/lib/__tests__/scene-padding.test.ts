import {describe, it, expect} from "vitest";
import {mergeSceneWithAsset} from "../assets";
import {deriveScenePaddingConfig} from "../voice-presets";
import type {VoiceProfile} from "../voice-presets";
import type {VideoPlan} from "../../types";

type Scene = VideoPlan["scenes"][number];

const makeScene = (overrides: Partial<Scene> = {}): Scene => ({
  id: "1",
  title: "test",
  summary: "test summary",
  bullets: ["test bullet"],
  voiceover: "test voiceover text twelve",
  imagePrompt: "test image prompt",
  durationInSeconds: 6,
  palette: {backgroundFrom: "#fff", backgroundTo: "#eee", text: "#000", accent: "#f00"},
  ...overrides
});

const makeAsset = (overrides: Record<string, unknown> = {}) => ({
  sceneId: "1",
  imageSrc: "test.png",
  audioSrc: "test.mp3",
  actualAudioDurationInSeconds: 8,
  subtitleSegments: [
    {text: "test", startMs: 0, endMs: 7500}
  ],
  ...overrides
});

const makeProfile = (pauseMs?: number): VoiceProfile => ({
  id: "professional_female",
  label: "test",
  voiceType: "test_voice",
  speedRatio: 1.0,
  pitchRatio: 1.0,
  volumeRatio: 1.0,
  description: "test",
  ...(pauseMs !== undefined ? {pauseBetweenSentencesMs: pauseMs} : {})
});

describe("mergeSceneWithAsset — padding behavior", () => {
  it("with default padding, adds ~0.4s buffer after audio (not 1.2s)", () => {
    const scene = makeScene({durationInSeconds: 6, voiceover: "short"});
    const asset = makeAsset({actualAudioDurationInSeconds: 8});
    const config = deriveScenePaddingConfig();
    const result = mergeSceneWithAsset(scene, asset, config);

    // Should be audio (8) + ~0.4 buffer, not 8 + 1.2
    expect(result.durationInSeconds).toBeLessThan(9.0);
    expect(result.durationInSeconds).toBeGreaterThanOrEqual(8.0);
  });

  it("with elderly_standard (1500ms), adds ~0.5s buffer", () => {
    const scene = makeScene({durationInSeconds: 6, voiceover: "short"});
    const asset = makeAsset({actualAudioDurationInSeconds: 8});
    const config = deriveScenePaddingConfig(makeProfile(1500));
    const result = mergeSceneWithAsset(scene, asset, config);

    expect(result.durationInSeconds).toBeLessThan(9.2);
    expect(result.durationInSeconds).toBeGreaterThanOrEqual(8.0);
  });

  it("with elderly_hearing (2000ms), adds ~0.7s buffer", () => {
    const scene = makeScene({durationInSeconds: 6, voiceover: "short"});
    const asset = makeAsset({actualAudioDurationInSeconds: 8});
    const config = deriveScenePaddingConfig(makeProfile(2000));
    const result = mergeSceneWithAsset(scene, asset, config);

    expect(result.durationInSeconds).toBeLessThan(9.5);
    expect(result.durationInSeconds).toBeGreaterThanOrEqual(8.0);
  });

  it("with elderly_meditation (3000ms), adds ~1.0s buffer", () => {
    const scene = makeScene({durationInSeconds: 6, voiceover: "short"});
    const asset = makeAsset({actualAudioDurationInSeconds: 8});
    const config = deriveScenePaddingConfig(makeProfile(3000));
    const result = mergeSceneWithAsset(scene, asset, config);

    expect(result.durationInSeconds).toBeLessThanOrEqual(9.6);
    expect(result.durationInSeconds).toBeGreaterThanOrEqual(8.0);
  });

  it("caps pacePadding at 0.3s even for very fast speech", () => {
    // 50 chars in 4 seconds = 12.5 chars/sec (very fast)
    // Without cap: (12.5 - 7.0) * 0.3 = 1.65s. With cap: 0.3s.
    const scene = makeScene({
      durationInSeconds: 4,
      voiceover: "这是一段非常非常长的测试文本���来模拟快速语速情况下的字幕和画面配合效果好不好",
      bullets: ["short"]  // keep bullets short so they don't inflate duration
    });
    const asset = makeAsset({
      actualAudioDurationInSeconds: 4,
      subtitleSegments: [{text: "test", startMs: 0, endMs: 3800}]
    });
    const config = deriveScenePaddingConfig();
    const result = mergeSceneWithAsset(scene, asset, config);

    // Audio (4) + audioTail (0.4) + pacePadding (0.3 capped) = 4.7
    // Subtitle (3.8) + subtitleTail (0.3) = 4.1
    // Max of above and scene estimate (4) = 4.7
    expect(result.durationInSeconds).toBeLessThanOrEqual(5.0);
    // Without the cap, pacePadding would be 1.8, giving 4+0.4+1.8 = 6.2
    expect(result.durationInSeconds).toBeLessThan(6.0);
  });

  it("never cuts off audio — padded duration >= actual audio", () => {
    const scene = makeScene({durationInSeconds: 2});
    const asset = makeAsset({actualAudioDurationInSeconds: 10});
    const config = deriveScenePaddingConfig();
    const result = mergeSceneWithAsset(scene, asset, config);

    expect(result.durationInSeconds).toBeGreaterThanOrEqual(10);
  });

  it("bullet reading time still wins when bullets are long", () => {
    const scene = makeScene({
      durationInSeconds: 2,
      voiceover: "short",
      bullets: [
        "这是第一个很长的要点内容",
        "这是第二个很长的要点内容",
        "这是第三个很长的要点内容",
        "这是第四个很长的要点内容"
      ]
    });
    const asset = makeAsset({actualAudioDurationInSeconds: 3});
    const config = deriveScenePaddingConfig();
    const result = mergeSceneWithAsset(scene, asset, config);

    // 4 long bullets should require significant reading time
    expect(result.durationInSeconds).toBeGreaterThan(5);
  });

  it("Seedance video duration still wins when video is long", () => {
    const scene = makeScene({durationInSeconds: 6});
    const asset = makeAsset({
      actualAudioDurationInSeconds: 5,
      actualVideoDurationInSeconds: 12
    });
    const config = deriveScenePaddingConfig();
    const result = mergeSceneWithAsset(scene, asset, config);

    expect(result.durationInSeconds).toBeGreaterThanOrEqual(12);
  });

  it("backward compatible — works without paddingConfig", () => {
    const scene = makeScene({durationInSeconds: 6, voiceover: "short"});
    const asset = makeAsset({actualAudioDurationInSeconds: 8});
    // No config passed — should use defaults (0.4s, not 1.2s)
    const result = mergeSceneWithAsset(scene, asset);

    expect(result.durationInSeconds).toBeGreaterThanOrEqual(8.0);
    expect(result.durationInSeconds).toBeLessThan(9.0);
  });
});
