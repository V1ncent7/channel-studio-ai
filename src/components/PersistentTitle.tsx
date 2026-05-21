import React from "react";
import {AbsoluteFill, interpolate, useCurrentFrame} from "remotion";

type PersistentTitleProps = {
  title: string;
  /** Optional accent portion of the title to highlight in red/accent color */
  accentText?: string;
  accentColor?: string;
  style?: "ink-painting" | "modern";
};

/**
 * Persistent title overlay that stays visible across all scenes.
 * Modeled after the reference "四季中式养生" ink painting videos:
 * - Large bold text pinned at the top
 * - Key phrase highlighted in accent color
 * - Subtle entry animation, then static
 */
export const PersistentTitle: React.FC<PersistentTitleProps> = ({
  title,
  accentText,
  accentColor = "#C62828",
  style = "ink-painting"
}) => {
  const frame = useCurrentFrame();

  const opacity = interpolate(frame, [0, 15], [0, 1], {
    extrapolateRight: "clamp"
  });
  const translateY = interpolate(frame, [0, 20], [-12, 0], {
    extrapolateRight: "clamp"
  });

  const isInkPainting = style === "ink-painting";

  // Split title around accent text if provided
  const renderTitle = () => {
    if (!accentText || !title.includes(accentText)) {
      return <span>{title}</span>;
    }
    const idx = title.indexOf(accentText);
    const before = title.slice(0, idx);
    const after = title.slice(idx + accentText.length);
    return (
      <>
        {before && <span>{before}</span>}
        <span style={{color: accentColor}}>{accentText}</span>
        {after && <span>{after}</span>}
      </>
    );
  };

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-start",
        alignItems: "center",
        pointerEvents: "none",
        zIndex: 4
      }}
    >
      <div
        style={{
          marginTop: isInkPainting ? 80 : 60,
          opacity,
          transform: `translateY(${translateY}px)`,
          textAlign: "center",
          padding: "0 40px",
          maxWidth: "90%"
        }}
      >
        <h1
          style={{
            fontSize: isInkPainting ? 68 : 56,
            fontWeight: 900,
            color: isInkPainting ? "#3E2723" : "#FFFFFF",
            lineHeight: 1.3,
            letterSpacing: isInkPainting ? 5 : 2,
            textShadow: isInkPainting
              ? "2px 2px 8px rgba(0,0,0,0.15), 0 0 20px rgba(245,240,232,0.8)"
              : "2px 2px 12px rgba(0,0,0,0.7), 0 0 4px rgba(0,0,0,0.5)",
            fontFamily: isInkPainting
              ? '"Noto Serif SC", "Source Han Serif SC", "SimSun", serif'
              : '"Noto Sans SC", "Source Han Sans SC", sans-serif',
            margin: 0
          }}
        >
          {renderTitle()}
        </h1>
      </div>
    </AbsoluteFill>
  );
};
