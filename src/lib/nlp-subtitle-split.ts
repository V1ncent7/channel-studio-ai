/**
 * NLP-Aware Subtitle Splitting — adopted from VideoLingo's split_nlp.py.
 *
 * Intelligent Chinese text segmentation for subtitles that:
 * 1. Splits at natural sentence/clause boundaries
 * 2. Respects CJK linguistic structures (particles, connectors)
 * 3. Enforces maximum line length for elderly readability
 * 4. Avoids splitting number+unit pairs
 * 5. Merges orphan fragments
 * 6. Weights CJK vs Latin characters for display width estimation
 *
 * This replaces simple punctuation-based splitting with linguistically-aware
 * segmentation that produces more natural, readable subtitle lines.
 */

// ── CJK-aware character width estimation ────────────────────

/**
 * Calculate the weighted display width of a string.
 * CJK characters take roughly 1.75x the space of Latin characters.
 * Adopted from VideoLingo's weighted character length function.
 */
export const getWeightedLength = (text: string): number => {
  let length = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x4e00 && code <= 0x9fff) {
      length += 1.75; // CJK Unified Ideographs
    } else if (code >= 0x3400 && code <= 0x4dbf) {
      length += 1.75; // CJK Extension A
    } else if (code >= 0xac00 && code <= 0xd7af) {
      length += 1.5;  // Korean Hangul
    } else if (code >= 0xff01 && code <= 0xff5e) {
      length += 1.75; // Fullwidth forms
    } else if (code >= 0x3000 && code <= 0x303f) {
      length += 1.75; // CJK punctuation
    } else {
      length += 1.0;  // Latin, digits, basic punctuation
    }
  }
  return length;
};

// ── Linguistic split points ─────────────────────────────────

/**
 * Chinese particles and connectors — safe to break after.
 * These function as natural clause boundaries in Chinese.
 */
const CLAUSE_PARTICLES = new Set([
  "的", "了", "吗", "呢", "吧", "啊", "呀", "哦",
  "着", "过", "给", "在", "从", "到", "把", "被",
  "让", "比", "跟", "向", "对",
]);

const SENTENCE_CONNECTORS = new Set([
  "而且", "但是", "和", "或", "不过", "虽然", "已经",
  "因为", "所以", "如果", "那么", "然后", "接着",
  "首先", "其次", "最后", "同时", "另外", "此外",
  "不仅", "而且", "无论", "只要", "只有",
]);

/**
 * Number + measure word pairs — must not split.
 */
const NUM_UNIT_PATTERN = /\d[个月天年岁次块元分秒克斤杯碗勺度位条只张件套间层%％万亿千百升毫米厘]/;

// ── NLP-based splitting pipeline ────────────────────────────

/**
 * Stage 1: Split by sentence-ending punctuation.
 */
const splitBySentenceMarks = (text: string): string[] => {
  return text
    .split(/(?<=[。！？!?；;])/u)
    .map((s) => s.trim())
    .filter(Boolean);
};

/**
 * Stage 2: Split at clause-level punctuation (commas, enumeration marks).
 * Only split if both sides are substantial (>= 4 chars each).
 */
const splitByClauseMarks = (segments: string[]): string[] => {
  return segments.flatMap((segment) => {
    if (segment.length <= 16) return [segment];

    const parts = segment
      .split(/(?<=[，、,])/u)
      .map((s) => s.trim())
      .filter(Boolean);

    if (parts.length <= 1) return [segment];

    // Merge fragments that are too short
    const merged: string[] = [];
    for (const part of parts) {
      const prev = merged.at(-1);
      if (prev && prev.length < 4) {
        merged[merged.length - 1] = prev + part;
      } else {
        merged.push(part);
      }
    }

    return merged;
  });
};

/**
 * Stage 3: Split at linguistic connectors.
 * If a segment contains a connector like "但是", "因为", etc., split before it.
 */
const splitByConnectors = (segments: string[]): string[] => {
  return segments.flatMap((segment) => {
    if (segment.length <= 12) return [segment];

    for (const connector of SENTENCE_CONNECTORS) {
      const idx = segment.indexOf(connector);
      if (idx > 3 && idx < segment.length - connector.length - 2) {
        const before = segment.slice(0, idx).trim();
        const after = segment.slice(idx).trim();
        if (before.length >= 4 && after.length >= 4) {
          return [before, after];
        }
      }
    }

    return [segment];
  });
};

/**
 * Stage 4: Split long segments at natural CJK break points.
 * Uses particle analysis to find the best split position.
 */
const splitLongSegments = (
  segments: string[],
  maxLength: number
): string[] => {
  return segments.flatMap((segment) => {
    if (segment.length <= maxLength) return [segment];

    // Find best split point near the middle
    const target = Math.floor(segment.length / 2);
    let bestPos = target;
    let bestScore = -1;

    // Search ±5 chars around target
    for (let offset = 0; offset <= 5; offset++) {
      for (const pos of [target + offset, target - offset]) {
        if (pos < 3 || pos > segment.length - 3) continue;

        let score = 0;

        // Prefer splitting after particles
        if (CLAUSE_PARTICLES.has(segment[pos - 1])) {
          score += 10;
        }

        // Prefer splitting after punctuation
        if (/[，、,;；]/.test(segment[pos - 1])) {
          score += 15;
        }

        // Avoid splitting number+unit pairs
        if (NUM_UNIT_PATTERN.test(segment.slice(pos - 1, pos + 1))) {
          score -= 20;
        }

        // Prefer balanced halves
        const balance = 1 - Math.abs(pos - target) / target;
        score += balance * 5;

        if (score > bestScore) {
          bestScore = score;
          bestPos = pos;
        }
      }
    }

    const left = segment.slice(0, bestPos).trim();
    const right = segment.slice(bestPos).trim();

    // Recursive: if either half is still too long, split again
    const results: string[] = [];
    results.push(...(left.length > maxLength ? splitLongSegments([left], maxLength) : [left]));
    results.push(...(right.length > maxLength ? splitLongSegments([right], maxLength) : [right]));
    return results.filter(Boolean);
  });
};

/**
 * Stage 5: Merge orphan fragments (single character or very short).
 */
const mergeOrphans = (segments: string[], minLength: number = 2): string[] => {
  if (segments.length <= 1) return segments;

  const merged: string[] = [];
  for (const segment of segments) {
    const prev = merged.at(-1);
    if (prev && segment.length < minLength) {
      merged[merged.length - 1] = prev + segment;
    } else if (prev && prev.length < minLength) {
      merged[merged.length - 1] = prev + segment;
    } else {
      merged.push(segment);
    }
  }

  return merged;
};

// ── Main public API ─────────────────────────────────────────

export type NlpSplitOptions = {
  /** Maximum characters per subtitle line. Default: 14 (elderly-optimized) */
  maxCharsPerLine?: number;
  /** Minimum characters per segment. Default: 2 */
  minCharsPerSegment?: number;
  /** Enable connector-based splitting. Default: true */
  splitByConnectors?: boolean;
};

/**
 * Split Chinese text into subtitle-friendly segments using NLP-aware rules.
 *
 * Pipeline:
 * 1. Split by sentence-ending marks (。！？)
 * 2. Split by clause marks (，、)
 * 3. Split at linguistic connectors (但是、因为…)
 * 4. Split remaining long segments at natural break points
 * 5. Merge orphan fragments
 */
export const nlpSplitSubtitles = (
  text: string,
  options: NlpSplitOptions = {}
): string[] => {
  const {
    maxCharsPerLine = 14,
    minCharsPerSegment = 2,
    splitByConnectors: enableConnectors = true,
  } = options;

  if (!text.trim()) return [];

  // Pipeline stages
  let segments = splitBySentenceMarks(text);
  segments = splitByClauseMarks(segments);
  if (enableConnectors) {
    segments = splitByConnectors(segments);
  }
  segments = splitLongSegments(segments, maxCharsPerLine);
  segments = mergeOrphans(segments, minCharsPerSegment);

  return segments.filter(Boolean);
};

/**
 * Split text and estimate timing for each segment based on
 * character count proportional to total duration.
 */
export const nlpSplitWithTiming = (
  text: string,
  totalDurationMs: number,
  options: NlpSplitOptions = {}
): Array<{text: string; startMs: number; endMs: number}> => {
  const segments = nlpSplitSubtitles(text, options);
  if (segments.length === 0) return [];

  const totalWeight = segments.reduce((sum, s) => sum + getWeightedLength(s), 0);
  let cursor = 0;

  return segments.map((segment, index) => {
    const weight = getWeightedLength(segment);
    const isLast = index === segments.length - 1;
    const duration = isLast
      ? totalDurationMs - cursor
      : Math.round((weight / totalWeight) * totalDurationMs);

    const result = {
      text: segment,
      startMs: cursor,
      endMs: Math.min(totalDurationMs, cursor + duration),
    };
    cursor = result.endMs;
    return result;
  });
};
