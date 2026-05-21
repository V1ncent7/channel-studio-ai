// Re-export the Remotion-managed font stack from fonts module
export {FONT_STACK} from "./fonts";

export const STROKE_SHADOW =
  "0 2px 4px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,1), 0 4px 14px rgba(0,0,0,0.7), 3px 3px 0 rgba(0,0,0,0.85), -3px -3px 0 rgba(0,0,0,0.85), 3px -3px 0 rgba(0,0,0,0.85), -3px 3px 0 rgba(0,0,0,0.85), 0 0 8px rgba(0,0,0,0.6)";

/** Cross-dissolve overlap between adjacent scenes (and intro->scene, scene->outro) */
export const CROSSFADE_FRAMES = 15;
