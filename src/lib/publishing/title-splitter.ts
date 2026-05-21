/**
 * Title Splitter — decompose the LLM-generated `plan.title` into three
 * distinct publish-layer fields:
 *
 *   1. displayTitle — the 12–15 chars that appear in the WeChat feed
 *      card. This is the actual click-or-skip lever. Always a prefix of
 *      fullTitle so the user can publish without copy-pasting separately.
 *
 *   2. fullTitle — the 30–40 char complete title shown on the detail page
 *      and used as the post body. Stripped of inline hashtags.
 *
 *   3. hashtags — extracted tags pulled out of the title body so they
 *      can be managed/rotated independently.
 *
 * Intentionally rule-based (no LLM call) because `plan.title` is already
 * LLM-generated and we just need deterministic slicing. Adding another
 * LLM round would cost ~$0.002 and add 2–4 seconds with no quality win.
 */

export interface SplitTitle {
  displayTitle: string;
  fullTitle: string;
  hashtags: string[];
}

const DISPLAY_MIN = 6;
const DISPLAY_MAX = 15;
/** boundaries where it's safe to cut the display title. Ordered by priority. */
const SAFE_CUT_CHARS = ["？", "！", "。", "，", "、", "：", "?", "!", ","];

const HASHTAG_PATTERN = /#([\u4e00-\u9fff\w·]+)/g;

const stripTrailingPunct = (s: string): string =>
  s.replace(/[，。！？、：；,.!?:;\s]+$/u, "");

export const extractHashtags = (title: string): string[] => {
  const hits: string[] = [];
  const seen = new Set<string>();
  for (const m of title.matchAll(HASHTAG_PATTERN)) {
    const tag = `#${m[1]}`;
    if (seen.has(tag)) continue;
    seen.add(tag);
    hits.push(tag);
  }
  return hits;
};

/** Remove all `#tag` substrings from the title and collapse whitespace. */
const stripHashtags = (title: string): string =>
  title
    .replace(HASHTAG_PATTERN, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Find the best display-title cut point. Prefers a safe punctuation
 * boundary inside [MIN, MAX]; falls back to hard truncation at MAX.
 */
export const pickDisplayCut = (cleanTitle: string): number => {
  if (cleanTitle.length <= DISPLAY_MAX) return cleanTitle.length;

  // Prefer punctuation boundary in the [MIN, MAX] window
  for (const ch of SAFE_CUT_CHARS) {
    for (let i = DISPLAY_MAX; i >= DISPLAY_MIN; i--) {
      if (cleanTitle[i - 1] === ch) return i;
    }
  }

  // Fallback: cut at MAX but avoid leaving an orphan single char
  return DISPLAY_MAX;
};

export const splitTitle = (rawTitle: string, fallbackHashtags: string[] = []): SplitTitle => {
  const hashtagsFromTitle = extractHashtags(rawTitle);
  const hashtags = hashtagsFromTitle.length > 0 ? hashtagsFromTitle : fallbackHashtags;
  const cleanTitle = stripHashtags(rawTitle);

  const cutAt = pickDisplayCut(cleanTitle);
  const displayTitle = stripTrailingPunct(cleanTitle.slice(0, cutAt));

  return {
    displayTitle,
    fullTitle: cleanTitle,
    hashtags,
  };
};

/**
 * Quality check: returns a list of warnings (empty if all good).
 * Used by bundle-validator.ts.
 */
export const validateSplitTitle = (s: SplitTitle): string[] => {
  const warnings: string[] = [];
  if (s.displayTitle.length < DISPLAY_MIN) {
    warnings.push(`displayTitle 过短 (${s.displayTitle.length}字 < ${DISPLAY_MIN}): "${s.displayTitle}"`);
  }
  if (s.displayTitle.length > DISPLAY_MAX) {
    warnings.push(`displayTitle 过长 (${s.displayTitle.length}字 > ${DISPLAY_MAX}): "${s.displayTitle}"`);
  }
  if (!s.fullTitle.startsWith(s.displayTitle)) {
    warnings.push(`displayTitle 不是 fullTitle 的前缀 — 发布时会引起混淆`);
  }
  if (s.hashtags.length < 2) {
    warnings.push(`hashtags 数量过少 (${s.hashtags.length} < 2)`);
  }
  if (s.hashtags.length > 4) {
    warnings.push(`hashtags 数量过多 (${s.hashtags.length} > 4)，算法可能降权`);
  }
  return warnings;
};
