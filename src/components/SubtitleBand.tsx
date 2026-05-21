import React from "react";
import {interpolate} from "remotion";
import {getActiveSubtitleCue, getSubtitleProgress} from "../lib/captions";
import {clampLinesStyle} from "../lib/text-fit";
import {FONT_STACK} from "./constants";
import {isEmphasisText} from "./helpers";
import {CharacterReveal} from "./CharacterReveal";
import type {SubtitleCue} from "../types";

export const SubtitleBand: React.FC<{
  cues: SubtitleCue[];
  frame: number;
  accent: string;
}> = ({cues, frame}) => {
  const cue = getActiveSubtitleCue(cues, frame);

  if (!cue) return null;

  const progress = getSubtitleProgress(cue, frame);
  const fontSize = 84; // 84px on 1080x1920 canvas ~ 35px on phone — elder-readable
  const padding = "24px 44px";

  // Entrance slide-up -- quick 3-frame entrance to minimize perceived subtitle delay
  const cueAge = frame - cue.startFrame;
  const entranceY = interpolate(cueAge, [0, 3], [6, 0], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});
  const entranceOpacity = interpolate(cueAge, [0, 3], [0.4, 1], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});

  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 540,
        display: "flex",
        justifyContent: "center",
        zIndex: 5,
        pointerEvents: "none"
      }}
    >
      <div
        style={{
          position: "relative",
          maxWidth: "92%",
          padding,
          borderRadius: 22,
          background: "rgba(0, 0, 0, 0.70)",
          backdropFilter: "blur(18px)",
          WebkitBackdropFilter: "blur(18px)",
          border: "1px solid rgba(255,255,255,0.08)",
          fontSize,
          lineHeight: 1.65,
          fontWeight: 800,
          textAlign: "center",
          fontFamily: FONT_STACK,
          overflow: "hidden",
          transform: `translateY(${entranceY}px)`,
          opacity: entranceOpacity
        }}
      >
        {/* Progress bar */}
        <div
          style={{
            position: "absolute",
            bottom: 0,
            left: 0,
            width: `${Math.round(progress * 100)}%`,
            height: 4,
            background: "linear-gradient(90deg, #ffd54f, #f0a030)",
            borderRadius: "0 2px 0 0"
          }}
        />
        {/* Character-level karaoke reveal with emphasis detection */}
        <div style={{position: "relative", ...clampLinesStyle(2)}}>
          <CharacterReveal text={cue.text} progress={progress} emphasis={isEmphasisText(cue.text)} />
        </div>
      </div>
    </div>
  );
};
