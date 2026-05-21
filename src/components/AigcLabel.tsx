import React from "react";
import {interpolate, spring, useCurrentFrame, useVideoConfig} from "remotion";
import {FONT_STACK} from "./constants";

export const AigcLabel: React.FC = () => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();

  const entry = spring({fps, frame, config: {damping: 30, stiffness: 80}});

  return (
    <div
      style={{
        position: "absolute",
        bottom: 28,
        left: 28,
        zIndex: 3,
        display: "inline-flex",
        alignItems: "center",
        padding: "10px 22px",
        borderRadius: 8,
        background: "rgba(0,0,0,0.35)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
        fontFamily: FONT_STACK,
        fontSize: 28,
        fontWeight: 400,
        color: "rgba(255,255,255,0.5)",
        opacity: interpolate(entry, [0, 1], [0, 1]),
        transform: `translateY(${interpolate(entry, [0, 1], [8, 0])}px)`
      }}
    >
      本内容部分使用AI辅助生成
    </div>
  );
};
