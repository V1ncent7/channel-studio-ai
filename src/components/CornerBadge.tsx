import React from "react";
import {interpolate, spring, useCurrentFrame, useVideoConfig} from "remotion";
import {FONT_STACK} from "./constants";

export const CornerBadge: React.FC<{
  brandName: string;
  seriesName?: string;
  episodeNumber?: number;
}> = ({brandName, seriesName, episodeNumber}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();

  const entry = spring({fps, frame, config: {damping: 22, stiffness: 120}});
  const breathe = 1 + Math.sin(frame / (fps * 3)) * 0.008;

  const label = [
    brandName,
    seriesName && episodeNumber != null
      ? `${seriesName} 第${episodeNumber}期`
      : episodeNumber != null
        ? `第${episodeNumber}期`
        : seriesName ?? null
  ]
    .filter(Boolean)
    .join(" | ");

  return (
    <div
      style={{
        position: "absolute",
        top: 36,
        left: 36,
        zIndex: 5,
        display: "inline-flex",
        alignItems: "center",
        gap: 10,
        padding: "14px 28px",
        borderRadius: 999,
        background: "rgba(26,13,7,0.55)",
        backdropFilter: "blur(14px)",
        WebkitBackdropFilter: "blur(14px)",
        border: "1px solid rgba(255,213,79,0.25)",
        fontFamily: FONT_STACK,
        fontSize: 36,
        fontWeight: 700,
        color: "#ffd54f",
        opacity: interpolate(entry, [0, 1], [0, 0.92]),
        transform: `translateX(${interpolate(entry, [0, 1], [-40, 0])}px) scale(${breathe})`
      }}
    >
      <div
        style={{
          width: 8,
          height: 8,
          borderRadius: 4,
          background: "linear-gradient(135deg, #ffd54f, #f0a030)",
          boxShadow: "0 0 6px rgba(255,213,79,0.5)"
        }}
      />
      {label}
    </div>
  );
};
