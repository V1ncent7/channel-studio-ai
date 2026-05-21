/**
 * Cover Image Composer — takes a scene image and overlays the video title.
 *
 * Unified specification:
 *   Canvas:   1080 x 1440 (3:4)
 *   Gradient: Bottom-up semi-transparent dark overlay for text legibility
 *   Title:    YouSheBiaoTiHei (优设标题黑), 120px, golden yellow + red stroke
 *   Subtitle: Smiley Sans Oblique (得意黑), 72px, white + dark stroke
 *
 * Fonts (free commercial-use, bundled in public/fonts/):
 *   - YouSheBiaoTiHei.ttf  — 优设标题黑 (primary title)
 *   - SmileySans-Oblique.ttf — 得意黑 (subtitle)
 *   - ZhanKuGaoDuanHei.ttf — 站酷高端黑 (alternative)
 *   Fallbacks: FZCuYuan-M03, Heiti SC (macOS system fonts)
 */

import {spawnSync} from "node:child_process";
import {existsSync} from "node:fs";
import {mkdir} from "node:fs/promises";
import path from "node:path";
import {publicDir} from "./paths";

const COVER_WIDTH = 1080;
const COVER_HEIGHT = 1440; // 3:4 aspect ratio

/** Max characters per line before wrapping (safety net — titles should be kept short at generation time) */
const TITLE_MAX_CHARS = 8;
const SUBTITLE_MAX_CHARS = 11;

// ── Font configuration ─────────────────────────────────────

/** Font used for the main title — YouSheBiaoTiHei with fallbacks */
const TITLE_FONT = "YouSheBiaoTiHei";
const TITLE_FONT_FALLBACK = "FZCuYuan-M03";

/** Font used for the subtitle — Smiley Sans Oblique with fallbacks */
const SUBTITLE_FONT = "Smiley Sans";
const SUBTITLE_FONT_FALLBACK = "Songti SC";

// ── Typography specs ────────────────────────────────────────

const TITLE_FONT_SIZE = 124;
const SUBTITLE_FONT_SIZE = 80;
const TITLE_LINE_HEIGHT = Math.round(TITLE_FONT_SIZE * 1.25);
const SUBTITLE_LINE_HEIGHT = Math.round(SUBTITLE_FONT_SIZE * 1.35);
const TITLE_SUBTITLE_GAP = 28;

// ── Color palette ───────────────────────────────────────────

const TITLE_COLOR = "#FFE135";        // golden yellow
const TITLE_BORDER_COLOR = "#CC2200"; // deep red stroke
const TITLE_BORDER_WIDTH = 8;
const TITLE_SHADOW_X = 4;
const TITLE_SHADOW_Y = 4;
const TITLE_SHADOW_COLOR = "black@0.55";

const SUBTITLE_COLOR = "#FFFFFF";     // white
const SUBTITLE_BORDER_COLOR = "#333333";
const SUBTITLE_BORDER_WIDTH = 4;
const SUBTITLE_SHADOW_X = 3;
const SUBTITLE_SHADOW_Y = 3;
const SUBTITLE_SHADOW_COLOR = "black@0.45";

/**
 * Split text into lines that fit within a max character width.
 * Prefers splitting at punctuation/spaces, falls back to even splitting.
 */
export const splitTextLines = (text: string, maxChars: number): string[] => {
  if (text.length <= maxChars) return [text];

  // Try splitting at natural punctuation or spaces
  const parts = text.split(/([，、！？。；：\s]+)/).filter(Boolean);
  if (parts.length >= 2) {
    const lines: string[] = [];
    let current = "";
    for (const part of parts) {
      if (current.length + part.length > maxChars && current.length > 0) {
        lines.push(current.trim());
        current = part.trimStart();
      } else {
        current += part;
      }
    }
    if (current.trim()) lines.push(current.trim());
    if (lines.length > 0) return lines;
  }

  // No punctuation — split evenly
  const mid = Math.ceil(text.length / 2);
  return [text.slice(0, mid), text.slice(mid)];
};

/**
 * Escape text for FFmpeg drawtext filter.
 */
export const escapeDrawtext = (text: string): string =>
  text
    .replace(/\\/g, "\\\\\\\\")
    .replace(/'/g, "\u2019")
    .replace(/:/g, "\\:")
    .replace(/%/g, "%%");

/**
 * Resolve a font name to a fontfile path if the bundled TTF exists,
 * otherwise fall back to font-name matching (system fonts).
 */
const resolveFontArg = (
  fontName: string,
  fallbackName: string
): {key: string; value: string} => {
  const fontMap: Record<string, string> = {
    "YouSheBiaoTiHei": "YouSheBiaoTiHei.ttf",
    "Smiley Sans": "SmileySans-Oblique.ttf",
    "ZhanKuGaoDuanHei": "ZhanKuGaoDuanHei.ttf",
  };

  const filename = fontMap[fontName];
  if (filename) {
    const fontPath = path.resolve(publicDir, "fonts", filename);
    if (existsSync(fontPath)) {
      return {key: "fontfile", value: fontPath};
    }
  }

  // Try system font by name, then fallback
  return {key: "font", value: fontName};
};

/**
 * Build the FFmpeg filter graph for the cover image.
 * Separates logic for testability.
 */
export const buildCoverFilterGraph = ({
  titleLines,
  subtitleLines,
  titleFont,
  titleFontFallback,
  subtitleFont,
  subtitleFontFallback,
}: {
  titleLines: string[];
  subtitleLines: string[];
  titleFont: string;
  titleFontFallback: string;
  subtitleFont: string;
  subtitleFontFallback: string;
}): string => {
  // Calculate total text block height for vertical centering
  const titleBlockHeight = titleLines.length * TITLE_LINE_HEIGHT;
  const subtitleBlockHeight = subtitleLines.length * SUBTITLE_LINE_HEIGHT;
  const gap = subtitleLines.length > 0 ? TITLE_SUBTITLE_GAP : 0;
  const totalBlockHeight = titleBlockHeight + gap + subtitleBlockHeight;

  // Position text block centered vertically, biased slightly below center
  const startY = Math.round((COVER_HEIGHT - totalBlockHeight) * 0.54);

  const filters: string[] = [
    // Scale and crop to cover dimensions
    `scale=${COVER_WIDTH}:${COVER_HEIGHT}:force_original_aspect_ratio=increase`,
    `crop=${COVER_WIDTH}:${COVER_HEIGHT}`,
    // Semi-transparent gradient overlay (bottom 60% of image)
    `drawbox=x=0:y=${Math.round(COVER_HEIGHT * 0.4)}:w=${COVER_WIDTH}:h=${Math.round(COVER_HEIGHT * 0.6)}:color=black@0.45:t=fill`,
    // Softer gradient band above the dark zone (20% of image)
    `drawbox=x=0:y=${Math.round(COVER_HEIGHT * 0.25)}:w=${COVER_WIDTH}:h=${Math.round(COVER_HEIGHT * 0.15)}:color=black@0.2:t=fill`,
  ];

  // Resolve font paths
  const titleFontArg = resolveFontArg(titleFont, titleFontFallback);
  const subtitleFontArg = resolveFontArg(subtitleFont, subtitleFontFallback);

  // Title lines — bold golden yellow with red outline
  for (let i = 0; i < titleLines.length; i++) {
    const safeLine = escapeDrawtext(titleLines[i]);
    const y = startY + i * TITLE_LINE_HEIGHT;
    filters.push(
      `drawtext=text='${safeLine}':fontsize=${TITLE_FONT_SIZE}:` +
        `fontcolor=${TITLE_COLOR}:` +
        `borderw=${TITLE_BORDER_WIDTH}:bordercolor=${TITLE_BORDER_COLOR}:` +
        `shadowx=${TITLE_SHADOW_X}:shadowy=${TITLE_SHADOW_Y}:shadowcolor=${TITLE_SHADOW_COLOR}:` +
        `x=(w-text_w)/2:y=${y}:` +
        `${titleFontArg.key}=${titleFontArg.value}`
    );
  }

  // Subtitle lines — white with dark stroke, Smiley Sans Oblique
  for (let i = 0; i < subtitleLines.length; i++) {
    const safeLine = escapeDrawtext(subtitleLines[i]);
    const y = startY + titleBlockHeight + gap + i * SUBTITLE_LINE_HEIGHT;
    filters.push(
      `drawtext=text='${safeLine}':fontsize=${SUBTITLE_FONT_SIZE}:` +
        `fontcolor=${SUBTITLE_COLOR}:` +
        `borderw=${SUBTITLE_BORDER_WIDTH}:bordercolor=${SUBTITLE_BORDER_COLOR}:` +
        `shadowx=${SUBTITLE_SHADOW_X}:shadowy=${SUBTITLE_SHADOW_Y}:shadowcolor=${SUBTITLE_SHADOW_COLOR}:` +
        `x=(w-text_w)/2:y=${y}:` +
        `${subtitleFontArg.key}=${subtitleFontArg.value}`
    );
  }

  return filters.join(",");
};

/**
 * Compose a cover image from a scene image with bold title text overlay.
 * Returns the output path on success, empty string on failure (non-fatal).
 */
export const composeCoverImage = async ({
  sourceImagePath,
  outputPath,
  title,
  subtitle
}: {
  /** Absolute path or path relative to public/ */
  sourceImagePath: string;
  outputPath: string;
  title: string;
  subtitle?: string;
}): Promise<string> => {
  const resolvedSource = path.isAbsolute(sourceImagePath)
    ? sourceImagePath
    : path.resolve(publicDir, sourceImagePath);

  if (!existsSync(resolvedSource)) {
    console.warn(`Cover composer: source image not found: ${resolvedSource}`);
    return "";
  }

  await mkdir(path.dirname(outputPath), {recursive: true});

  const titleLines = splitTextLines(title, TITLE_MAX_CHARS);
  const subtitleLines = subtitle?.trim()
    ? splitTextLines(subtitle.trim(), SUBTITLE_MAX_CHARS)
    : [];

  const filterGraph = buildCoverFilterGraph({
    titleLines,
    subtitleLines,
    titleFont: TITLE_FONT,
    titleFontFallback: TITLE_FONT_FALLBACK,
    subtitleFont: SUBTITLE_FONT,
    subtitleFontFallback: SUBTITLE_FONT_FALLBACK,
  });

  const result = spawnSync("ffmpeg", [
    "-y",
    "-i", resolvedSource,
    "-vf", filterGraph,
    "-q:v", "2",
    outputPath
  ], {
    stdio: "pipe",
    encoding: "utf8"
  });

  if (result.status !== 0) {
    console.warn(`Cover image generation failed: ${result.stderr?.slice(0, 300)}`);
    return "";
  }

  return outputPath;
};
