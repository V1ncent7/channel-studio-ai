import {makeTransform} from "@remotion/animation-utils";
import {interpolate, spring} from "remotion";

/**
 * Elder-friendly animation presets using @remotion/animation-utils.
 * All presets enforce conservative motion limits for vestibular comfort.
 */

/** Gentle slide-in from below with fade */
export const gentleSlideIn = (frame: number, fps: number, delay = 0): string => {
  const f = Math.max(0, frame - delay);
  const progress = spring({fps, frame: f, config: {damping: 160, stiffness: 110}});
  const y = interpolate(progress, [0, 1], [24, 0]);
  return makeTransform([`translateY(${y}px)`]);
};

/** Subtle fade-up for text elements */
export const subtleFadeUp = (frame: number, fps: number, delay = 0): {transform: string; opacity: number} => {
  const f = Math.max(0, frame - delay);
  const progress = spring({fps, frame: f, config: {damping: 180, stiffness: 100}});
  const y = interpolate(progress, [0, 1], [16, 0]);
  return {
    transform: makeTransform([`translateY(${y}px)`]),
    opacity: progress
  };
};

/** Breathing scale effect for idle elements (e.g. presenter avatar) */
export const breatheScale = (frame: number, fps: number, amplitude = 0.008): string => {
  const scale = 1 + Math.sin(frame / (fps * 0.32)) * amplitude;
  return makeTransform([`scale(${scale})`]);
};

/** Ken Burns compose: translate + scale in one transform string */
export const kenBurnsTransform = (panX: number, panY: number, scale: number): string => {
  return makeTransform([`translate(${panX}px, ${panY}px)`, `scale(${scale})`]);
};
