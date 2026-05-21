/**
 * Cover Image Auto-Generation — platform-specific video cover/thumbnail.
 *
 * Each platform (WeChat, Douyin, Kuaishou) has different cover image norms:
 * - WeChat: clean, trustworthy, benefit-focused text overlay
 * - Douyin: eye-catching, contrast-heavy, curiosity-driven
 * - Kuaishou: authentic, warm, relatable, community-feeling
 *
 * Generates a cover image prompt and delegates to the image generation pipeline.
 */

import path from "node:path";
import {mkdir, readFile} from "node:fs/promises";
import {existsSync} from "node:fs";
import type {PlatformId} from "./platform-adapter";
import type {VideoPlan, RenderFormat} from "../types";
import type {TraceWriter} from "./trace";

// ── Cover prompt strategies per platform ────────────────────

type CoverStrategy = {
  styleGuide: string;
  textOverlayRules: string;
  colorMood: string;
};

const COVER_STRATEGIES: Record<PlatformId, CoverStrategy> = {
  wechat: {
    styleGuide: "Clean, professional, trustworthy. Warm lighting, clear subject, minimal clutter. The image should feel like reliable health advice from a trusted source.",
    textOverlayRules: "Large bold title text (36px+), high contrast white or yellow on darker areas. Max 10 characters visible. Include a subtle benefit phrase.",
    colorMood: "Warm neutrals, soft greens, gentle blues. Avoid harsh reds or neon. Evoke calm trust."
  },
  douyin: {
    styleGuide: "Eye-catching, bold contrast, dynamic composition. Use strong focal point, slight angle or asymmetry. The image must stop the scroll within 0.5 seconds.",
    textOverlayRules: "Large impactful headline, 8 characters max. Use red/yellow/white bold text. Add a curiosity hook or number. High visual contrast is essential.",
    colorMood: "High saturation, strong contrasts. Red+white, yellow+black, or vibrant warm tones. Energy and urgency without being aggressive."
  },
  kuaishou: {
    styleGuide: "Authentic, warm, relatable. Real-life feeling, not overly polished. Show a person or familiar daily scene. The image should feel like a neighbor sharing advice.",
    textOverlayRules: "Friendly, conversational title text. 12 characters max. Use warm yellow or white text. Casual, approachable font style.",
    colorMood: "Warm earth tones, natural lighting feel. Golden hour warmth. Avoid clinical or commercial coldness."
  }
};

// ── Cover prompt builder ────────────────────────────────────

export const buildCoverImagePrompt = (
  plan: VideoPlan,
  platformId: PlatformId
): string => {
  const strategy = COVER_STRATEGIES[platformId];
  const firstScene = plan.scenes[0];
  const subjectHint = firstScene?.imagePrompt ?? plan.title;

  return [
    `Create a vertical (9:16) video cover/thumbnail image for a Chinese elderly health video.`,
    `Video title: "${plan.title}"`,
    `Video hook: "${plan.hook}"`,
    `Subject reference: ${subjectHint}`,
    "",
    `Platform: ${platformId}`,
    `Style: ${strategy.styleGuide}`,
    `Color mood: ${strategy.colorMood}`,
    `Text overlay guidance: ${strategy.textOverlayRules}`,
    "",
    "CRITICAL RULES:",
    "- The cover must be immediately clear and readable for elderly viewers.",
    "- Any text in the image must be Simplified Chinese.",
    "- No watermarks, no logos, no small fine print.",
    "- The main subject must be clearly visible and occupy at least 40% of the frame.",
    "- Image must work at small thumbnail size (the viewer sees it at ~200px wide in feeds)."
  ].join("\n");
};

// ── Cover generation orchestrator ───────────────────────────

export type CoverImageResult = {
  platformId: PlatformId;
  coverPath: string;
  prompt: string;
};

/**
 * Generate cover images for one or more platforms.
 * Returns the paths to the generated cover images.
 *
 * The actual image generation is delegated to the caller (via the generateFn callback)
 * so this module stays decoupled from the image provider implementation.
 */
export const generateCoverImages = async ({
  plan,
  platforms,
  outputDir,
  generateFn,
  trace
}: {
  plan: VideoPlan;
  platforms: PlatformId[];
  outputDir: string;
  generateFn: (prompt: string, outputPath: string, format: RenderFormat) => Promise<void>;
  trace?: TraceWriter;
}): Promise<CoverImageResult[]> => {
  await mkdir(outputDir, {recursive: true});

  const results: CoverImageResult[] = [];

  for (const platformId of platforms) {
    const prompt = buildCoverImagePrompt(plan, platformId);
    const coverPath = path.join(outputDir, `cover-${platformId}.png`);

    try {
      await generateFn(prompt, coverPath, "portrait");
      results.push({platformId, coverPath, prompt});
      await trace?.log("cover-image.generated", `Cover image generated for ${platformId}.`, {
        platformId,
        coverPath
      });
    } catch (error) {
      await trace?.log("cover-image.error", `Failed to generate cover for ${platformId}.`, {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  return results;
};

// ── Cover readability assessment ───────────────────────────

export type CoverReadabilityReport = {
  overallScore: number;
  pass: boolean;
  issues: string[];
};

const COVER_READABILITY_THRESHOLD = 60;

/**
 * Assess cover image readability at thumbnail size using a vision model.
 * Checks if the title text, subject, and contrast are readable at ~200px width.
 *
 * Gated by COVER_READABILITY_CHECK env var (default "false").
 */
export const assessCoverReadability = async ({
  coverImagePath,
  plan,
  trace
}: {
  coverImagePath: string;
  plan: VideoPlan;
  trace?: TraceWriter;
}): Promise<CoverReadabilityReport | undefined> => {
  if (process.env.COVER_READABILITY_CHECK !== "true") {
    return undefined;
  }

  if (!existsSync(coverImagePath)) {
    await trace?.log("cover-readability.skip", "Cover image not found.", {coverImagePath});
    return undefined;
  }

  try {
    const imageBuffer = await readFile(coverImagePath);
    const base64Image = imageBuffer.toString("base64");
    const mimeType = coverImagePath.endsWith(".png") ? "image/png" : "image/jpeg";

    // Use OpenAI vision model if available, otherwise skip
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      await trace?.log("cover-readability.skip", "No OPENAI_API_KEY for vision assessment.");
      return undefined;
    }

    const {default: OpenAI} = await import("openai");
    const client = new OpenAI({apiKey});
    const model = process.env.OPENAI_VISION_MODEL ?? "gpt-4o-mini";

    const response = await client.chat.completions.create({
      model,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: [
                "This is a video cover thumbnail for elderly Chinese viewers on WeChat Video Channels.",
                `The video title should be: "${plan.title}"`,
                "",
                "Evaluate this cover image as if displayed at ~200px wide in a mobile feed.",
                "Score each dimension 0-100:",
                "1. titleReadability: Can the title text be read at thumbnail size?",
                "2. contrastSufficiency: Is there enough contrast between text and background?",
                "3. subjectClarity: Is the main subject clearly visible and identifiable?",
                "",
                "Return JSON only: {\"titleReadability\": number, \"contrastSufficiency\": number, \"subjectClarity\": number, \"overallScore\": number, \"issues\": [\"string\"]}"
              ].join("\n")
            },
            {
              type: "image_url",
              image_url: {url: `data:${mimeType};base64,${base64Image}`}
            }
          ]
        }
      ],
      max_tokens: 300
    });

    const content = response.choices[0]?.message?.content ?? "";
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return undefined;
    }

    const parsed = JSON.parse(jsonMatch[0]) as {
      titleReadability?: number;
      contrastSufficiency?: number;
      subjectClarity?: number;
      overallScore?: number;
      issues?: string[];
    };

    const overallScore = typeof parsed.overallScore === "number"
      ? Math.max(0, Math.min(100, parsed.overallScore))
      : 50;

    const issues = Array.isArray(parsed.issues)
      ? parsed.issues.filter((i): i is string => typeof i === "string")
      : [];

    const report: CoverReadabilityReport = {
      overallScore,
      pass: overallScore >= COVER_READABILITY_THRESHOLD,
      issues
    };

    await trace?.log("cover-readability.assessed", "Cover readability assessed.", {
      overallScore: report.overallScore,
      pass: report.pass,
      issues: report.issues
    });

    return report;
  } catch (error) {
    await trace?.log("cover-readability.error", "Cover readability check failed.", {
      error: error instanceof Error ? error.message : String(error)
    });
    return undefined;
  }
};
