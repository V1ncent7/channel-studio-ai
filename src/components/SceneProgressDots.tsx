import React from "react";
import {Circle} from "@remotion/shapes";

/**
 * Scene progress indicator.
 * Active scene: animated golden pill.
 * Visited scenes: semi-transparent Circle (@remotion/shapes).
 * Future scenes: dim Circle (@remotion/shapes).
 */
export const SceneProgressDots: React.FC<{
  current: number;
  total: number;
}> = ({current, total}) => {
  return (
    <div
      style={{
        position: "absolute",
        bottom: 160,
        left: 0,
        right: 0,
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        gap: 10,
        zIndex: 7,
        pointerEvents: "none"
      }}
    >
      {Array.from({length: total}, (_, i) => {
        const isActive = i + 1 === current;
        const isVisited = i + 1 < current;

        if (isActive) {
          // Active dot: golden pill
          return (
            <div
              key={i}
              style={{
                width: 28,
                height: 10,
                borderRadius: 5,
                background: "linear-gradient(90deg, #ffd54f, #f0a030)"
              }}
            />
          );
        }

        // Visited or future: SVG Circle via @remotion/shapes
        return (
          <Circle
            key={i}
            radius={5}
            fill={isVisited ? "rgba(255,213,79,0.5)" : "rgba(255,255,255,0.25)"}
          />
        );
      })}
    </div>
  );
};
