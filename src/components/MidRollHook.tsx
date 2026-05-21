import React from "react";
import {interpolate, spring, useCurrentFrame, useVideoConfig} from "remotion";
import {FONT_STACK} from "./constants";

/**
 * Mid-roll retention hook — shown at ~50% of the video to keep viewers watching.
 * Appears briefly (2.5s) with a slide-up + fade animation at the bottom of the scene.
 */

const MID_ROLL_MESSAGES = [
  "接着往下看，下面更实用 \u{1F447}",
  "别划走，精华在后面 \u{1F447}",
  "下一个方法更关键 \u{1F447}",
  "记得看完，最后一招最管用 \u{1F447}"
];

/** Pick a deterministic message based on plan title hash. */
const pickMessage = (seed: string): string => {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
  }
  return MID_ROLL_MESSAGES[Math.abs(hash) % MID_ROLL_MESSAGES.length];
};

const DISPLAY_SECONDS = 2.5;
const FADE_FRAMES = 8;

interface MidRollHookProps {
  /** Seed string for deterministic message selection (e.g. plan title). */
  seed: string;
  /** Total duration of this scene in frames. */
  durationInFrames: number;
}

export const MidRollHook: React.FC<MidRollHookProps> = ({seed, durationInFrames}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const message = React.useMemo(() => pickMessage(seed), [seed]);

  const displayFrames = Math.round(DISPLAY_SECONDS * fps);
  // Don't show if scene is too short — need at least 1s of content before the hook appears
  const MIN_LEAD_FRAMES = Math.round(fps * 1.0);
  if (durationInFrames < displayFrames + MIN_LEAD_FRAMES) return null;

  // Show in the last 2.5s of this scene (viewer is about to see next scene)
  const startFrame = Math.max(MIN_LEAD_FRAMES, durationInFrames - displayFrames);

  const localFrame = frame - startFrame;
  if (localFrame < 0 || localFrame >= displayFrames) return null;

  const enterProgress = spring({
    fps,
    frame: localFrame,
    config: {damping: 140, stiffness: 160}
  });

  const exitOpacity = interpolate(
    localFrame,
    [displayFrames - FADE_FRAMES, displayFrames],
    [1, 0],
    {extrapolateLeft: "clamp", extrapolateRight: "clamp"}
  );

  const translateY = interpolate(enterProgress, [0, 1], [24, 0]);

  return (
    <div
      style={{
        position: "absolute",
        bottom: 240,
        left: 0,
        right: 0,
        display: "flex",
        justifyContent: "center",
        zIndex: 8,
        pointerEvents: "none",
        opacity: enterProgress * exitOpacity,
        transform: `translateY(${translateY}px)`
      }}
    >
      <div
        style={{
          padding: "16px 40px",
          borderRadius: 999,
          background: "rgba(0,0,0,0.55)",
          backdropFilter: "blur(12px)",
          border: "1px solid rgba(255,213,79,0.3)",
          fontFamily: FONT_STACK,
          fontSize: 36,
          fontWeight: 700,
          color: "#ffd54f",
          textShadow: "0 2px 8px rgba(0,0,0,0.5)"
        }}
      >
        {message}
      </div>
    </div>
  );
};
