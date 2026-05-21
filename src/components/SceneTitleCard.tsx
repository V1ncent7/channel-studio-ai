import React from "react";
import {interpolate, useCurrentFrame} from "remotion";
import {CROSSFADE_FRAMES, FONT_STACK} from "./constants";
import {isProductionTitle} from "./helpers";
import {clampLinesStyle} from "../lib/text-fit";

/**
 * Scene title card -- slides in at scene start with accent bar, holds briefly,
 * then fades out. Gives elderly viewers clear orientation of which section they're in.
 * Automatically hidden for production-stage annotations (e.g. "开篇钩子", "转发引导").
 */
export const SceneTitleCard: React.FC<{
  title: string;
  sceneNumber: number;
  accent: string;
}> = ({title, sceneNumber, accent}) => {
  const frame = useCurrentFrame();

  // Hide production annotations from published video
  if (isProductionTitle(title)) return null;

  const entryDelay = CROSSFADE_FRAMES; // wait for crossfade to finish
  const f = Math.max(0, frame - entryDelay);
  const holdEnd = 45; // ~1.5s hold
  const exitEnd = holdEnd + 14;

  // Slide in from left
  const slideIn = interpolate(f, [0, 12], [-120, 0], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});
  const entryOpacity = interpolate(f, [0, 10], [0, 1], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});

  // Slide up and fade out
  const exitY = f > holdEnd
    ? interpolate(f, [holdEnd, exitEnd], [0, -24], {extrapolateLeft: "clamp", extrapolateRight: "clamp"})
    : 0;
  const exitOpacity = f > holdEnd
    ? interpolate(f, [holdEnd, exitEnd], [1, 0], {extrapolateLeft: "clamp", extrapolateRight: "clamp"})
    : 1;

  if (f <= 0 || f > exitEnd) return null;

  return (
    <div
      style={{
        position: "absolute",
        top: 160,
        left: 56,
        display: "flex",
        alignItems: "center",
        gap: 12,
        opacity: entryOpacity * exitOpacity,
        transform: `translateX(${slideIn}px) translateY(${exitY}px)`,
        zIndex: 8,
        pointerEvents: "none"
      }}
    >
      {/* Accent bar */}
      <div
        style={{
          width: 6,
          height: 56,
          borderRadius: 3,
          background: `linear-gradient(180deg, ${accent}, ${accent}88)`,
          boxShadow: `0 0 12px ${accent}55`
        }}
      />
      {/* Scene number + title */}
      <div
        style={{
          fontSize: 40,
          fontWeight: 800,
          color: "#ffffff",
          textShadow: "0 2px 8px rgba(0,0,0,0.7)",
          fontFamily: FONT_STACK,
          maxWidth: 720,
          ...clampLinesStyle(1)
        }}
      >
        <span style={{color: accent, marginRight: 10, fontSize: 36, opacity: 0.85}}>
          {String(sceneNumber).padStart(2, "0")}
        </span>
        {title}
      </div>
    </div>
  );
};
