import {loadFont, fontFamily} from "@remotion/google-fonts/NotoSansSC";
import {loadFont as loadSerifFont, fontFamily as serifFontFamily} from "@remotion/google-fonts/NotoSerifSC";

// Load Noto Sans SC with CJK unicode-range subsets and the weights we use.
// Newer @remotion/google-fonts versions use numbered unicode-range splits
// (e.g. "[4]", "[21]") instead of the old "chinese-simplified" name.
// Omitting `subsets` loads all available ranges including full CJK coverage.
const notoSans = loadFont("normal", {
  weights: ["400", "500", "700", "800", "900"]
});

// Load Noto Serif SC for classical/ink-painting style — calligraphic feel
const notoSerif = loadSerifFont("normal", {
  weights: ["400", "700", "900"]
});

export const LOADED_FONT_FAMILY = notoSans.fontFamily;
export const LOADED_SERIF_FONT_FAMILY = notoSerif.fontFamily;

/**
 * Font stack with Remotion-managed Noto Sans SC as primary,
 * falling back to system CJK fonts when font loading fails.
 */
export const FONT_STACK = `"${fontFamily}", "PingFang SC", "Microsoft YaHei", sans-serif`;

/**
 * Classical serif font stack for ink-painting style videos.
 */
export const SERIF_FONT_STACK = `"${serifFontFamily}", "Songti SC", "SimSun", serif`;
