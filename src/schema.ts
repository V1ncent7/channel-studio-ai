import {z} from "zod";

// ── Generation lineage (deterministic A/B attribution) ────────────
// These fields are OPTIONAL. They record which preset/prompt/model
// decisions produced a given plan.json, so downstream retention
// analysis can correlate outcomes to inputs without fuzzy matching.

export const generationLineageSchema = z.object({
  runId: z.string(),
  topicTemplateId: z.string().optional(),
  contentPresetId: z.string().optional(),
  hookVariantId: z.string().optional(),
  voicePresetId: z.string().optional(),
  presenterPresetId: z.string().optional(),
  coverStrategyId: z.string().optional(),
  bgmPresetId: z.string().optional(),
  visualStyleId: z.string().optional(),
  modelUsed: z.object({
    planLLM: z.string().optional(),
    imageModel: z.string().optional(),
    ttsEngine: z.string().optional()
  }).optional(),
  promptVersions: z.record(z.string()).optional(),
  generatedAt: z.string().optional()
}).passthrough();

export type GenerationLineage = z.infer<typeof generationLineageSchema>;

export const sceneLineageSchema = z.object({
  roleHint: z.enum(["hook", "core", "cta"]).optional(),
  hookStyle: z.string().optional(),
  ctaStyle: z.string().optional(),
  rewriteIterations: z.number().optional()
}).passthrough();

export type SceneLineage = z.infer<typeof sceneLineageSchema>;

export const videoPlanSchema = z.object({
  title: z.string().min(1),
  subtitle: z.string().min(1),
  hook: z.string().min(1),
  callToAction: z.string().min(1),
  commentHookQuestion: z.string().min(1).optional(),
  fps: z.number().int().min(24).max(60),
  bgmSrc: z.string().min(1).optional(),
  presenterOverlay: z.object({
    enabled: z.boolean(),
    imageSrc: z.string().min(1),
    label: z.string().min(1),
    anchor: z.literal("bottom-right"),
    widthPortrait: z.number().positive(),
    widthLandscape: z.number().positive(),
    bottomPortrait: z.number().min(0),
    bottomLandscape: z.number().min(0),
    rightPortrait: z.number().min(0),
    rightLandscape: z.number().min(0),
    opacity: z.number().min(0).max(1)
  }).optional(),
  visualStyle: z.enum(["realistic", "ink-painting", "warm-illustration"]).optional(),
  persistentTitle: z.string().optional().transform((v) => v?.trim() || undefined),
  healthDisclaimer: z.string().optional().transform((v) => v?.trim() || undefined),
  generationLineage: generationLineageSchema.optional(),
  scenes: z.array(
    z.object({
      id: z.string().min(1),
      title: z.string().min(1),
      summary: z.string().min(1),
      bullets: z.array(z.string().min(1)).min(2).max(4),
      voiceover: z.string().min(1),
      imagePrompt: z.string().min(1),
      durationInSeconds: z.number().min(2).max(30),
      palette: z.object({
        backgroundFrom: z.string().min(4),
        backgroundTo: z.string().min(4),
        text: z.string().min(4),
        accent: z.string().min(4)
      }),
      imageSrc: z.string().min(1).optional(),
      videoSrc: z.string().min(1).optional(),
      audioSrc: z.string().min(1).optional(),
      actualAudioDurationInSeconds: z.number().positive().optional(),
      actualVideoDurationInSeconds: z.number().positive().optional(),
      subtitleSegments: z.array(
        z.object({
          text: z.string().min(1),
          startMs: z.number().min(0),
          endMs: z.number().positive()
        })
      ).optional(),
      sceneLineage: sceneLineageSchema.optional()
    })
  ).min(3).max(8)
});

export const videoPlanJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "subtitle", "hook", "callToAction", "fps", "scenes"],
  properties: {
    title: {type: "string", maxLength: 8, description: "Video title for cover image. MUST be 8 characters or fewer (Chinese). Short and punchy."},
    subtitle: {type: "string", maxLength: 11, description: "Video subtitle for cover image. MUST be 11 characters or fewer (Chinese)."},
    hook: {type: "string"},
    callToAction: {type: "string"},
    commentHookQuestion: {type: "string", description: "A simple question to post in the WeChat comment section to drive engagement. Must be easy to answer for elderly viewers."},
    visualStyle: {type: "string", enum: ["realistic", "ink-painting", "warm-illustration"], description: "Visual rendering style for the video."},
    persistentTitle: {type: "string", description: "Persistent title overlay text shown across all scenes (ink-painting style)."},
    healthDisclaimer: {type: "string", description: "Health disclaimer text shown at bottom of scenes."},
    fps: {type: "integer", minimum: 24, maximum: 60},
    bgmSrc: {type: "string"},
    scenes: {
      type: "array",
      minItems: 3,
      maxItems: 8,
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "id",
          "title",
          "summary",
          "bullets",
          "voiceover",
          "imagePrompt",
          "durationInSeconds",
          "palette"
        ],
        properties: {
          id: {type: "string"},
          title: {type: "string"},
          summary: {type: "string"},
          bullets: {
            type: "array",
            minItems: 2,
            maxItems: 4,
            items: {type: "string"}
          },
          voiceover: {type: "string"},
          imagePrompt: {type: "string"},
          durationInSeconds: {type: "number", minimum: 2, maximum: 30},
          imageSrc: {type: "string"},
          videoSrc: {type: "string"},
          audioSrc: {type: "string"},
          actualAudioDurationInSeconds: {type: "number", exclusiveMinimum: 0},
          actualVideoDurationInSeconds: {type: "number", exclusiveMinimum: 0},
          subtitleSegments: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["text", "startMs", "endMs"],
              properties: {
                text: {type: "string"},
                startMs: {type: "number", minimum: 0},
                endMs: {type: "number", exclusiveMinimum: 0}
              }
            }
          },
          palette: {
            type: "object",
            additionalProperties: false,
            required: ["backgroundFrom", "backgroundTo", "text", "accent"],
            properties: {
              backgroundFrom: {
                type: "string",
                minLength: 4,
                maxLength: 9,
                pattern: "^#[0-9a-fA-F]{3,8}$",
                description: "CSS hex color. MUST match #RGB / #RGBA / #RRGGBB / #RRGGBBAA. Never emit bare names like 'red'."
              },
              backgroundTo: {
                type: "string",
                minLength: 4,
                maxLength: 9,
                pattern: "^#[0-9a-fA-F]{3,8}$",
                description: "CSS hex color. Same format rules as backgroundFrom."
              },
              text: {
                type: "string",
                minLength: 4,
                maxLength: 9,
                pattern: "^#[0-9a-fA-F]{3,8}$",
                description: "CSS hex color for text."
              },
              accent: {
                type: "string",
                minLength: 4,
                maxLength: 9,
                pattern: "^#[0-9a-fA-F]{3,8}$",
                description: "CSS hex color for accent."
              }
            }
          }
        }
      }
    }
  }
} as const;

export type VideoPlanInput = z.infer<typeof videoPlanSchema>;
