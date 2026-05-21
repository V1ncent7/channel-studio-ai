import React from "react";
import {interpolate, spring, useCurrentFrame, useVideoConfig} from "remotion";
import {FONT_STACK} from "./constants";

/**
 * "Next episode" teaser card — shown in the outro when the plan has a nextEpisodeTeaser.
 * Encourages series follow-through: "关注看下集".
 */

interface NextEpisodeTeaserProps {
  text: string;
}

export const NextEpisodeTeaser: React.FC<NextEpisodeTeaserProps> = ({text}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();

  const cardIn = spring({
    fps,
    frame: Math.max(0, frame - Math.round(fps * 1.2)),
    config: {damping: 130, stiffness: 120}
  });

  const shimmerPeriod = Math.round(fps * 3);
  const shimmer = interpolate(
    frame % shimmerPeriod,
    [0, shimmerPeriod],
    [-100, 200]
  );

  return (
    <div
      style={{
        position: "absolute",
        bottom: 200,
        left: 48,
        right: 48,
        zIndex: 3,
        opacity: cardIn,
        transform: `translateY(${interpolate(cardIn, [0, 1], [30, 0])}px)`
      }}
    >
      <div
        style={{
          background: "rgba(255,255,255,0.1)",
          backdropFilter: "blur(16px)",
          borderRadius: 24,
          border: "1px solid rgba(255,213,79,0.25)",
          padding: "28px 36px",
          display: "flex",
          flexDirection: "column",
          gap: 12,
          overflow: "hidden",
          position: "relative"
        }}
      >
        {/* Shimmer highlight */}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: `${shimmer}%`,
            width: 60,
            height: "100%",
            background: "linear-gradient(90deg, transparent, rgba(255,213,79,0.15), transparent)",
            pointerEvents: "none"
          }}
        />

        {/* Label */}
        <div
          style={{
            fontFamily: FONT_STACK,
            fontSize: 30,
            fontWeight: 600,
            color: "#ffd54f",
            textShadow: "0 1px 4px rgba(0,0,0,0.3)"
          }}
        >
          {"\u{1F4E2}"} 下集预告
        </div>

        {/* Teaser text */}
        <div
          style={{
            fontFamily: FONT_STACK,
            fontSize: 36,
            fontWeight: 700,
            color: "rgba(255,255,255,0.95)",
            lineHeight: 1.4,
            textShadow: "0 2px 8px rgba(0,0,0,0.4)"
          }}
        >
          {text}
        </div>

        {/* CTA line */}
        <div
          style={{
            fontFamily: FONT_STACK,
            fontSize: 28,
            fontWeight: 500,
            color: "rgba(255,213,79,0.8)",
            marginTop: 4
          }}
        >
          关注不迷路，下集更精彩 {"\u{1F449}"}
        </div>
      </div>
    </div>
  );
};
