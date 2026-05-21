import React from "react";
import {useCurrentFrame} from "remotion";

/** Film grain -- SVG feTurbulence changes seed every 3 frames for animated noise */
export const FilmGrain: React.FC<{opacity?: number}> = ({opacity = 0.032}) => {
  const frame = useCurrentFrame();
  const seed = Math.floor(frame / 3);
  const id = `grain-${seed}`;
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 9,
        pointerEvents: "none",
        opacity,
        mixBlendMode: "soft-light"
      }}
    >
      <svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <filter id={id} x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
            <feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="4" seed={seed} stitchTiles="stitch" result="noise" />
            <feColorMatrix type="saturate" values="0" in="noise" />
          </filter>
        </defs>
        <rect width="100%" height="100%" filter={`url(#${id})`} />
      </svg>
    </div>
  );
};
