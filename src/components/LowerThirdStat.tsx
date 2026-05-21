import React from "react";
import {interpolate, useCurrentFrame} from "remotion";
import {FONT_STACK} from "./constants";

/**
 * Lower-third info bar -- shows a key statistic extracted from voiceover text.
 * Slides in from left mid-scene, holds, then exits. Like a TV news info bar.
 */
export const LowerThirdStat: React.FC<{
  stat: string;
  accent: string;
  durationInFrames: number;
}> = ({stat, accent, durationInFrames}) => {
  const frame = useCurrentFrame();

  // Appears after title card fades out, at ~2.5s into scene
  const entryFrame = 75;
  const holdFrames = 60; // ~2 seconds
  const exitFrame = entryFrame + holdFrames;
  const exitEndFrame = exitFrame + 12;
  const f = frame - entryFrame;

  if (f < 0 || f > exitEndFrame - entryFrame || entryFrame + holdFrames + 12 > durationInFrames) return null;

  const slideIn = interpolate(f, [0, 14], [-200, 0], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});
  const entryOpacity = interpolate(f, [0, 12], [0, 1], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});
  const exitOpacity = f > holdFrames
    ? interpolate(f, [holdFrames, holdFrames + 12], [1, 0], {extrapolateLeft: "clamp", extrapolateRight: "clamp"})
    : 1;

  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        bottom: 460,
        display: "flex",
        alignItems: "center",
        opacity: entryOpacity * exitOpacity,
        transform: `translateX(${slideIn}px)`,
        zIndex: 8,
        pointerEvents: "none"
      }}
    >
      {/* Accent tab */}
      <div
        style={{
          width: 6,
          height: 56,
          background: `linear-gradient(180deg, ${accent}, ${accent}cc)`,
          borderRadius: "0 3px 3px 0"
        }}
      />
      {/* Glass pill */}
      <div
        style={{
          padding: "12px 28px 12px 18px",
          background: "rgba(0,0,0,0.55)",
          backdropFilter: "blur(14px)",
          WebkitBackdropFilter: "blur(14px)",
          borderRadius: "0 24px 24px 0",
          border: "1px solid rgba(255,255,255,0.1)",
          borderLeft: "none",
          fontSize: 30,
          fontWeight: 800,
          color: "#ffffff",
          fontFamily: FONT_STACK,
          textShadow: "0 1px 4px rgba(0,0,0,0.5)",
          display: "flex",
          alignItems: "center",
          gap: 10
        }}
      >
        <span style={{color: accent, fontSize: 22}}>{"\uD83D\uDCCA"}</span>
        {stat}
      </div>
    </div>
  );
};
