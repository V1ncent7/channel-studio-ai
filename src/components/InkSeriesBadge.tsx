import React from "react";
import {interpolate, useCurrentFrame} from "remotion";

type InkSeriesBadgeProps = {
  seriesName: string;
};

/**
 * Series badge for ink painting style videos.
 * Modeled after the "四季中式养生" green pill badge in reference videos.
 * Placed below the persistent title.
 */
export const InkSeriesBadge: React.FC<InkSeriesBadgeProps> = ({seriesName}) => {
  const frame = useCurrentFrame();

  const opacity = interpolate(frame, [10, 25], [0, 1], {
    extrapolateRight: "clamp"
  });
  const scale = interpolate(frame, [10, 25], [0.8, 1], {
    extrapolateRight: "clamp"
  });

  return (
    <div
      style={{
        position: "absolute",
        top: 200,
        left: "50%",
        transform: `translateX(-50%) scale(${scale})`,
        opacity,
        zIndex: 5,
        pointerEvents: "none"
      }}
    >
      <div
        style={{
          padding: "12px 32px",
          borderRadius: 24,
          backgroundColor: "#4CAF50",
          border: "2px solid rgba(255,255,255,0.3)",
          boxShadow: "0 2px 8px rgba(0,0,0,0.15)"
        }}
      >
        <span
          style={{
            fontSize: 36,
            fontWeight: 700,
            color: "#FFFFFF",
            letterSpacing: 4,
            fontFamily: '"Noto Serif SC", "Source Han Serif SC", serif'
          }}
        >
          {seriesName}
        </span>
      </div>
    </div>
  );
};
