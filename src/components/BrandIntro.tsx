import React from "react";
import {AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from "remotion";
import {FONT_STACK} from "./constants";
import {clampLinesStyle} from "../lib/text-fit";
import type {VideoPlan} from "../types";

export const BrandIntro: React.FC<
  Pick<VideoPlan, "title" | "subtitle" | "hook"> & {
    coverImageSrc?: string;
    seriesName?: string;
  }
> = ({title, subtitle, coverImageSrc, seriesName}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const titleIn = spring({fps, frame, config: {damping: 140, stiffness: 120}});
  const badgeIn = spring({fps, frame: Math.max(0, frame - 10), config: {damping: 150, stiffness: 100}});
  const subtitleIn = spring({fps, frame: Math.max(0, frame - 16), config: {damping: 150, stiffness: 100}});

  // Slow zoom on cover image
  const imgScale = interpolate(frame, [0, fps * 3.5], [1.06, 1.0], {extrapolateRight: "clamp"});

  return (
    <AbsoluteFill
      style={{
        background: "linear-gradient(160deg, #1a0d07, #3d1d11 30%, #7f4523 65%, #d29d4b)",
        color: "#fff7eb",
        fontFamily: FONT_STACK,
        overflow: "hidden"
      }}
    >
      {/* Cover image — fills lower portion, fades into gradient at top */}
      {coverImageSrc && (
        <>
          <Img
            src={staticFile(coverImageSrc)}
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              width: "100%",
              height: "80%",
              objectFit: "cover",
              objectPosition: "center top",
              transform: `scale(${imgScale})`,
              transformOrigin: "center bottom"
            }}
          />
          {/* Top gradient overlay so title is readable */}
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              height: "55%",
              background: "linear-gradient(180deg, rgba(26,13,7,0.95) 0%, rgba(26,13,7,0.7) 50%, transparent 100%)"
            }}
          />
        </>
      )}

      {/* Text content — positioned at top */}
      <AbsoluteFill
        style={{
          padding: "100px 64px 0",
          alignItems: "center",
          gap: 20,
          zIndex: 2
        }}
      >
        {/* Title */}
        <div
          style={{
            fontSize: 100,
            lineHeight: 1.2,
            fontWeight: 900,
            textAlign: "center",
            transform: `translateY(${interpolate(titleIn, [0, 1], [40, 0])}px)`,
            opacity: titleIn,
            textShadow: "0 4px 24px rgba(0,0,0,0.5), 0 2px 6px rgba(0,0,0,0.4)",
            maxWidth: "92%",
            ...clampLinesStyle(3)
          }}
        >
          {title}
        </div>

        {/* Series badge */}
        {seriesName && (
          <div
            style={{
              marginTop: 12,
              padding: "14px 36px",
              borderRadius: 999,
              background: "rgba(45,120,80,0.85)",
              backdropFilter: "blur(10px)",
              fontSize: 40,
              fontWeight: 700,
              color: "#ffffff",
              opacity: badgeIn,
              transform: `scale(${badgeIn})`,
              textShadow: "0 2px 6px rgba(0,0,0,0.3)"
            }}
          >
            {seriesName}
          </div>
        )}

        {/* Subtitle — one line below badge */}
        {subtitle && (
          <div
            style={{
              marginTop: 8,
              fontSize: 44,
              fontWeight: 500,
              textAlign: "center",
              maxWidth: "90%",
              opacity: subtitleIn * 0.9,
              transform: `translateY(${interpolate(subtitleIn, [0, 1], [16, 0])}px)`,
              textShadow: "0 2px 10px rgba(0,0,0,0.4)"
            }}
          >
            {subtitle}
          </div>
        )}
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
