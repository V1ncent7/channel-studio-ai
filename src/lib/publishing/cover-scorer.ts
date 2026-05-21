/**
 * Cover Scorer — rank candidate cover images using a vision model.
 *
 * Scoring criteria (each 0–10):
 *   - titleReadability: is the overlaid text legible at ~200px thumb?
 *   - subjectClarity:   is the main subject (face / body part) identifiable?
 *   - visualImpact:     does the image stop the scroll (contrast, composition)?
 *   - elderlyFit:       does it feel trustworthy & relevant to elderly viewers?
 *
 * The total score (sum, 0–40) determines primary vs alt. Scoring is
 * decision-D3 locked to OpenAI gpt-4o-mini (≈ $0.002 / image). Falls back
 * to "use opener variant" when API key missing — never blocks the pipeline.
 */
import {readFile} from "node:fs/promises";
import {existsSync} from "node:fs";
import type {TraceWriter} from "../trace";
import type {CoverCandidate, CoverVariantId} from "./cover-candidates";

export interface CoverScore {
  variantId: CoverVariantId;
  path: string;
  titleReadability: number;
  subjectClarity: number;
  visualImpact: number;
  elderlyFit: number;
  totalScore: number;
  issues: string[];
}

export interface ScoredCovers {
  /** highest-scoring candidate, or null if none scorable */
  primary: CoverCandidate | null;
  /** remaining candidates sorted by score desc */
  alternates: CoverCandidate[];
  /** raw score breakdown for audit */
  scores: CoverScore[];
  /** true if vision scoring ran; false if fell back to ordering */
  scoredByVision: boolean;
}

const DEFAULT_MODEL = "gpt-4o-mini";

const scorePrompt = (displayTitle: string): string =>
  [
    "You are scoring a video cover image intended for Chinese elderly viewers (60+) on WeChat Video Channels.",
    "",
    `The cover advertises a short health-advice video. The overlaid title text should read: "${displayTitle}"`,
    "",
    "Score EACH dimension from 0 (terrible) to 10 (excellent):",
    "1. titleReadability — Can the overlaid Chinese text be read clearly? Check size, contrast vs background, no critical overlap with faces or important subjects.",
    "2. subjectClarity — Is there a clearly identifiable main subject (person, body part, object)? Elderly viewers need immediate visual anchoring.",
    "3. visualImpact — Does the image stop-the-scroll? Consider contrast, composition, color, emotional appeal.",
    "4. elderlyFit — Does the tone and visual language feel trustworthy and relevant to a 60+ Chinese viewer? Not too edgy, not too medical/clinical.",
    "",
    "Return JSON ONLY (no prose, no markdown):",
    '{"titleReadability": <0-10>, "subjectClarity": <0-10>, "visualImpact": <0-10>, "elderlyFit": <0-10>, "issues": ["<short issue 1>", "<short issue 2>"]}',
  ].join("\n");

const scoreOne = async (
  candidate: CoverCandidate,
  displayTitle: string,
  model: string,
  apiKey: string
): Promise<CoverScore | null> => {
  if (!existsSync(candidate.path)) return null;

  const imageBuffer = await readFile(candidate.path);
  const base64Image = imageBuffer.toString("base64");
  const mimeType = candidate.path.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";

  const {default: OpenAI} = await import("openai");
  const client = new OpenAI({apiKey});

  const response = await client.chat.completions.create({
    model,
    messages: [
      {
        role: "user",
        content: [
          {type: "text", text: scorePrompt(displayTitle)},
          {type: "image_url", image_url: {url: `data:${mimeType};base64,${base64Image}`}},
        ],
      },
    ],
    max_tokens: 250,
  });

  const content = response.choices[0]?.message?.content ?? "";
  const jsonMatch = content.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;

  let parsed: {
    titleReadability?: number;
    subjectClarity?: number;
    visualImpact?: number;
    elderlyFit?: number;
    issues?: string[];
  };
  try {
    parsed = JSON.parse(jsonMatch[0]);
  } catch {
    return null;
  }

  const clamp10 = (v: unknown): number => {
    const n = typeof v === "number" ? v : Number(v);
    if (Number.isNaN(n)) return 5;
    return Math.max(0, Math.min(10, n));
  };

  const titleReadability = clamp10(parsed.titleReadability);
  const subjectClarity = clamp10(parsed.subjectClarity);
  const visualImpact = clamp10(parsed.visualImpact);
  const elderlyFit = clamp10(parsed.elderlyFit);

  return {
    variantId: candidate.variantId,
    path: candidate.path,
    titleReadability,
    subjectClarity,
    visualImpact,
    elderlyFit,
    totalScore: titleReadability + subjectClarity + visualImpact + elderlyFit,
    issues: Array.isArray(parsed.issues) ? parsed.issues.filter((x): x is string => typeof x === "string") : [],
  };
};

export interface ScoreCoversInput {
  candidates: CoverCandidate[];
  displayTitle: string;
  trace?: TraceWriter;
}

export const scoreCoverCandidates = async (input: ScoreCoversInput): Promise<ScoredCovers> => {
  const {candidates, displayTitle, trace} = input;

  if (candidates.length === 0) {
    return {primary: null, alternates: [], scores: [], scoredByVision: false};
  }

  // D3: OpenAI-only vision scoring. If key missing, fall back to pick-first.
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    await trace?.log("cover-scorer.skip", "OPENAI_API_KEY not set; using opener as primary.", {});
    return {
      primary: candidates[0],
      alternates: candidates.slice(1),
      scores: [],
      scoredByVision: false,
    };
  }

  const model = process.env.OPENAI_VISION_MODEL ?? DEFAULT_MODEL;

  const scoreResults = await Promise.all(
    candidates.map(async (c) => {
      try {
        return await scoreOne(c, displayTitle, model, apiKey);
      } catch (err) {
        await trace?.log("cover-scorer.error", `Scoring failed for variant "${c.variantId}"`, {
          error: err instanceof Error ? err.message : String(err),
        });
        return null;
      }
    })
  );

  const scores = scoreResults.filter((s): s is CoverScore => s !== null);

  if (scores.length === 0) {
    await trace?.log("cover-scorer.all-failed", "All candidate scoring calls failed; falling back.", {});
    return {
      primary: candidates[0],
      alternates: candidates.slice(1),
      scores: [],
      scoredByVision: false,
    };
  }

  scores.sort((a, b) => b.totalScore - a.totalScore);
  const byVariant = new Map(candidates.map((c) => [c.variantId, c] as const));
  const sortedCandidates = scores
    .map((s) => byVariant.get(s.variantId))
    .filter((c): c is CoverCandidate => c !== undefined);

  for (const s of scores) {
    await trace?.log("cover-scorer.scored", `Cover "${s.variantId}" scored ${s.totalScore}/40`, {
      variantId: s.variantId,
      totalScore: s.totalScore,
      titleReadability: s.titleReadability,
      subjectClarity: s.subjectClarity,
      visualImpact: s.visualImpact,
      elderlyFit: s.elderlyFit,
      issues: s.issues,
    });
  }

  return {
    primary: sortedCandidates[0] ?? candidates[0],
    alternates: sortedCandidates.slice(1),
    scores,
    scoredByVision: true,
  };
};
