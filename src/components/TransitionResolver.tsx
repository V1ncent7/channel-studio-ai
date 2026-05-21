import {linearTiming, springTiming} from "@remotion/transitions";
import {fade} from "@remotion/transitions/fade";
import {slide} from "@remotion/transitions/slide";
import {wipe} from "@remotion/transitions/wipe";
import {clockWipe} from "@remotion/transitions/clock-wipe";
import type {TransitionPresentation} from "@remotion/transitions";
import type {TransitionConfig} from "../types";

/** Default transition: gentle fade at 15 frames (~0.5s at 30fps) */
export const DEFAULT_TRANSITION: TransitionConfig = {
  type: "fade",
  durationInFrames: 15
};

/** Elder-friendly constraints on transition duration */
const MIN_TRANSITION_FRAMES = 12;
const MAX_TRANSITION_FRAMES = 20;

const clampDuration = (frames: number): number =>
  Math.max(MIN_TRANSITION_FRAMES, Math.min(MAX_TRANSITION_FRAMES, frames));

/**
 * Resolves a TransitionConfig into a Remotion TransitionPresentation.
 * Elder-friendly: slide always from-right (Chinese reading flow), durations clamped.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const resolvePresentation = (
  config: TransitionConfig,
  width: number,
  height: number
): TransitionPresentation<any> => {
  switch (config.type) {
    case "slide":
      return slide({direction: "from-right"});
    case "wipe":
      return wipe({direction: "from-left"});
    case "clock-wipe":
      return clockWipe({width, height});
    case "fade":
    default:
      return fade();
  }
};

/**
 * Resolves a TransitionConfig into a timing function.
 * Uses spring timing for a natural feel, clamped to elder-friendly durations.
 */
export const resolveTiming = (config: TransitionConfig) => {
  const frames = clampDuration(config.durationInFrames);
  return springTiming({
    durationInFrames: frames,
    config: {damping: 200} // high damping = gentle, no bounce
  });
};
