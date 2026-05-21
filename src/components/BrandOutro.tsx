import React from "react";
import {AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from "remotion";
import {FONT_STACK} from "./constants";
import {NextEpisodeTeaser} from "./NextEpisodeTeaser";

/**
 * Reusable CTA closing screen with:
 * - Full-bleed background image (pre-generated in public/outro/)
 * - Profile avatar with follow button
 * - Tap-to-follow pulse animation
 * - Three icon+label CTA cards
 * - Optional "next episode" teaser card
 * - Voiceover audio (played from Video.tsx)
 */

const CTA_BG = "outro/cta-background.png";
const AVATAR = "avatars/wellness-professional-presenter.png";

const CTA_ITEMS = [
  {icon: "\u2B50", text: "点赞收藏"},
  {icon: "\uD83D\uDCE2", text: "转发家人"},
  {icon: "\u270D\uFE0F", text: "评论留言"},
];

export const BrandOutro: React.FC<{nextEpisodeTeaser?: string}> = ({nextEpisodeTeaser}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();

  // Animations
  const avatarIn = spring({fps, frame, config: {damping: 120, stiffness: 140}});
  const followIn = spring({fps, frame: Math.max(0, frame - 10), config: {damping: 130, stiffness: 120}});
  const cardsIn = spring({fps, frame: Math.max(0, frame - 20), config: {damping: 140, stiffness: 100}});

  // Tap-to-follow pulse: repeating pulse every ~1s
  const tapCycle = (frame % Math.round(fps * 0.9)) / Math.round(fps * 0.9);
  const tapScale = 1 + Math.sin(tapCycle * Math.PI) * 0.12;
  const tapOpacity = 0.4 + Math.sin(tapCycle * Math.PI) * 0.6;

  // Finger tap icon bounces in
  const fingerIn = spring({fps, frame: Math.max(0, frame - 15), config: {damping: 100, stiffness: 160}});
  const fingerBounce = Math.sin(frame / (fps * 0.45)) * 4;

  return (
    <AbsoluteFill style={{overflow: "hidden", fontFamily: FONT_STACK}}>
      {/* Background image */}
      <Img
        src={staticFile(CTA_BG)}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: "cover"
        }}
      />

      {/* Dark overlay for text readability */}
      <div style={{
        position: "absolute",
        inset: 0,
        background: "linear-gradient(180deg, rgba(0,0,0,0.3) 0%, rgba(0,0,0,0.5) 50%, rgba(0,0,0,0.6) 100%)"
      }} />

      {/* Content */}
      <AbsoluteFill style={{
        justifyContent: "center",
        alignItems: "center",
        zIndex: 1,
        gap: 0
      }}>
        {/* Avatar + follow button group */}
        <div style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 16,
          marginBottom: 48,
          transform: `translateY(${interpolate(avatarIn, [0, 1], [40, 0])}px)`,
          opacity: avatarIn
        }}>
          {/* Avatar circle with ring */}
          <div style={{position: "relative"}}>
            <div style={{
              width: 200,
              height: 200,
              borderRadius: "50%",
              overflow: "hidden",
              border: "4px solid rgba(255,213,79,0.8)",
              boxShadow: "0 8px 32px rgba(0,0,0,0.4)"
            }}>
              <Img
                src={staticFile(AVATAR)}
                style={{width: "100%", height: "100%", objectFit: "cover"}}
              />
            </div>

            {/* Tap pulse ring */}
            <div style={{
              position: "absolute",
              inset: -12,
              borderRadius: "50%",
              border: "3px solid rgba(255,213,79,0.5)",
              transform: `scale(${tapScale})`,
              opacity: tapOpacity,
              pointerEvents: "none"
            }} />

            {/* Finger tap icon */}
            <div style={{
              position: "absolute",
              bottom: -8,
              right: -8,
              fontSize: 48,
              opacity: fingerIn,
              transform: `translateY(${fingerBounce}px) scale(${fingerIn})`,
              filter: "drop-shadow(0 2px 6px rgba(0,0,0,0.5))"
            }}>
              {"\uD83D\uDC46"}
            </div>
          </div>

          {/* Follow button */}
          <div style={{
            padding: "14px 48px",
            borderRadius: 999,
            background: "linear-gradient(135deg, #ff4757, #ff6b81)",
            color: "#ffffff",
            fontSize: 40,
            fontWeight: 800,
            boxShadow: "0 4px 16px rgba(255,71,87,0.4)",
            transform: `scale(${followIn})`,
            opacity: followIn
          }}>
            + 关注
          </div>
        </div>

        {/* CTA cards row */}
        <div style={{
          display: "flex",
          gap: 36,
          opacity: cardsIn,
          transform: `translateY(${interpolate(cardsIn, [0, 1], [20, 0])}px)`
        }}>
          {CTA_ITEMS.map((item, i) => {
            const itemIn = spring({fps, frame: Math.max(0, frame - 24 - i * 5), config: {damping: 140, stiffness: 120}});
            return (
              <div key={i} style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 10,
                opacity: itemIn,
                transform: `translateY(${interpolate(itemIn, [0, 1], [16, 0])}px)`
              }}>
                <div style={{
                  width: 88,
                  height: 88,
                  borderRadius: 24,
                  background: "rgba(255,255,255,0.12)",
                  backdropFilter: "blur(10px)",
                  border: "1px solid rgba(255,255,255,0.15)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 40
                }}>
                  {item.icon}
                </div>
                <div style={{
                  fontSize: 32,
                  fontWeight: 700,
                  color: "rgba(255,255,255,0.9)",
                  textShadow: "0 2px 8px rgba(0,0,0,0.5)"
                }}>
                  {item.text}
                </div>
              </div>
            );
          })}
        </div>
      </AbsoluteFill>

      {/* Next episode teaser — shown when part of a series */}
      {nextEpisodeTeaser && (
        <NextEpisodeTeaser text={nextEpisodeTeaser} />
      )}
    </AbsoluteFill>
  );
};
