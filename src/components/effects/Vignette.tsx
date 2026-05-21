import React from "react";

/** Cinematic vignette -- darkens edges to focus attention on center content */
export const Vignette: React.FC<{intensity?: number}> = ({intensity = 0.55}) => (
  <div
    style={{
      position: "absolute",
      inset: 0,
      background: `radial-gradient(ellipse 80% 80% at 50% 50%, transparent 35%, rgba(0,0,0,${intensity}) 100%)`,
      zIndex: 3,
      pointerEvents: "none"
    }}
  />
);
