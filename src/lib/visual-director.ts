/**
 * Visual Director Skill — generates structured image specifications per scene via LLM.
 *
 * Post-plan enrichment that replaces the bloated buildStyleAnchor() repetition with
 * scene-specific, structured visual directives. Each directive includes SUBJECT/SETTING/
 * ACTION/CAMERA/STYLE sections and validates against the topic template's promptChecklist.
 *
 * Single LLM call for all scenes → returns VisualDirective[].
 */

import {resolveElderContentPreset} from "./elder-content";
import {resolveTopicTemplate} from "./topic-templates";
import type {CharacterBible} from "./character-workshop";
import type {ScriptProvider} from "./openai";
import type {TraceWriter} from "./trace";
import type {VideoPlan} from "../types";

// ── Types ───────────────────────────────────────────────────

export type ShotType =
  | "extreme-close-up"
  | "close-up"
  | "medium-close"
  | "medium"
  | "medium-wide"
  | "wide"
  | "establishing";

export type VisualDirective = {
  sceneId: string;
  subject: string;
  setting: string;
  action: string;
  camera: {
    shotType: ShotType;
    angle: string;
    movement: string;
  };
  style: string;
  checklistCoverage: {
    matched: string[];
    missing: string[];
  };
  composedPrompt: string;
};

// ── JSON Schema ─────────────────────────────────────────────

const VISUAL_DIRECTIVES_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    directives: {
      type: "array",
      items: {
        type: "object",
        properties: {
          sceneId: {type: "string"},
          subject: {type: "string", description: "Who is in the frame: age, gender, clothing, expression, pose — from the character bible"},
          setting: {type: "string", description: "Where: location, time of day, architectural style, ambient details"},
          action: {type: "string", description: "What is happening: main action, hand position, eye direction, interaction"},
          camera: {
            type: "object",
            properties: {
              shotType: {
                type: "string",
                enum: ["extreme-close-up", "close-up", "medium-close", "medium", "medium-wide", "wide", "establishing"]
              },
              angle: {type: "string", description: "Camera angle: eye-level (default, use for most scenes), slightly-low, or three-quarter. Avoid overhead/top-down/bird's-eye — these disorient elderly viewers."},
              movement: {type: "string", description: "Camera movement: static, slow push, gentle pan, etc."}
            },
            required: ["shotType", "angle", "movement"],
            additionalProperties: false
          },
          style: {type: "string", description: "Visual style notes: lighting, color temperature, depth of field, film look"},
          checklistCoverage: {
            type: "object",
            properties: {
              matched: {type: "array", items: {type: "string"}},
              missing: {type: "array", items: {type: "string"}}
            },
            required: ["matched", "missing"],
            additionalProperties: false
          },
          composedPrompt: {type: "string", description: "Final assembled image generation prompt (150-300 chars) combining all sections above into a single cinematic description. Include character, setting, action, camera, and style. No text/logos/watermarks."}
        },
        required: ["sceneId", "subject", "setting", "action", "camera", "style", "checklistCoverage", "composedPrompt"],
        additionalProperties: false
      }
    }
  },
  required: ["directives"],
  additionalProperties: false
};

// ── Post-generation validation ──────────────────────────────

const SHOT_TYPES_ORDERED: ShotType[] = [
  "extreme-close-up", "close-up", "medium-close", "medium",
  "medium-wide", "wide", "establishing"
];

/**
 * Angles that disorient elderly viewers — replace with eye-level.
 * Allow at most 1 mild high-angle across the entire video.
 */
const DISORIENTING_ANGLES = /overhead|top.down|bird.?s?.eye|俯拍|俯视|鸟瞰|从上往下|高角度/i;

/**
 * Local constraint enforcement after LLM generation:
 * 1. No consecutive identical shot types (visual monotony)
 * 2. Scene 1 must be close-up or medium-close (emotional hook)
 * 3. Last scene must be medium or medium-wide (warm resolution)
 * 4. No overhead/top-down angles — replace with eye-level
 */
const enforceVisualConstraints = (directives: VisualDirective[]): VisualDirective[] => {
  if (directives.length === 0) return directives;

  const result = directives.map((d) => ({...d, camera: {...d.camera}}));

  // Rule 4: Replace disorienting overhead/top-down angles with eye-level
  for (const directive of result) {
    if (DISORIENTING_ANGLES.test(directive.camera.angle)) {
      directive.camera.angle = "eye-level";
    }
  }

  // Rule 2: First scene hook
  const firstShot = result[0].camera.shotType;
  if (firstShot !== "close-up" && firstShot !== "medium-close") {
    result[0].camera.shotType = "close-up";
  }

  // Rule 3: Last scene resolution
  const last = result.length - 1;
  const lastShot = result[last].camera.shotType;
  if (lastShot !== "medium" && lastShot !== "medium-wide") {
    result[last].camera.shotType = "medium";
  }

  // Rule 1: Break consecutive duplicates by cycling to the next type in order
  for (let i = 1; i < result.length; i++) {
    if (result[i].camera.shotType === result[i - 1].camera.shotType) {
      const currentIndex = SHOT_TYPES_ORDERED.indexOf(result[i].camera.shotType);
      // Pick an adjacent type that doesn't repeat the previous
      const candidate = SHOT_TYPES_ORDERED[(currentIndex + 1) % SHOT_TYPES_ORDERED.length];
      // Preserve first/last rules
      if (i === last && candidate !== "medium" && candidate !== "medium-wide") {
        result[i].camera.shotType = "medium-wide";
      } else {
        result[i].camera.shotType = candidate;
      }
    }
  }

  return result;
};

// ── Main generation ─────────────────────────────────────────

export const generateVisualDirectives = async ({
  plan,
  characterBible,
  provider,
  contentPresetId,
  topicTemplateId,
  trace
}: {
  plan: VideoPlan;
  characterBible?: CharacterBible;
  provider: ScriptProvider;
  contentPresetId?: string;
  topicTemplateId?: string;
  trace?: TraceWriter;
}): Promise<VisualDirective[] | undefined> => {
  const {requestJson} = await import("./openai");

  const preset = resolveElderContentPreset(contentPresetId);
  const topicTemplate = resolveTopicTemplate(topicTemplateId);
  const checklist = topicTemplate.promptChecklist;

  try {
    await trace?.log("visual-director.start", "Generating visual directives.", {
      sceneCount: plan.scenes.length,
      checklist
    });

    const sceneSummaries = plan.scenes.map((s, i) => [
      `Scene ${i + 1} (id: ${s.id}):`,
      `  Title: ${s.title}`,
      `  Summary: ${s.summary}`,
      `  Voiceover: ${s.voiceover}`,
      `  Current imagePrompt: ${s.imagePrompt}`
    ].join("\n")).join("\n\n");

    const characterSection = characterBible
      ? [
          "CHARACTER BIBLE (use in all scenes):",
          `  ${characterBible.primaryCharacter.gender}, ${characterBible.primaryCharacter.ageRange}`,
          `  Appearance: ${characterBible.primaryCharacter.appearance}`,
          `  Clothing: ${characterBible.primaryCharacter.clothing}`,
          `  Accessories: ${characterBible.primaryCharacter.accessories}`,
          `  Setting: ${characterBible.setting.primaryLocation}, ${characterBible.setting.lightingMood}`,
          `  Props: ${characterBible.setting.keyProps.join(", ")}`,
          `  Palette: ${characterBible.setting.colorPalette}`
        ].join("\n")
      : "No character bible provided. Infer character from scene imagePrompts.";

    const result = await requestJson<{directives: VisualDirective[]}>({
      provider,
      schemaName: "visual_directives",
      schema: VISUAL_DIRECTIVES_SCHEMA,
      userPrompt: [
        "You are a visual director for an elderly-targeted Chinese short video.",
        "For EACH scene, create a structured visual directive with specific image generation instructions.",
        "",
        "CRITICAL RULES:",
        "1. Never use the same shot type for consecutive scenes — alternate for visual variety",
        "2. Scene 1 must use close-up or medium-close for emotional hook",
        "3. Last scene must use medium or medium-wide for warm resolution",
        "4. Every scene's composedPrompt must mention the character from the bible",
        "5. SETTING CONSISTENCY: Maintain the same primary location and props across all scenes unless the voiceover explicitly describes a different location",
        "6. CAMERA ANGLE: Default to eye-level or slightly-low angles. Do NOT use overhead/top-down/bird's-eye views — they disorient elderly viewers and break emotional connection. At most 1 scene may use a mild high-angle for variety, never directly overhead.",
        "7. Validate each scene against the visual checklist below",
        "8. composedPrompt must be a self-contained image generation prompt (150-300 chars)",
        "9. No text, logos, subtitles, or watermarks in any prompt",
        "",
        `Visual checklist to cover: ${checklist.join(", ")}`,
        `Content preset: ${preset.label} — ${preset.visualGuide}`,
        "",
        characterSection,
        "",
        "SCENES:",
        sceneSummaries
      ].join("\n"),
      trace
    });

    const validated = enforceVisualConstraints(result.directives);

    await trace?.log("visual-director.done", "Visual directives generated and validated.", {
      count: validated.length
    });

    return validated;
  } catch (error) {
    await trace?.log("visual-director.fallback", "Visual director failed, using existing image prompts.", {
      error: error instanceof Error ? error.message : String(error)
    });
    return undefined;
  }
};
