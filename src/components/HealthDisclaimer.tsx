import React from "react";
import {AbsoluteFill} from "remotion";

type HealthDisclaimerProps = {
  text?: string;
};

/**
 * Health content disclaimer shown at the bottom of scenes.
 * Modeled after reference videos: semi-transparent small text.
 * Default: "内容仅供参考，如有不适请线下就医"
 */
export const HealthDisclaimer: React.FC<HealthDisclaimerProps> = ({
  text = "内容仅供参考，如有不适请线下就医"
}) => {
  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-end",
        alignItems: "center",
        pointerEvents: "none",
        zIndex: 3
      }}
    >
      <div
        style={{
          marginBottom: 28,
          padding: "8px 20px",
          borderRadius: 6,
          backgroundColor: "rgba(0,0,0,0.3)",
          backdropFilter: "blur(6px)"
        }}
      >
        <span
          style={{
            fontSize: 28,
            color: "rgba(255,255,255,0.65)",
            fontFamily: '"Noto Sans SC", "Source Han Sans SC", sans-serif',
            letterSpacing: 1
          }}
        >
          {text}
        </span>
      </div>
    </AbsoluteFill>
  );
};
