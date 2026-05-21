/**
 * TTS Humanizer — preprocesses voiceover text to sound more natural.
 *
 * Applied to TTS input only (NOT subtitles). Adds:
 * - Breathing pause markers at natural clause boundaries
 * - Occasional filler sounds before sentences
 * - Emphasis markers for key phrases
 * - Rhythm variation via pause placement
 *
 * Uses seeded PRNG for reproducible output per scene.
 */

export type HumanizeOptions = {
  /** Rate of filler injection (0-1). Default 0.22 = ~22% of eligible sentences */
  fillerRate?: number;
  /** Rate of mid-sentence micro-pause injection (0-1). Default 0.18 */
  microPauseRate?: number;
  /** Seed for reproducible randomness (e.g., hash of sceneId) */
  seed?: number;
};

// ── Seeded PRNG (simple mulberry32) ───────────────────────────

const createRng = (seed: number): (() => number) => {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const hashString = (str: string): number => {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return h;
};

// ── Fillers and pause patterns ────────────────────────────────

/** Sentence-opening fillers — grouped by tone so we pick contextually */
const FILLERS_CASUAL = ["嗯，", "啊，", "这个呢，", "你别说，", "嘿，"];
const FILLERS_REFLECTIVE = ["说实话，", "其实呢，", "你想啊，", "话说回来，", "仔细想想，"];
const FILLERS_EMPHATIC = ["真的，", "你猜怎么着，", "关键是，", "重点来了，", "我跟你说，"];

const ALL_FILLERS = [...FILLERS_CASUAL, ...FILLERS_REFLECTIVE, ...FILLERS_EMPHATIC];

const BREATH_PAUSE = "……";
const MICRO_PAUSE = "，";

/** Clause-ending patterns where a brief breath pause is natural */
const BREATH_POINTS = /([，,])((?:但是|不过|所以|因为|而且|然后|其实|可是|如果|虽然|不然|要是|结果|后来|比如|特别是|尤其是))/g;

/** Mid-sentence pause points — after numbers or emphasis words */
const MID_PAUSE_POINTS = /([0-9]+(?:个|天|次|分钟|小时|岁|年|克|毫升|斤))/g;

/** Sentence boundaries for filler injection */
const SENTENCE_SPLIT = /(?<=[。！？])\s*/;

// ── Main transform ────────────────────────────────────────────

/**
 * Humanize voiceover text for TTS input.
 *
 * IMPORTANT: The returned text is for TTS only. Original `scene.voiceover`
 * must be preserved for subtitle display — fillers should NOT appear on screen.
 */
export const humanizeVoiceoverText = (
  text: string,
  options?: HumanizeOptions
): string => {
  const fillerRate = options?.fillerRate ?? 0.22;
  const microPauseRate = options?.microPauseRate ?? 0.18;
  const seed = options?.seed ?? hashString(text);
  const rng = createRng(seed);

  // Step 1: Insert breath pauses at natural clause boundaries
  let result = text.replace(BREATH_POINTS, (_, comma, conjunction) => {
    return `${comma}${BREATH_PAUSE}${conjunction}`;
  });

  // Step 2: Insert micro-pauses after numbers/quantities for emphasis
  result = result.replace(MID_PAUSE_POINTS, (match) => {
    if (rng() < microPauseRate) {
      return `${match}${MICRO_PAUSE}`;
    }
    return match;
  });

  // Step 3: Inject fillers before some sentences
  const sentences = result.split(SENTENCE_SPLIT).filter(Boolean);
  if (sentences.length > 2) {
    const humanized: string[] = [];
    let lastFillerIndex = -3; // track spacing to avoid consecutive fillers
    for (let i = 0; i < sentences.length; i++) {
      // Skip first and last sentence — fillers sound odd at boundaries
      const eligible = i > 0 && i < sentences.length - 1 && (i - lastFillerIndex) >= 2;
      if (eligible && rng() < fillerRate) {
        const filler = ALL_FILLERS[Math.floor(rng() * ALL_FILLERS.length)];
        humanized.push(filler + sentences[i]);
        lastFillerIndex = i;
      } else {
        humanized.push(sentences[i]);
      }
    }
    result = humanized.join("");
  }

  return result;
};
