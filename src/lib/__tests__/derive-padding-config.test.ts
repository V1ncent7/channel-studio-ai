import {describe, it, expect} from "vitest";
import {deriveScenePaddingConfig} from "../voice-presets";
import type {VoiceProfile} from "../voice-presets";

const makeProfile = (overrides: Partial<VoiceProfile> = {}): VoiceProfile => ({
  id: "professional_female",
  label: "test",
  voiceType: "test_voice",
  speedRatio: 1.0,
  pitchRatio: 1.0,
  volumeRatio: 1.0,
  description: "test",
  ...overrides
});

describe("deriveScenePaddingConfig", () => {
  it("returns minimal padding when pauseBetweenSentencesMs is undefined", () => {
    const config = deriveScenePaddingConfig(makeProfile());
    expect(config.audioTailBufferSec).toBeCloseTo(0.2, 1);
    expect(config.subtitleTailBufferSec).toBeCloseTo(0.15, 2);
    expect(config.maxPacePaddingSec).toBeCloseTo(0.2, 1);
  });

  it("returns minimal padding when no profile provided", () => {
    const config = deriveScenePaddingConfig();
    expect(config.audioTailBufferSec).toBeCloseTo(0.2, 1);
    expect(config.subtitleTailBufferSec).toBeCloseTo(0.15, 2);
  });

  it("returns moderate padding for 1500ms (elderly_standard)", () => {
    const config = deriveScenePaddingConfig(makeProfile({pauseBetweenSentencesMs: 1500}));
    expect(config.audioTailBufferSec).toBeCloseTo(0.375, 2);
    expect(config.subtitleTailBufferSec).toBeLessThanOrEqual(0.5);
    expect(config.subtitleTailBufferSec).toBeGreaterThanOrEqual(0.2);
  });

  it("returns higher padding for 2000ms (elderly_hearing)", () => {
    const config = deriveScenePaddingConfig(makeProfile({pauseBetweenSentencesMs: 2000}));
    expect(config.audioTailBufferSec).toBeCloseTo(0.5, 1);
    expect(config.subtitleTailBufferSec).toBeLessThanOrEqual(0.5);
  });

  it("returns generous padding for 3000ms (elderly_meditation)", () => {
    const config = deriveScenePaddingConfig(makeProfile({pauseBetweenSentencesMs: 3000}));
    expect(config.audioTailBufferSec).toBeCloseTo(0.6, 1);
    expect(config.subtitleTailBufferSec).toBeLessThanOrEqual(0.6);
  });

  it("treats pauseMs <= 0 as no-pause (non-elderly defaults)", () => {
    const config = deriveScenePaddingConfig(makeProfile({pauseBetweenSentencesMs: 0}));
    expect(config.audioTailBufferSec).toBeCloseTo(0.2, 1);
  });

  it("clamps to maximum 0.6 for very high pauseMs", () => {
    const config = deriveScenePaddingConfig(makeProfile({pauseBetweenSentencesMs: 10000}));
    expect(config.audioTailBufferSec).toBeLessThanOrEqual(0.6);
  });
});
