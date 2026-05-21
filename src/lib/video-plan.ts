import type {VideoPlan} from "../types";

/** Default transition overlap per transition (must match TransitionResolver DEFAULT_TRANSITION) */
const TRANSITION_OVERLAP_FRAMES = 15;

const INTRO_SECONDS = 0.6; // Must be > TRANSITION_OVERLAP_FRAMES/fps (15/30=0.5s). Voice starts fast but intro must outlast the transition.
const OUTRO_SECONDS = 6.5; // CTA screen with voiceover + tap animation

export const getIntroFrames = (plan: VideoPlan): number => {
  // Safety: intro must be longer than transition overlap to avoid Remotion crash
  return Math.max(TRANSITION_OVERLAP_FRAMES + 1, Math.round(plan.fps * INTRO_SECONDS));
};

export const getOutroFrames = (plan: VideoPlan): number => {
  return Math.round(plan.fps * OUTRO_SECONDS);
};

export const getSceneFrames = (plan: VideoPlan, durationInSeconds: number): number => {
  // Minimum 2 seconds per scene (60 frames @ 30fps) for elderly readability.
  // Also must exceed transition overlap to avoid Remotion TransitionSeries crash.
  const minFrames = Math.max(60, TRANSITION_OVERLAP_FRAMES + 1);
  return Math.max(minFrames, Math.round(durationInSeconds * plan.fps));
};

export const getSceneStartFrames = (plan: VideoPlan): number[] => {
  const starts: number[] = [];
  let current = getIntroFrames(plan);
  for (const scene of plan.scenes) {
    starts.push(current);
    current += getSceneFrames(plan, scene.durationInSeconds);
  }
  return starts;
};

export const getOutroStartFrame = (plan: VideoPlan): number => {
  const starts = getSceneStartFrames(plan);
  const lastScene = plan.scenes.at(-1);
  const lastStart = starts.at(-1) ?? getIntroFrames(plan);

  if (!lastScene) {
    return getIntroFrames(plan);
  }

  return lastStart + getSceneFrames(plan, lastScene.durationInSeconds);
};

export const getTotalFrames = (plan: VideoPlan): number => {
  if (plan.scenes.length === 0) {
    return getIntroFrames(plan) + getOutroFrames(plan);
  }

  const raw = getOutroStartFrame(plan) + getOutroFrames(plan);
  // TransitionSeries overlaps adjacent sequences by transition duration.
  // Transitions: 1 (intro→s1) + (scenes-1) between scenes + 1 (last scene→outro) = scenes+1
  const hasOutro = OUTRO_SECONDS > 0;
  const transitionCount = plan.scenes.length + (hasOutro ? 1 : 0);
  return Math.max(1, raw - transitionCount * TRANSITION_OVERLAP_FRAMES);
};

export const getTimelineDurationInSeconds = (plan: VideoPlan): number => {
  return getTotalFrames(plan) / plan.fps;
};
