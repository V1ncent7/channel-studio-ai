import React from "react";
import {interpolate, useCurrentFrame} from "remotion";
import {STROKE_SHADOW} from "./constants";
import {clampLinesStyle} from "../lib/text-fit";

/**
 * Shows ONLY the currently active bullet — one at a time, large and readable.
 * Each bullet fades in when its segment starts and fades out when the next begins.
 */
export const ProgressiveBullet: React.FC<{
  bullet: string;
  index: number;
  total: number;
  durationInFrames: number;
}> = ({bullet, index, total, durationInFrames}) => {
  const frame = useCurrentFrame();
  // Delay bullets by 30% of scene duration so voiceover establishes context first
  const DELAY_RATIO = 0.3;
  const delayFrames = Math.floor(durationInFrames * DELAY_RATIO);
  const availableFrames = durationInFrames - delayFrames;
  const segmentLength = Math.floor(availableFrames / total);
  const startFrame = delayFrames + index * segmentLength;
  const endFrame = startFrame + segmentLength;
  const fadeInEnd = startFrame + 10;
  const fadeOutStart = endFrame - 10;

  // Only visible during this bullet's segment
  const isVisible = frame >= startFrame && frame < endFrame;
  if (!isVisible) return null;

  const fadeIn = interpolate(
    frame,
    [startFrame, fadeInEnd],
    [0, 1],
    {extrapolateLeft: "clamp", extrapolateRight: "clamp"}
  );
  const fadeOut = interpolate(
    frame,
    [fadeOutStart, endFrame],
    [1, 0],
    {extrapolateLeft: "clamp", extrapolateRight: "clamp"}
  );
  const opacity = Math.min(fadeIn, fadeOut);
  const slideY = interpolate(
    frame,
    [startFrame, fadeInEnd],
    [12, 0],
    {extrapolateLeft: "clamp", extrapolateRight: "clamp"}
  );

  return (
    <div
      style={{
        opacity,
        transform: `translateY(${slideY}px)`,
        fontSize: 64,
        lineHeight: 1.4,
        fontWeight: 800,
        color: "#ffffff",
        textShadow: STROKE_SHADOW,
        textAlign: "center",
        maxWidth: "88%",
        padding: "14px 32px",
        borderRadius: 16,
        background: "rgba(0,0,0,0.35)",
        ...clampLinesStyle(2)
      }}
    >
      {`\u25B8 ${bullet}`}
    </div>
  );
};
