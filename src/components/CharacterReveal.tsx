import React from "react";
import {interpolate} from "remotion";

/**
 * Per-character karaoke reveal -- each CJK character transitions from white to gold
 * as the playhead sweeps through, matching the native Douyin subtitle style.
 */
export const CharacterReveal: React.FC<{text: string; progress: number; emphasis?: boolean}> = ({text, progress, emphasis = false}) => {
  const chars = Array.from(text); // handles multi-byte CJK correctly
  const n = chars.length;
  return (
    <>
      {chars.map((char, i) => {
        // Overlap reveal window by 0.5 char so transition feels smooth, not steppy
        const charProgress = Math.max(0, Math.min(1, (progress * n - i + 0.5) / 1.5));
        const isGold = charProgress > 0.5;
        // Reactive typography: recently-revealed chars get a tiny upward bounce
        const isJustRevealed = charProgress > 0.3 && charProgress < 0.85;
        const bounceY = isJustRevealed ? Math.sin(charProgress * Math.PI) * -2 : 0;
        // Letter-spacing expands slightly as chars reveal
        const spacing = charProgress > 0.1 ? interpolate(charProgress, [0.1, 0.6], [-0.4, 0], {extrapolateLeft: "clamp", extrapolateRight: "clamp"}) : -0.4;
        // Emphasis text gets warmer gold and stronger glow
        const goldColor = emphasis ? "#ffca28" : "#ffd54f";
        const glowShadow = emphasis
          ? "0 0 12px rgba(255,180,40,0.7), 0 0 4px rgba(255,200,60,0.5)"
          : "0 0 8px rgba(255,200,60,0.5)";
        return (
          <span
            key={i}
            style={{
              color: isGold ? goldColor : "#ffffff",
              opacity: 0.25 + charProgress * 0.75,
              display: "inline",
              textShadow: isGold ? glowShadow : "0 2px 6px rgba(0,0,0,0.6), 0 0 3px rgba(0,0,0,0.4)",
              transform: `translateY(${bounceY}px)`,
              letterSpacing: spacing,
              transition: "letter-spacing 0.05s"
            }}
          >
            {char}
          </span>
        );
      })}
    </>
  );
};
