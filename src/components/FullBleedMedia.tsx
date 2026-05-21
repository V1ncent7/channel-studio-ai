import React from "react";
import {AbsoluteFill, Img, OffthreadVideo, staticFile, useCurrentFrame} from "remotion";
import {CameraMotionBlur} from "@remotion/motion-blur";
import {Vignette} from "./effects/Vignette";
import {FilmGrain} from "./effects/FilmGrain";
import {kenBurnsTransform} from "./effects/AnimationPresets";
import type {VideoScene} from "../types";

type MotionPreset = {
  scaleFrom: number;
  scaleTo: number;
  panXFrom: number;
  panXTo: number;
  panYFrom: number;
  panYTo: number;
};

// All presets are center-biased: pans are modest (<=12px) and always settle near center
// so the subject -- typically centered per the image prompt guidelines -- stays in frame.
// Elder-friendly presets: max 5% zoom, max 8px pan for vestibular comfort
export const MOTION_PRESETS: MotionPreset[] = [
  // Slow zoom-out, slight left drift -- reveals scene gradually
  {scaleFrom: 1.04, scaleTo: 1.0, panXFrom: 0, panXTo: -6, panYFrom: 0, panYTo: 0},
  // Gentle zoom-in, slow upward float
  {scaleFrom: 1.0, scaleTo: 1.05, panXFrom: 0, panXTo: 0, panYFrom: 0, panYTo: -6},
  // Zoom-out with subtle left-to-slightly-right settle
  {scaleFrom: 1.03, scaleTo: 1.0, panXFrom: -5, panXTo: 5, panYFrom: 0, panYTo: 0},
  // Gentle zoom-in, diagonal drift to draw eye inward
  {scaleFrom: 1.0, scaleTo: 1.04, panXFrom: 5, panXTo: -4, panYFrom: -5, panYTo: 4},
  // Zoom-out from slightly high -- reveals full person
  {scaleFrom: 1.05, scaleTo: 1.0, panXFrom: 0, panXTo: 0, panYFrom: -8, panYTo: 0},
  // Lock on center, very subtle right lean then back
  {scaleFrom: 1.0, scaleTo: 1.03, panXFrom: 6, panXTo: -5, panYFrom: 0, panYTo: 0},
  // Zoom-in from wide, settle on subject
  {scaleFrom: 1.04, scaleTo: 1.01, panXFrom: 0, panXTo: 4, panYFrom: 5, panYTo: -4},
];

export const FullBleedMedia: React.FC<{scene: VideoScene; sceneIndex: number; durationInFrames: number; enableMotionBlur?: boolean}> = ({scene, sceneIndex, durationInFrames, enableMotionBlur = false}) => {
  const frame = useCurrentFrame();
  const presetIdx = scene.kenBurnsPresetIndex ?? (sceneIndex % MOTION_PRESETS.length);
  const motion = MOTION_PRESETS[presetIdx % MOTION_PRESETS.length];
  // Use ease-in-out easing via cubic interpolation over the full scene duration
  const t = durationInFrames > 0 ? Math.min(1, frame / durationInFrames) : 0;
  const eased = t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t; // ease-in-out quad
  const scale = motion.scaleFrom + (motion.scaleTo - motion.scaleFrom) * eased;
  const panX = motion.panXFrom + (motion.panXTo - motion.panXFrom) * eased;
  const panY = motion.panYFrom + (motion.panYTo - motion.panYFrom) * eased;

  const mediaTransform = kenBurnsTransform(panX, panY, scale);
  const parallaxTransform = kenBurnsTransform(panX * 1.3, panY * 1.3, 1);

  const mediaContent = (
    <>
      {scene.videoSrc ? (
        <OffthreadVideo
          src={staticFile(scene.videoSrc)}
          muted
          style={{width: "100%", height: "100%", objectFit: "cover", transform: mediaTransform}}
        />
      ) : scene.imageSrc ? (
        <Img
          src={staticFile(scene.imageSrc)}
          style={{width: "100%", height: "100%", objectFit: "cover", transform: mediaTransform}}
        />
      ) : null}

      {/* Parallax depth: gradient overlay moves 1.3x faster than background, creating 2.5D depth */}
      <div
        style={{
          position: "absolute",
          inset: "-5%",
          width: "110%",
          height: "110%",
          background: "linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.05) 30%, rgba(0,0,0,0.25) 55%, rgba(0,0,0,0.65) 100%)",
          transform: parallaxTransform
        }}
      />
    </>
  );

  return (
    <AbsoluteFill style={{overflow: "hidden"}}>
      {/* Optional motion blur: wraps Ken Burns for cinematic feel on image scenes only */}
      {enableMotionBlur && !scene.videoSrc ? (
        <CameraMotionBlur samples={4} shutterAngle={90}>
          {mediaContent}
        </CameraMotionBlur>
      ) : (
        mediaContent
      )}

      <Vignette intensity={0.5} />
      <FilmGrain opacity={0.03} />
      {/* Emotional color grading -- tint scene with palette accent for mood */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundColor: scene.palette?.accent ?? "transparent",
          opacity: 0.1,
          mixBlendMode: "soft-light",
          zIndex: 2,
          pointerEvents: "none"
        }}
      />
    </AbsoluteFill>
  );
};
