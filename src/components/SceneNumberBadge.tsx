import React from "react";
import {interpolate, spring, useCurrentFrame, useVideoConfig} from "remotion";
import {FONT_STACK} from "./constants";

/**
 * Large circled number badge shown at the start of core content scenes.
 * Helps elderly viewers track progress: "I'm on step 2 of 4."
 * Only renders for core scenes (not hook or CTA).
 */

const CIRCLED_DIGITS = ["\u2460", "\u2461", "\u2462", "\u2463", "\u2464", "\u2465", "\u2466", "\u2467", "\u2468", "\u2469"];

const DISPLAY_SECONDS = 2.0;

interface SceneNumberBadgeProps {
  /** 1-based index among core scenes only (not overall scene index). */
  coreIndex: number;
  /** Total number of core scenes (excluding hook + CTA). */
  coreTotal: number;
}

export const SceneNumberBadge: React.FC<SceneNumberBadgeProps> = ({coreIndex, coreTotal}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();

  const displayFrames = Math.round(DISPLAY_SECONDS * fps);
  if (frame > displayFrames) return null;

  const scaleIn = spring({
    fps,
    frame,
    config: {damping: 100, stiffness: 200}
  });

  const fadeOut = interpolate(
    frame,
    [displayFrames - 10, displayFrames],
    [1, 0],
    {extrapolateLeft: "clamp", extrapolateRight: "clamp"}
  );

  // Use circled Unicode digit when available, plain number as fallback
  const digit = CIRCLED_DIGITS[coreIndex] ?? `${coreIndex + 1}`;

  return (
    <div
      style={{
        position: "absolute",
        top: 56,
        left: 48,
        zIndex: 9,
        pointerEvents: "none",
        display: "flex",
        alignItems: "center",
        gap: 16,
        opacity: scaleIn * fadeOut,
        transform: `scale(${scaleIn})`
      }}
    >
      {/* Large circled number */}
      <div
        style={{
          width: 80,
          height: 80,
          borderRadius: "50%",
          background: "linear-gradient(135deg, #ffd54f, #f0a030)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: FONT_STACK,
          fontSize: CIRCLED_DIGITS[coreIndex] ? 56 : 48,
          fontWeight: 900,
          color: "#3d1d11",
          boxShadow: "0 4px 16px rgba(0,0,0,0.3)"
        }}
      >
        {digit}
      </div>

      {/* "of N" label */}
      <div
        style={{
          fontFamily: FONT_STACK,
          fontSize: 32,
          fontWeight: 600,
          color: "rgba(255,255,255,0.85)",
          textShadow: "0 2px 8px rgba(0,0,0,0.6)"
        }}
      >
        / {coreTotal}
      </div>
    </div>
  );
};
