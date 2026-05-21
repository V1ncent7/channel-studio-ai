/**
 * Subtitle Fuzzy Correction — adopted from MoneyPrinterTurbo's subtitle.py.
 *
 * Uses Levenshtein distance to align ASR/TTS-generated subtitle text
 * with the original script, correcting transcription errors while
 * preserving timing information.
 *
 * This is critical for Silver-Age content where subtitle accuracy
 * directly impacts comprehension for elderly viewers.
 */

// ── Levenshtein distance ────────────────────────────────────

/**
 * Compute Levenshtein distance between two strings.
 * Uses Wagner-Fischer dynamic programming approach.
 */
const levenshteinDistance = (a: string, b: string): number => {
  const m = a.length;
  const n = b.length;

  // Optimize: if one is empty, distance is the other's length
  if (m === 0) return n;
  if (n === 0) return m;

  // Use single-row optimization (O(min(m,n)) space)
  let prev = Array.from({length: n + 1}, (_, i) => i);
  let curr = new Array<number>(n + 1);

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,      // deletion
        curr[j - 1] + 1,  // insertion
        prev[j - 1] + cost // substitution
      );
    }
    [prev, curr] = [curr, prev];
  }

  return prev[n];
};

/**
 * Compute similarity ratio between two strings (0-1).
 * 1.0 = identical, 0.0 = completely different.
 */
export const similarity = (a: string, b: string): number => {
  if (a === b) return 1.0;
  if (a.length === 0 || b.length === 0) return 0.0;
  const maxLen = Math.max(a.length, b.length);
  return 1.0 - levenshteinDistance(a, b) / maxLen;
};

// ── Subtitle correction ─────────────────────────────────────

type SubtitleEntry = {
  text: string;
  startMs: number;
  endMs: number;
};

type CorrectionOptions = {
  /** Similarity threshold (0-1). Segments above this are corrected. Default: 0.6 */
  threshold?: number;
  /** Strip punctuation before comparing. Default: true */
  stripPunctuation?: boolean;
};

/**
 * Normalize text for comparison: strip punctuation, whitespace, convert to lowercase.
 */
const normalizeForComparison = (text: string, stripPunct: boolean): string => {
  let result = text.trim();
  if (stripPunct) {
    result = result.replace(/[。！？!?，、,;；：:""''「」（）()【】\[\]…—·\s]+/g, "");
  }
  return result.toLowerCase();
};

/**
 * Correct subtitle segments against the original script text.
 *
 * Iterates through generated subtitle segments and matches them against
 * the original script. When a segment's text is similar enough to a
 * portion of the original script (above threshold), the subtitle text
 * is replaced with the original script text — preserving the timing.
 *
 * Adopted from MoneyPrinterTurbo's Levenshtein-based correction algorithm.
 */
export const correctSubtitles = (
  subtitles: SubtitleEntry[],
  originalScript: string,
  options: CorrectionOptions = {}
): SubtitleEntry[] => {
  const {threshold = 0.6, stripPunctuation = true} = options;

  if (subtitles.length === 0 || !originalScript.trim()) {
    return subtitles;
  }

  // Split original script into comparable chunks
  const scriptChunks = originalScript
    .split(/[。！？!?\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const corrected: SubtitleEntry[] = [];
  let scriptIndex = 0;

  for (const subtitle of subtitles) {
    const subNorm = normalizeForComparison(subtitle.text, stripPunctuation);

    if (!subNorm) {
      corrected.push(subtitle);
      continue;
    }

    // Try to find the best matching script chunk
    let bestMatch = "";
    let bestSimilarity = 0;

    // Search forward in script chunks (with a window)
    const searchEnd = Math.min(scriptIndex + 5, scriptChunks.length);
    for (let i = scriptIndex; i < searchEnd; i++) {
      const chunkNorm = normalizeForComparison(scriptChunks[i], stripPunctuation);
      const sim = similarity(subNorm, chunkNorm);

      if (sim > bestSimilarity) {
        bestSimilarity = sim;
        bestMatch = scriptChunks[i];
        if (sim > threshold) {
          scriptIndex = i + 1; // advance script pointer
        }
      }

      // Also try matching against a sliding window of the raw script
      // for cases where subtitle segments don't align with sentence boundaries
      const rawSlice = originalScript.slice(
        Math.max(0, originalScript.indexOf(scriptChunks[i])),
        Math.min(originalScript.length, originalScript.indexOf(scriptChunks[i]) + subtitle.text.length + 10)
      );
      const rawNorm = normalizeForComparison(rawSlice, stripPunctuation);
      const rawSim = similarity(subNorm, rawNorm);
      if (rawSim > bestSimilarity) {
        bestSimilarity = rawSim;
        bestMatch = rawSlice.trim();
      }
    }

    if (bestSimilarity >= threshold && bestMatch) {
      corrected.push({
        ...subtitle,
        text: bestMatch,
      });
    } else {
      // Keep original subtitle text if no good match found
      corrected.push(subtitle);
    }
  }

  return corrected;
};

/**
 * Quick check: does the subtitle text substantially match the script?
 */
export const subtitleMatchesScript = (
  subtitleText: string,
  scriptText: string,
  threshold = 0.8
): boolean => {
  const subNorm = normalizeForComparison(subtitleText, true);
  const scriptNorm = normalizeForComparison(scriptText, true);
  return similarity(subNorm, scriptNorm) >= threshold;
};
