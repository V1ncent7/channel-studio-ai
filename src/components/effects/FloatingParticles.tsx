import React from "react";
import {useCurrentFrame, useVideoConfig} from "remotion";

export const FloatingParticles: React.FC<{count: number; seed: number}> = ({count, seed}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();

  const particles = React.useMemo(() => {
    return Array.from({length: count}, (_, i) => {
      const hash = ((seed + i) * 2654435761) >>> 0;
      return {
        x: (hash % 1000) / 1000,
        y: ((hash >> 10) % 1000) / 1000,
        size: 2 + (hash % 5),
        speed: 0.15 + ((hash >> 15) % 100) / 400,
        phase: ((hash >> 20) % 628) / 100
      };
    });
  }, [count, seed]);

  return (
    <>
      {particles.map((p, i) => {
        const t = frame / fps;
        const x = ((p.x * width + Math.sin(t * p.speed + p.phase) * 40) % (width + 20)) - 10;
        const y = ((p.y * height - t * 12 * p.speed) % (height + 20) + height + 20) % (height + 20) - 10;
        const alpha = 0.15 + Math.sin(t * 1.5 + p.phase) * 0.1;
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: x,
              top: y,
              width: p.size,
              height: p.size,
              borderRadius: "50%",
              background: `rgba(255, 213, 79, ${alpha})`,
              filter: `blur(${p.size > 4 ? 1 : 0}px)`,
              pointerEvents: "none"
            }}
          />
        );
      })}
    </>
  );
};
