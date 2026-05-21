import React from "react";
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from "remotion";
import {buildSubtitleCues, buildSubtitleCuesFromSegments} from "../lib/captions";
import {clampLinesStyle, getAdaptiveTitleSize} from "../lib/text-fit";
import {FONT_STACK, STROKE_SHADOW} from "./constants";
import {isProductionTitle} from "./helpers";
import {FullBleedMedia} from "./FullBleedMedia";
import {SceneProgressDots} from "./SceneProgressDots";
import {ProgressiveBullet} from "./ProgressiveBullet";
import {GuidePresenter, type SceneContext} from "./GuidePresenter";
import {SubtitleBand} from "./SubtitleBand";
import {SceneTitleCard} from "./SceneTitleCard";
import {MidRollHook} from "./MidRollHook";
import {SceneNumberBadge} from "./SceneNumberBadge";
import type {VideoPlan, VideoScene} from "../types";

export const SceneCard: React.FC<{
  scene: VideoScene;
  sceneNumber: number;
  totalScenes: number;
  durationInFrames: number;
  presenterOverlay?: VideoPlan["presenterOverlay"];
  enableMotionBlur?: boolean;
}> = ({scene, sceneNumber, totalScenes, durationInFrames, presenterOverlay, enableMotionBlur = false}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const titleIn = spring({fps, frame, config: {damping: 160, stiffness: 115}});
  const titleSize = getAdaptiveTitleSize(scene.title, true);

  const cues = React.useMemo(
    () =>
      scene.subtitleSegments && scene.subtitleSegments.length > 0
        ? buildSubtitleCuesFromSegments(scene.subtitleSegments, fps, durationInFrames)
        : buildSubtitleCues(scene.voiceover, durationInFrames),
    [scene.subtitleSegments, scene.voiceover, durationInFrames, fps]
  );

  const isHook = sceneNumber === 1;
  const isCta = sceneNumber === totalScenes;
  const isCore = !isHook && !isCta;
  // Core scene index (0-based, among core scenes only)
  const coreIndex = isCore ? sceneNumber - 2 : -1;
  const coreTotal = Math.max(1, totalScenes - 2);
  // Mid-roll hook: show on the core scene closest to 50%, offset +1 to ensure
  // the viewer has seen content before seeing "精华在后面"
  const midRollSceneNumber = Math.ceil(totalScenes / 2) + (totalScenes <= 5 ? 1 : 0);
  const showMidRollHook = isCore && sceneNumber === midRollSceneNumber && totalScenes >= 5;

  // Gentle zoom-in on scene entry
  const ENTRY_FRAMES = 15;
  const zoomIn = interpolate(frame, [0, ENTRY_FRAMES], [1.03, 1.0], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});

  // CTA scene: limit to 2 bullets
  const visibleBullets = isCta ? scene.bullets.slice(0, 2) : scene.bullets;

  return (
    <AbsoluteFill
      style={{
        background: `linear-gradient(160deg, ${scene.palette.backgroundFrom}, ${scene.palette.backgroundTo})`,
        overflow: "hidden",
        fontFamily: FONT_STACK,
        transform: `scale(${zoomIn})`
      }}
    >
      {(scene.videoSrc || scene.imageSrc) && (
        <FullBleedMedia scene={scene} sceneIndex={sceneNumber - 1} durationInFrames={durationInFrames} enableMotionBlur={enableMotionBlur} />
      )}

      <SceneProgressDots current={sceneNumber} total={totalScenes} />

      {/* Scene title card removed — the large title text already serves this purpose */}

      {/* Hook scene: title at top, let image fill lower area */}
      {isHook ? (
        <AbsoluteFill
          style={{
            zIndex: 4,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: "100px 48px 0",
            gap: 20,
            pointerEvents: "none"
          }}
        >
          {!isProductionTitle(scene.title) && (
            <div
              style={{
                fontSize: Math.min(titleSize, 110),
                lineHeight: 1.2,
                fontWeight: 900,
                color: "#ffffff",
                textShadow: STROKE_SHADOW,
                textAlign: "center",
                transform: `translateY(${interpolate(titleIn, [0, 1], [30, 0])}px)`,
                opacity: titleIn,
                maxWidth: "92%",
                ...clampLinesStyle(3)
              }}
            >
              {scene.title}
            </div>
          )}

          {/* Hook: show max 1 bullet as a subtitle tag */}
          {visibleBullets.length > 0 && (
            <div
              style={{
                marginTop: 8,
                padding: "12px 28px",
                borderRadius: 999,
                background: "rgba(0,0,0,0.4)",
                backdropFilter: "blur(10px)",
                fontSize: 40,
                fontWeight: 600,
                color: "rgba(255,255,255,0.9)",
                opacity: titleIn,
                textShadow: "0 2px 6px rgba(0,0,0,0.5)"
              }}
            >
              {visibleBullets[0]}
            </div>
          )}
        </AbsoluteFill>
      ) : (
        /* Core / CTA scenes: title + bullets at top */
        <AbsoluteFill
          style={{
            zIndex: 4,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: "100px 56px 0",
            gap: 20
          }}
        >
          {!isProductionTitle(scene.title) && (
            <div
              style={{
                fontSize: titleSize,
                lineHeight: 1.15,
                fontWeight: 900,
                color: "#ffffff",
                textShadow: STROKE_SHADOW,
                textAlign: "center",
                transform: `translateY(${interpolate(titleIn, [0, 1], [30, 0])}px)`,
                opacity: titleIn,
                maxWidth: "92%",
                ...clampLinesStyle(3)
              }}
            >
              {scene.title}
            </div>
          )}

          {visibleBullets.map((bullet, index) => (
            <ProgressiveBullet
              key={bullet}
              bullet={bullet}
              index={index}
              total={visibleBullets.length}
              durationInFrames={durationInFrames}
            />
          ))}
        </AbsoluteFill>
      )}

      {presenterOverlay ? (
        <GuidePresenter
          overlay={presenterOverlay}
          isSpeaking={cues.some((c) => frame >= c.startFrame && frame < c.endFrame)}
          isHookScene={isHook}
          isCtaScene={isCta}
          sceneContext={
            isHook ? "hook"
            : isCta ? "cta"
            : /[情感心动温暖陪伴放松冥想]/.test(scene.summary) ? "emotional"
            : "core" as SceneContext
          }
          activeCueStartFrame={cues.find((c) => frame >= c.startFrame && frame < c.endFrame)?.startFrame}
        />
      ) : null}

      <SubtitleBand cues={cues} frame={frame} accent={scene.palette.accent} />

      {/* Core scene number badge: ① / 4 */}
      {isCore && (
        <SceneNumberBadge coreIndex={coreIndex} coreTotal={coreTotal} />
      )}

      {/* Mid-roll retention hook: "接着往下看" */}
      {showMidRollHook && (
        <MidRollHook seed={scene.title} durationInFrames={durationInFrames} />
      )}
    </AbsoluteFill>
  );
};
