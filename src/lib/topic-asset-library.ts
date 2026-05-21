/**
 * Topic-Specific Asset Library -- curated asset collections per health content vertical.
 *
 * Each topic category (health habits, chronic disease, mental wellness, safety, etc.)
 * has its own library of recommended:
 * - Background music styles and FFmpeg tone parameters
 * - Sound effects and ambient textures
 * - Color palettes tuned for the content mood
 * - Transition styles appropriate for the pacing
 * - Stock footage search keywords (for Pexels/Pixabay integration)
 * - Typography recommendations for elderly readability
 *
 * This system enriches video quality by ensuring every element aligns with the
 * topic's emotional tone and the elderly audience's needs.
 */

import type {SceneMood} from "./sfx";

// -- Types ---

export type BgmStyle = {
  /** FFmpeg tone frequencies for procedural BGM generation */
  rootFreqs: number[];
  /** Tempo in BPM */
  bpm: number;
  /** Master volume multiplier (0-1) */
  volume: number;
  /** Emotional description for prompting external music generation */
  moodDescription: string;
  /** Suggested stock music search keywords */
  stockKeywords: string[];
};

export type TransitionStyle = {
  type: "fade" | "slide-left" | "slide-up" | "dissolve" | "wipe" | "zoom";
  durationMs: number;
  easing: "ease-in-out" | "ease-out" | "linear";
};

export type TypographyGuide = {
  /** Minimum font size in px for elderly readability */
  minFontSize: number;
  /** Maximum characters per subtitle line */
  maxCharsPerLine: number;
  /** Line height multiplier */
  lineHeight: number;
  /** Preferred font weight */
  fontWeight: "normal" | "bold" | "semibold";
  /** Text shadow/outline for readability over video */
  outlineWidth: number;
  /** High contrast mode (stronger outline + darker background) */
  highContrast: boolean;
};

export type ColorPalette = {
  /** Primary accent color (hex) */
  accent: string;
  /** Background gradient start */
  bgFrom: string;
  /** Background gradient end */
  bgTo: string;
  /** Text color */
  text: string;
  /** Subtitle text color */
  subtitleText: string;
  /** Subtitle background opacity (0-1) */
  subtitleBgOpacity: number;
};

export type AmbientSfxConfig = {
  /** Mood keyword for the ambient sound */
  mood: string;
  /** Volume multiplier (0-1) */
  volume: number;
  /** FFmpeg filter for procedural ambient generation */
  ffmpegFilter?: string;
  /** Stock SFX search keywords */
  stockKeywords: string[];
};

export type TopicAssetLibrary = {
  id: string;
  label: string;
  /** Maps to content preset IDs and scene moods */
  contentPresetIds: string[];
  sceneMoods: SceneMood[];
  bgm: BgmStyle;
  transitions: TransitionStyle[];
  typography: TypographyGuide;
  colors: ColorPalette;
  ambientSfx: AmbientSfxConfig;
  /** Pre-curated stock footage search terms for this topic */
  stockSearchTerms: string[];
  /** Recommended scene count range */
  sceneCountRange: [number, number];
  /** Recommended total duration range in seconds */
  durationRange: [number, number];
};

// -- Asset Libraries ---

export const TOPIC_ASSET_LIBRARIES: TopicAssetLibrary[] = [
  // --- Health & Wellness (default) ---
  {
    id: "health_wellness",
    label: "健康养生科普",
    contentPresetIds: ["health_habit_explainer"],
    sceneMoods: ["health-care", "nature-calm"],
    bgm: {
      rootFreqs: [196.00, 246.94, 293.66, 349.23, 392.00],
      bpm: 72,
      volume: 0.055,
      moodDescription: "Calm, nature-inspired, gentle flute and soft strings. Morning garden feel. Peaceful and reassuring.",
      stockKeywords: ["calm nature", "morning meditation", "gentle flute", "wellness background music"],
    },
    transitions: [
      {type: "fade", durationMs: 600, easing: "ease-in-out"},
      {type: "dissolve", durationMs: 700, easing: "ease-out"},
    ],
    typography: {
      minFontSize: 38,
      maxCharsPerLine: 13,
      lineHeight: 1.6,
      fontWeight: "bold",
      outlineWidth: 3,
      highContrast: true,
    },
    colors: {
      accent: "#66BB6A",
      bgFrom: "#F1F8E9",
      bgTo: "#DCEDC8",
      text: "#1B5E20",
      subtitleText: "#FFFFFF",
      subtitleBgOpacity: 0.7,
    },
    ambientSfx: {
      mood: "nature-morning",
      volume: 0.035,
      ffmpegFilter: "anoisesrc=color=brown:sample_rate=48000,lowpass=f=800,highpass=f=60,volume=0.004,tremolo=f=0.1:d=0.3",
      stockKeywords: ["birds chirping", "morning garden", "gentle breeze", "nature ambient"],
    },
    stockSearchTerms: [
      "elderly exercise", "senior walking park", "healthy food",
      "medicine reminder", "morning routine elderly", "tai chi",
      "senior yoga", "healthy cooking",
    ],
    sceneCountRange: [5, 7],
    durationRange: [60, 90],
  },

  // --- Chronic Disease Education ---
  {
    id: "chronic_disease",
    label: "慢病管理科普",
    contentPresetIds: ["chronic_disease_education"],
    sceneMoods: ["health-care"],
    bgm: {
      rootFreqs: [174.61, 220.00, 261.63, 329.63, 392.00],
      bpm: 70,
      volume: 0.05,
      moodDescription: "Calm, trustworthy, documentary-style. Soft piano and minimal strings. Professional but warm, not clinical.",
      stockKeywords: ["medical documentary", "calm professional", "trustworthy background", "health education music"],
    },
    transitions: [
      {type: "fade", durationMs: 600, easing: "ease-in-out"},
      {type: "slide-left", durationMs: 400, easing: "ease-out"},
    ],
    typography: {
      minFontSize: 40,
      maxCharsPerLine: 12,
      lineHeight: 1.7,
      fontWeight: "bold",
      outlineWidth: 4,
      highContrast: true,
    },
    colors: {
      accent: "#42A5F5",
      bgFrom: "#E3F2FD",
      bgTo: "#BBDEFB",
      text: "#0D47A1",
      subtitleText: "#FFFFFF",
      subtitleBgOpacity: 0.75,
    },
    ambientSfx: {
      mood: "calm-indoor",
      volume: 0.02,
      stockKeywords: ["quiet room", "clock ticking softly", "calm indoor"],
    },
    stockSearchTerms: [
      "blood pressure monitor", "pill organizer", "elderly health check",
      "senior doctor visit", "healthy meal preparation", "morning walk park",
      "diabetes management", "bone density check",
    ],
    sceneCountRange: [5, 7],
    durationRange: [60, 90],
  },

  // --- Industry Insider / Information Asymmetry ---
  {
    id: "industry_insider",
    label: "行业内幕揭示",
    contentPresetIds: ["industry_insider_reveal"],
    sceneMoods: ["safety-alert", "health-care"],
    bgm: {
      rootFreqs: [146.83, 174.61, 220.00, 261.63, 329.63],
      bpm: 76,
      volume: 0.05,
      moodDescription: "Serious but not frightening. Steady, grounded, with subtle investigative energy. Documentary-adjacent but warmer.",
      stockKeywords: ["documentary background", "investigative calm", "informative music", "insider reveal"],
    },
    transitions: [
      {type: "wipe", durationMs: 350, easing: "ease-in-out"},
      {type: "slide-left", durationMs: 400, easing: "ease-out"},
    ],
    typography: {
      minFontSize: 40,
      maxCharsPerLine: 12,
      lineHeight: 1.7,
      fontWeight: "bold",
      outlineWidth: 4,
      highContrast: true,
    },
    colors: {
      accent: "#FFA726",
      bgFrom: "#FFF8E1",
      bgTo: "#FFE0B2",
      text: "#E65100",
      subtitleText: "#FFFFFF",
      subtitleBgOpacity: 0.8,
    },
    ambientSfx: {
      mood: "alert-subtle",
      volume: 0.015,
      stockKeywords: ["subtle tension", "soft notification", "document flip"],
    },
    stockSearchTerms: [
      "supplement products", "health checkup", "hospital corridor",
      "pill bottles comparison", "product label reading", "doctor consultation",
      "pharmacy shelf", "health management",
    ],
    sceneCountRange: [5, 7],
    durationRange: [60, 90],
  },

  // --- Mental Wellness ---
  {
    id: "mental_wellness",
    label: "心理健康与社交",
    contentPresetIds: ["mental_wellness"],
    sceneMoods: ["nature-calm"],
    bgm: {
      rootFreqs: [130.81, 164.81, 196.00, 246.94, 293.66],
      bpm: 60,
      volume: 0.055,
      moodDescription: "Peaceful, expansive, meditative. Soft pads and gentle ambient textures. Serene and comforting.",
      stockKeywords: ["meditation ambient", "peaceful outdoor", "serene landscape music", "mindfulness background"],
    },
    transitions: [
      {type: "dissolve", durationMs: 900, easing: "ease-in-out"},
      {type: "fade", durationMs: 700, easing: "ease-out"},
    ],
    typography: {
      minFontSize: 36,
      maxCharsPerLine: 14,
      lineHeight: 1.5,
      fontWeight: "semibold",
      outlineWidth: 2,
      highContrast: false,
    },
    colors: {
      accent: "#81C784",
      bgFrom: "#E8F5E9",
      bgTo: "#C8E6C9",
      text: "#1B5E20",
      subtitleText: "#FFFFFF",
      subtitleBgOpacity: 0.55,
    },
    ambientSfx: {
      mood: "park-birds",
      volume: 0.04,
      ffmpegFilter: "anoisesrc=color=brown:sample_rate=48000,lowpass=f=600,highpass=f=40,volume=0.005,tremolo=f=0.08:d=0.4",
      stockKeywords: ["park ambience", "birds singing", "gentle stream", "wind in trees"],
    },
    stockSearchTerms: [
      "elderly meditation", "senior puzzle game", "friends tea chat",
      "park bench reading", "brain exercise", "elderly social group",
      "calm breathing", "peaceful garden",
    ],
    sceneCountRange: [5, 7],
    durationRange: [60, 90],
  },

  // --- Safety & Daily Living ---
  {
    id: "safety_daily",
    label: "安全与日常生活",
    contentPresetIds: ["safety_daily_living"],
    sceneMoods: ["health-care", "warm-family"],
    bgm: {
      rootFreqs: [174.61, 220.00, 261.63, 329.63, 392.00],
      bpm: 74,
      volume: 0.05,
      moodDescription: "Warm but alert. Gentle acoustic guitar with soft reassuring tones. Protective and caring.",
      stockKeywords: ["caring acoustic", "home safety", "gentle reminder music", "warm protection"],
    },
    transitions: [
      {type: "fade", durationMs: 500, easing: "ease-in-out"},
      {type: "slide-up", durationMs: 400, easing: "ease-out"},
    ],
    typography: {
      minFontSize: 38,
      maxCharsPerLine: 13,
      lineHeight: 1.6,
      fontWeight: "bold",
      outlineWidth: 3,
      highContrast: true,
    },
    colors: {
      accent: "#FFB74D",
      bgFrom: "#FFF3E0",
      bgTo: "#FFE0B2",
      text: "#BF360C",
      subtitleText: "#FFFFFF",
      subtitleBgOpacity: 0.7,
    },
    ambientSfx: {
      mood: "warm-home",
      volume: 0.025,
      stockKeywords: ["home ambience", "quiet room", "gentle clock ticking"],
    },
    stockSearchTerms: [
      "bathroom grab bar", "elderly home safety", "well lit hallway",
      "bedroom cozy elderly", "first aid kit", "sleep routine",
      "fall prevention", "senior bedroom",
    ],
    sceneCountRange: [5, 7],
    durationRange: [60, 90],
  },

  // --- Ink Painting Traditional Wellness ---
  {
    id: "ink_painting_wellness",
    label: "水墨国画养生",
    contentPresetIds: ["ink_painting_wellness"],
    sceneMoods: ["nature-calm"],
    bgm: {
      rootFreqs: [261.63, 329.63, 392.00, 523.25, 659.25],
      bpm: 58,
      volume: 0.045,
      moodDescription: "Traditional Chinese instrumental feel: gentle guzheng arpeggios, bamboo flute (箫) melody, soft erhu undertone. Meditative, ancient, scholarly. Like background music in a classical Chinese study room.",
      stockKeywords: ["guzheng meditation", "chinese traditional calm", "bamboo flute peaceful", "ancient chinese music", "zen garden music"],
    },
    transitions: [
      {type: "dissolve", durationMs: 1000, easing: "ease-in-out"},
      {type: "fade", durationMs: 800, easing: "ease-out"},
    ],
    typography: {
      minFontSize: 40,
      maxCharsPerLine: 12,
      lineHeight: 1.7,
      fontWeight: "bold",
      outlineWidth: 2,
      highContrast: false,
    },
    colors: {
      accent: "#8D6E63",
      bgFrom: "#F5F0E8",
      bgTo: "#E8E0D0",
      text: "#3E2723",
      subtitleText: "#FFFFFF",
      subtitleBgOpacity: 0.55,
    },
    ambientSfx: {
      mood: "nature-calm",
      volume: 0.025,
      ffmpegFilter: "anoisesrc=color=brown:sample_rate=48000,lowpass=f=500,highpass=f=30,volume=0.003,tremolo=f=0.06:d=0.25",
      stockKeywords: ["bamboo wind", "temple bell distant", "ink brush sound", "zen garden water"],
    },
    stockSearchTerms: [
      "chinese ink painting", "traditional scholar", "bamboo grove",
      "mountain landscape ink", "tea ceremony", "meditation zen",
      "calligraphy brush", "ancient courtyard",
    ],
    sceneCountRange: [5, 7],
    durationRange: [60, 90],
  },

  // --- Seasonal & Festival Health ---
  {
    id: "seasonal_festival",
    label: "时令节气养生",
    contentPresetIds: ["health_habit_explainer"],
    sceneMoods: ["nature-calm", "warm-family"],
    bgm: {
      rootFreqs: [196.00, 246.94, 293.66, 392.00, 440.00],
      bpm: 68,
      volume: 0.05,
      moodDescription: "Warm Chinese traditional feel with gentle guzheng-like tones and soft bamboo flute. Spring breeze, cultural warmth, respectful and serene.",
      stockKeywords: ["chinese traditional", "guzheng gentle", "spring nature", "festival warm background"],
    },
    transitions: [
      {type: "dissolve", durationMs: 800, easing: "ease-in-out"},
      {type: "fade", durationMs: 600, easing: "ease-out"},
    ],
    typography: {
      minFontSize: 38,
      maxCharsPerLine: 13,
      lineHeight: 1.6,
      fontWeight: "bold",
      outlineWidth: 3,
      highContrast: true,
    },
    colors: {
      accent: "#558B2F",
      bgFrom: "#FFF8E1",
      bgTo: "#E8F5E9",
      text: "#2E7D32",
      subtitleText: "#FFFFFF",
      subtitleBgOpacity: 0.65,
    },
    ambientSfx: {
      mood: "nature-morning",
      volume: 0.03,
      ffmpegFilter: "anoisesrc=color=brown:sample_rate=48000,lowpass=f=700,highpass=f=50,volume=0.004,tremolo=f=0.12:d=0.35",
      stockKeywords: ["spring breeze", "birds chirping", "gentle wind", "nature calm"],
    },
    stockSearchTerms: [
      "qingming festival", "spring outing elderly", "chinese traditional food",
      "elderly park spring", "herbal tea", "mugwort herb", "chinese ancestor worship",
      "spring flowers garden", "elderly cooking traditional",
    ],
    sceneCountRange: [5, 7],
    durationRange: [60, 90],
  },
];

// -- Lookup functions ---

/**
 * Find the best asset library for a given content preset ID.
 */
export const resolveTopicAssetLibrary = (contentPresetId?: string): TopicAssetLibrary => {
  if (contentPresetId) {
    const match = TOPIC_ASSET_LIBRARIES.find((lib) =>
      lib.contentPresetIds.includes(contentPresetId)
    );
    if (match) return match;
  }
  // Default to health wellness
  return TOPIC_ASSET_LIBRARIES[0];
};

/**
 * Find the best asset library for a given scene mood.
 */
export const resolveAssetLibraryByMood = (mood: SceneMood): TopicAssetLibrary => {
  const match = TOPIC_ASSET_LIBRARIES.find((lib) =>
    lib.sceneMoods.includes(mood)
  );
  return match ?? TOPIC_ASSET_LIBRARIES[0];
};

/**
 * Find the asset library by its ID.
 */
export const getAssetLibraryById = (id: string): TopicAssetLibrary | undefined => {
  return TOPIC_ASSET_LIBRARIES.find((lib) => lib.id === id);
};

/**
 * Get all stock search terms for a given topic, combining library terms
 * with scene-specific keywords.
 */
export const getEnrichedSearchTerms = (
  library: TopicAssetLibrary,
  sceneKeywords: string[] = []
): string[] => {
  const combined = [...library.stockSearchTerms, ...sceneKeywords];
  return [...new Set(combined)];
};

/**
 * Build a BGM generation brief from the topic library.
 */
/**
 * Map a topic library transition style to a plan TransitionConfig.
 * Picks a transition for a given scene index (round-robin across library options).
 */
export const resolveSceneTransition = (
  library: TopicAssetLibrary,
  sceneIndex: number
): {type: "fade" | "slide" | "wipe" | "clock-wipe"; durationInFrames: number} => {
  const styles = library.transitions;
  const style = styles[sceneIndex % styles.length];
  const typeMap: Record<string, "fade" | "slide" | "wipe" | "clock-wipe"> = {
    "fade": "fade",
    "dissolve": "fade",
    "slide-left": "slide",
    "slide-up": "slide",
    "wipe": "wipe",
    "zoom": "clock-wipe",
  };
  return {
    type: typeMap[style.type] ?? "fade",
    durationInFrames: Math.round((style.durationMs / 1000) * 30),
  };
};

export const buildBgmBrief = (library: TopicAssetLibrary): string => {
  return [
    `Music style: ${library.bgm.moodDescription}`,
    `Tempo: ${library.bgm.bpm} BPM`,
    `Volume: ${Math.round(library.bgm.volume * 100)}%`,
    `Search keywords: ${library.bgm.stockKeywords.join(", ")}`,
  ].join("\n");
};
