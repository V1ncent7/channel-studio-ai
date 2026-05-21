import React from "react";
import {Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from "remotion";
import type {VideoPlan} from "../types";

export type SceneContext = "hook" | "core" | "emotional" | "cta";

export const GuidePresenter: React.FC<{
  overlay: NonNullable<VideoPlan["presenterOverlay"]>;
  isSpeaking?: boolean;
  isHookScene?: boolean;
  isCtaScene?: boolean;
  sceneContext?: SceneContext;
  activeCueStartFrame?: number;
}> = ({overlay, isSpeaking = false, isHookScene = false, isCtaScene = false, sceneContext, activeCueStartFrame}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();

  if (!overlay.enabled) {
    return null;
  }

  const widthPx = overlay.widthPortrait;
  const bottom = overlay.bottomPortrait;
  const right = overlay.rightPortrait;

  // -- Context-aware entry animation --
  const ctx = sceneContext ?? (isHookScene ? "hook" : isCtaScene ? "cta" : "core");
  const springConfig =
    ctx === "hook" ? {damping: 14, stiffness: 140, mass: 0.8}
    : ctx === "emotional" ? {damping: 30, stiffness: 80, mass: 1.0}
    : ctx === "cta" ? {damping: 12, stiffness: 160, mass: 0.7}
    : /* core */ {damping: 22, stiffness: 200, mass: 0.7};
  const entrySpring = spring({fps, frame, config: springConfig});
  const entryTranslateX = ctx === "cta"
    ? 0 // CTA: scale-up from center, no slide
    : interpolate(entrySpring, [0, 1], [ctx === "emotional" ? 0 : 90, 0]);
  const entryOpacity = interpolate(entrySpring, [0, 1], [0, overlay.opacity]);

  // -- Idle micro-motion --
  const breathe = 1 + Math.sin(frame / (fps * 0.32)) * 0.008;
  const floatY = Math.sin(frame / (fps * 0.26)) * 3;

  // -- Per-cue lip-sync --
  const cueFrame = activeCueStartFrame !== undefined ? frame - activeCueStartFrame : frame;
  const lipSyncY = isSpeaking
    ? Math.sin(cueFrame * 0.85) * 1.2 + Math.sin(cueFrame * 1.4) * 0.6
    : 0;
  const lipSyncScale = isSpeaking
    ? 1 + Math.abs(Math.sin(cueFrame * 0.65)) * 0.003
    : 1;

  // -- Scene-context scale --
  const ctaScale = isCtaScene ? 1.04 : 1.0;
  const totalScale = breathe * lipSyncScale * ctaScale;

  // -- CTA glow --
  const dropShadow = "drop-shadow(0 12px 24px rgba(0,0,0,0.40))";
  const glowFilter = isCtaScene
    ? `${dropShadow} drop-shadow(0 0 18px rgba(255,175,50,0.22))`
    : dropShadow;

  return (
    <div
      style={{
        position: "absolute",
        right,
        bottom,
        width: widthPx,
        transform: `translateX(${entryTranslateX}px) translateY(${floatY + lipSyncY}px) scale(${totalScale})`,
        transformOrigin: "bottom right",
        opacity: entryOpacity,
        zIndex: 6,
        pointerEvents: "none"
      }}
    >
      <Img
        src={staticFile(overlay.imageSrc)}
        style={{
          width: "100%",
          height: "auto",
          filter: glowFilter
        }}
      />
    </div>
  );
};
