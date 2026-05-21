import {interpolate} from "remotion";
import {
  buildSubtitleCues,
  buildSubtitleCuesFromSegments
} from "../../lib/captions";
import {
  getIntroFrames,
  getOutroStartFrame,
  getSceneFrames,
  getSceneStartFrames,
  getTotalFrames
} from "../../lib/video-plan";
import type {VideoPlan} from "../../types";

export const getBgmVolume = (plan: VideoPlan) => {
  const introFrames = getIntroFrames(plan);
  const outroStart = getOutroStartFrame(plan);
  const totalFrames = getTotalFrames(plan);
  const sceneStarts = getSceneStartFrames(plan);

  // Pre-compute absolute subtitle timing for all scenes -- used for
  // breathing BGM (raise volume during speech gaps between cues)
  const speechRanges: {start: number; end: number}[] = [];
  for (let i = 0; i < plan.scenes.length; i++) {
    const scene = plan.scenes[i];
    const sceneStart = sceneStarts[i] ?? 0;
    const sceneDur = getSceneFrames(plan, scene.durationInSeconds);
    const cues =
      scene.subtitleSegments && scene.subtitleSegments.length > 0
        ? buildSubtitleCuesFromSegments(scene.subtitleSegments, plan.fps, sceneDur)
        : buildSubtitleCues(scene.voiceover, sceneDur);
    for (const cue of cues) {
      speechRanges.push({
        start: sceneStart + cue.startFrame,
        end: sceneStart + cue.endFrame
      });
    }
  }

  return (frame: number): number => {
    // Intro: ramp up from soft to warm (no voiceover competing)
    if (frame < introFrames) {
      return interpolate(frame, [0, introFrames], [0.25, 0.40], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp"
      });
    }

    // Outro: ramp up for emotional payoff (voiceover done)
    if (frame >= outroStart) {
      return interpolate(frame, [outroStart, totalFrames], [0.20, 0.40], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp"
      });
    }

    // Scene content: duck under voiceover with subtitle-aware breathing
    let currentSceneIdx = -1;
    for (let i = sceneStarts.length - 1; i >= 0; i--) {
      if (frame >= (sceneStarts[i] ?? 0)) {
        currentSceneIdx = i;
        break;
      }
    }
    if (currentSceneIdx >= 0) {
      const sceneStart = sceneStarts[currentSceneIdx] ?? 0;
      const sceneEnd =
        currentSceneIdx + 1 < sceneStarts.length
          ? sceneStarts[currentSceneIdx + 1]
          : outroStart;
      const sceneFrame = frame - sceneStart;
      const sceneLen = sceneEnd - sceneStart;

      // Brief breath at start of each scene before voiceover
      if (sceneFrame < 15) {
        return interpolate(sceneFrame, [0, 15], [0.20, 0.12], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});
      }
      // Fade back up slightly at end
      if (sceneFrame > sceneLen - 12) {
        return interpolate(sceneFrame, [sceneLen - 12, sceneLen], [0.12, 0.18], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});
      }
    }

    // Subtitle-aware ducking: lower during active speech, breathe up during gaps
    const inSpeech = speechRanges.some((r) => frame >= r.start && frame < r.end);
    return inSpeech ? 0.12 : 0.20;
  };
};
