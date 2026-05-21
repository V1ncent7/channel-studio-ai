/**
 * Motion Brief Generator — deterministic camera/motion specs per scene.
 *
 * Creates structured motion specifications for Seedance video generation
 * and Ken Burns fallback presets. Uses scene mood (from sfx.ts) and position
 * to select contextually appropriate camera movements.
 *
 * No LLM calls needed — pure heuristic.
 */

import {classifySceneMood} from "./sfx";
import type {VideoPlan, VideoScene} from "../types";

// ── Camera motion types ─────────────────────────────────────

export type CameraMotion =
  | "static"
  | "slow-push-in"
  | "slow-pull-out"
  | "pan-left"
  | "pan-right"
  | "tilt-up"
  | "tilt-down"
  | "dolly-in"
  | "tracking-left"
  | "crane-up";

export type MotionIntensity = "minimal" | "gentle" | "moderate";

export type KenBurnsPresetId =
  | "zoom-in-center"
  | "zoom-out-center"
  | "pan-left-to-right"
  | "pan-right-to-left"
  | "zoom-in-upper"
  | "subtle-drift"
  | "zoom-out-wide";

export type MotionBrief = {
  sceneId: string;
  cameraMotion: CameraMotion;
  motionIntensity: MotionIntensity;
  focalPoint: string;
  pacing: "slow" | "measured" | "steady";
  motionDescription: string;
  kenBurnsPresetId: KenBurnsPresetId;
  /** Index into Video.tsx MOTION_PRESETS array (0-6) */
  kenBurnsPresetIndex: number;
};

// ── Motion selection rules ──────────────────────────────────

type MotionRule = {
  camera: CameraMotion;
  intensity: MotionIntensity;
  pacing: MotionBrief["pacing"];
  focalHint: string;
  kenBurns: KenBurnsPresetId;
  kenBurnsIndex: number;
  description: string;
};

const HOOK_MOTION: MotionRule = {
  camera: "dolly-in",
  intensity: "moderate",
  pacing: "measured",
  focalHint: "主角面部或关键物品",
  kenBurns: "zoom-in-center",
  kenBurnsIndex: 1,
  description: "Camera slowly pushes in toward the subject, building urgency and drawing the viewer into the hook."
};

const CTA_MOTION: MotionRule = {
  camera: "slow-pull-out",
  intensity: "gentle",
  pacing: "slow",
  focalHint: "主角全身或家庭场景",
  kenBurns: "zoom-out-wide",
  kenBurnsIndex: 4,
  description: "Camera gently pulls back to reveal the full scene, creating a sense of warmth and resolution."
};

const MOOD_MOTIONS: Record<string, MotionRule[]> = {
  "tech-tutorial": [
    {camera: "slow-push-in", intensity: "gentle", pacing: "measured", focalHint: "手部和手机屏幕", kenBurns: "zoom-in-center", kenBurnsIndex: 1, description: "Slow push in on hands and device screen to focus on the action being demonstrated."},
    {camera: "tilt-down", intensity: "minimal", pacing: "slow", focalHint: "屏幕界面", kenBurns: "zoom-in-upper", kenBurnsIndex: 4, description: "Gentle tilt down from face to device, following the viewer's gaze to the screen."},
    {camera: "static", intensity: "minimal", pacing: "steady", focalHint: "操作全景", kenBurns: "subtle-drift", kenBurnsIndex: 5, description: "Static framing with minimal movement, keeping the tutorial action clear and readable."}
  ],
  "warm-family": [
    {camera: "slow-pull-out", intensity: "gentle", pacing: "slow", focalHint: "家人互动", kenBurns: "zoom-out-center", kenBurnsIndex: 0, description: "Gentle pull-out revealing the warm family setting, emphasizing togetherness."},
    {camera: "tracking-left", intensity: "gentle", pacing: "slow", focalHint: "人物之间", kenBurns: "pan-left-to-right", kenBurnsIndex: 2, description: "Slow tracking shot connecting family members, building emotional warmth."},
    {camera: "crane-up", intensity: "minimal", pacing: "slow", focalHint: "家庭全景", kenBurns: "zoom-out-wide", kenBurnsIndex: 4, description: "Subtle crane-up to establish the home environment and family space."}
  ],
  "health-care": [
    {camera: "slow-push-in", intensity: "gentle", pacing: "measured", focalHint: "健康物品特写", kenBurns: "zoom-in-center", kenBurnsIndex: 1, description: "Slow push toward health-related objects (medicine, water, food) to establish importance."},
    {camera: "pan-right", intensity: "minimal", pacing: "slow", focalHint: "从人物到物品", kenBurns: "pan-right-to-left", kenBurnsIndex: 6, description: "Gentle pan from the person to the health-related item, connecting action to result."},
    {camera: "tilt-up", intensity: "gentle", pacing: "slow", focalHint: "从物品到面部表情", kenBurns: "zoom-out-center", kenBurnsIndex: 0, description: "Tilt up from hands/objects to the character's reassuring expression."}
  ],
  "safety-alert": [
    {camera: "slow-push-in", intensity: "moderate", pacing: "measured", focalHint: "警示元素", kenBurns: "zoom-in-center", kenBurnsIndex: 1, description: "Deliberate push-in to create focus on the danger/risk being highlighted."},
    {camera: "pan-left", intensity: "gentle", pacing: "measured", focalHint: "从风险到防护", kenBurns: "pan-left-to-right", kenBurnsIndex: 2, description: "Pan from the risk element to the protective action, guiding attention."},
    {camera: "static", intensity: "minimal", pacing: "steady", focalHint: "关键信息", kenBurns: "subtle-drift", kenBurnsIndex: 5, description: "Stable framing for key safety information, avoiding distraction."}
  ],
  "nature-calm": [
    {camera: "slow-pull-out", intensity: "gentle", pacing: "slow", focalHint: "自然环境", kenBurns: "zoom-out-wide", kenBurnsIndex: 4, description: "Gentle pull-out to reveal the peaceful natural setting."},
    {camera: "pan-right", intensity: "gentle", pacing: "slow", focalHint: "公园或户外", kenBurns: "pan-right-to-left", kenBurnsIndex: 6, description: "Slow pan across the outdoor scene, creating a sense of calm and space."},
    {camera: "tilt-up", intensity: "minimal", pacing: "slow", focalHint: "从近处到远景", kenBurns: "zoom-out-center", kenBurnsIndex: 0, description: "Gentle tilt up from close nature detail to the wider environment."}
  ],
  "food-cooking": [
    {camera: "slow-push-in", intensity: "gentle", pacing: "measured", focalHint: "食材或烹饪过程", kenBurns: "zoom-in-center", kenBurnsIndex: 1, description: "Push in on food or cooking action to emphasize detail and quality."},
    {camera: "tilt-down", intensity: "minimal", pacing: "slow", focalHint: "从人物到食物", kenBurns: "zoom-in-upper", kenBurnsIndex: 4, description: "Tilt from the cook's face to the dish, following the action naturally."},
    {camera: "pan-left", intensity: "gentle", pacing: "measured", focalHint: "厨房全景", kenBurns: "pan-left-to-right", kenBurnsIndex: 2, description: "Pan across the kitchen setup showing ingredients and preparation."}
  ],
  "neutral": [
    {camera: "slow-push-in", intensity: "gentle", pacing: "measured", focalHint: "主角", kenBurns: "zoom-in-center", kenBurnsIndex: 1, description: "Standard gentle push toward the subject."},
    {camera: "slow-pull-out", intensity: "gentle", pacing: "slow", focalHint: "场景全貌", kenBurns: "zoom-out-center", kenBurnsIndex: 0, description: "Standard gentle pull to reveal the scene."},
    {camera: "pan-right", intensity: "minimal", pacing: "slow", focalHint: "环境", kenBurns: "pan-right-to-left", kenBurnsIndex: 6, description: "Gentle contextual pan."}
  ]
};

// ── Main generation ─────────────────────────────────────────

export const generateMotionBriefs = (plan: VideoPlan): MotionBrief[] => {
  const total = plan.scenes.length;
  const briefs: MotionBrief[] = [];
  let lastMotion: CameraMotion | null = null;

  for (let i = 0; i < total; i++) {
    const scene = plan.scenes[i];
    const mood = classifySceneMood(scene);

    // Position-based overrides
    let rule: MotionRule;
    if (i === 0) {
      rule = HOOK_MOTION;
    } else if (i === total - 1) {
      rule = CTA_MOTION;
    } else {
      // Select from mood-specific options, avoiding consecutive repeats
      const options = MOOD_MOTIONS[mood] ?? MOOD_MOTIONS["neutral"];
      const filtered = options.filter((r) => r.camera !== lastMotion);
      const candidates = filtered.length > 0 ? filtered : options;
      // Cycle through candidates based on scene index
      rule = candidates[i % candidates.length];
    }

    lastMotion = rule.camera;

    briefs.push({
      sceneId: scene.id,
      cameraMotion: rule.camera,
      motionIntensity: rule.intensity,
      focalPoint: rule.focalHint,
      pacing: rule.pacing,
      motionDescription: rule.description,
      kenBurnsPresetId: rule.kenBurns,
      kenBurnsPresetIndex: rule.kenBurnsIndex
    });
  }

  return briefs;
};

/**
 * Format a motion brief into a prose prompt for Seedance/video model.
 */
export const formatMotionPrompt = (brief: MotionBrief): string => {
  return [
    `Camera: ${brief.cameraMotion} at ${brief.motionIntensity} intensity.`,
    `Focal point: ${brief.focalPoint}.`,
    `Pacing: ${brief.pacing}, stable framing for elderly viewers.`,
    brief.motionDescription,
    "Duration: 5 seconds, single continuous shot.",
    "Maintain stable framing — no sudden movements or fast cuts."
  ].join(" ");
};
