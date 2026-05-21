import type React from "react";

const clamp = (value: number, min: number, max: number): number => {
  return Math.max(min, Math.min(max, value));
};

const getLengthPenalty = (text: string, comfortableLength: number, weight: number): number => {
  return Math.max(0, text.trim().length - comfortableLength) * weight;
};

export const getAdaptiveTitleSize = (text: string, isPortrait: boolean): number => {
  const max = isPortrait ? 88 : 68;
  const min = isPortrait ? 60 : 48;
  return clamp(max - getLengthPenalty(text, isPortrait ? 16 : 22, 1.5), min, max);
};

export const getAdaptiveSummarySize = (text: string, isPortrait: boolean): number => {
  const max = isPortrait ? 44 : 36;
  const min = isPortrait ? 36 : 28;
  return clamp(max - getLengthPenalty(text, isPortrait ? 30 : 48, 0.3), min, max);
};

export const getAdaptiveBulletSize = (
  bullets: string[],
  isPortrait: boolean
): number => {
  const longest = bullets.reduce((max, bullet) => Math.max(max, bullet.length), 0);
  const max = isPortrait ? 42 : 32;
  const min = isPortrait ? 36 : 26;
  const penalty = getLengthPenalty("x".repeat(longest), isPortrait ? 16 : 24, 0.5) + Math.max(0, bullets.length - 3) * 1.0;
  return clamp(max - penalty, min, max);
};

export const getAdaptiveCaptionSize = (text: string, isPortrait: boolean): number => {
  const max = isPortrait ? 48 : 38;
  const min = isPortrait ? 36 : 28;
  return clamp(max - getLengthPenalty(text, isPortrait ? 14 : 18, 0.35), min, max);
};

export const clampLinesStyle = (lines: number): React.CSSProperties => {
  return {
    display: "-webkit-box",
    WebkitLineClamp: lines,
    WebkitBoxOrient: "vertical",
    overflow: "hidden"
  };
};
