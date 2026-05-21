import React from "react";
import {useCurrentFrame, useVideoConfig} from "remotion";
import {noise2D} from "@remotion/noise";

/**
 * Gentle animated gradient background using Perlin noise.
 * Very low amplitude to avoid distraction for elderly viewers.
 * Use on text-heavy scenes where the background image is absent.
 */
export const SubtleBackground: React.FC<{
  baseColor?: string;
  opacity?: number;
  seed?: string;
}> = ({baseColor = "rgba(255,200,100,0.05)", opacity = 0.08, seed = "elder-bg"}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();

  // Slow movement: divide frame by fps*2 for half-speed animation
  const t = frame / (fps * 2);
  const offsetX = noise2D(seed, t * 0.5, 0) * 20;
  const offsetY = noise2D(seed, 0, t * 0.5) * 20;

  return (
    <div
      style={{
        position: "absolute",
        inset: "-10%",
        width: "120%",
        height: "120%",
        background: `radial-gradient(ellipse 60% 60% at ${50 + offsetX}% ${50 + offsetY}%, ${baseColor}, transparent)`,
        opacity,
        zIndex: 0,
        pointerEvents: "none"
      }}
    />
  );
};
