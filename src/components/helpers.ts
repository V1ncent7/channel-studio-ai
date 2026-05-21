/**
 * Auto-extract a key statistic from voiceover text for the lower-third bar.
 * Matches Chinese number+unit patterns commonly used in elder-targeted content.
 */
export const extractKeyStat = (voiceover: string): string | null => {
  const patterns = [
    /(降低|减少|提高|增加|节省|缩短|延长)\s*[\d.]+\s*[%％倍]/,
    /(每[天日周月年]\S{0,2}[\d.]+\S{0,6})/,
    /([\d.]+\s*[%％]\S{0,8})/,
    /([\d.]+\s*[个月天年岁次步种类项招分钟小时]\S{0,4})/,
    /(第[一二三四五六七八九十\d]+[步个招条点]\S{0,4})/,
  ];
  for (const pattern of patterns) {
    const match = voiceover.match(pattern);
    if (match?.[0] && match[0].length >= 3 && match[0].length <= 20) return match[0];
  }
  return null;
};

/**
 * Detect whether a subtitle text contains emphatic CJK phrases that deserve
 * visual highlighting (slight scale-up, glow accent).
 */
export const isEmphasisText = (text: string): boolean => {
  return /一定要|千万不要|千万别|最重要|特别注意|切记|记住|关键是|必须|务必|绝对不|尤其是|重点/.test(text);
};

/**
 * Internal/production scene title keywords that should never appear in the
 * published video.
 */
const PRODUCTION_TITLE_KEYWORDS = /^(开篇钩子|转发引导|结尾引导|行动号召|合规提醒|CTA|hook|outro)/i;
const PRODUCTION_TITLE_FRAGMENTS = /(钩子|引导|合规|CTA|hook|outro)/i;

/**
 * Returns true if a scene title is a production annotation rather than
 * a viewer-friendly content label.
 */
export const isProductionTitle = (title: string): boolean => {
  if (PRODUCTION_TITLE_KEYWORDS.test(title.trim())) return true;
  const parts = title.split(/[+＋、,，]/);
  return parts.every((p) => PRODUCTION_TITLE_FRAGMENTS.test(p.trim()));
};
