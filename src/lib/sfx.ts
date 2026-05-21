/**
 * Scene mood classification and ambient sound effect framework.
 *
 * Classifies each scene's mood based on content keywords, which can be used to:
 * 1. Select ambient background loops (when SFX assets are available)
 * 2. Adjust color grading intensity
 * 3. Inform Ken Burns motion speed
 * 4. Guide BGM ducking behavior
 */

export type SceneMood =
  | "warm-family"    // 家人、陪伴、关怀
  | "health-care"    // 健康、运动、养生
  | "tech-tutorial"  // 手机、操作、设置
  | "nature-calm"    // 户外、公园、花草
  | "food-cooking"   // 烹饪、食物、厨房
  | "safety-alert"   // 安全、防骗、提醒
  | "neutral";       // 一般内容

type MoodRule = {
  mood: SceneMood;
  keywords: RegExp;
  /** Volume multiplier for ambient SFX layer (0-1) */
  sfxVolume: number;
  /** Color grading intensity multiplier */
  colorIntensity: number;
  /** Suggested ambient SFX filename (for future asset integration) */
  suggestedSfx: string;
};

const MOOD_RULES: MoodRule[] = [
  {
    mood: "warm-family",
    keywords: /家人|父母|长辈|老人|陪伴|家庭|儿女|孙子|团聚|亲情|关怀|晚年/,
    sfxVolume: 0.03,
    colorIntensity: 1.2,
    suggestedSfx: "ambient-home-warm.mp3"
  },
  {
    mood: "health-care",
    keywords: /健康|运动|锻炼|养生|血压|血糖|心脏|医生|保健|身体|睡眠|膳食|记忆|健脑|认知|脑力|防跌|跌倒|平衡|防滑|节气|清明|艾草|泡脚|饮食|调理/,
    sfxVolume: 0.025,
    colorIntensity: 1.0,
    suggestedSfx: "ambient-nature-morning.mp3"
  },
  {
    mood: "tech-tutorial",
    keywords: /手机|操作|设置|功能|界面|点击|微信|抖音|APP|下载|扫码|密码/,
    sfxVolume: 0.02,
    colorIntensity: 0.8,
    suggestedSfx: "ambient-soft-click.mp3"
  },
  {
    mood: "nature-calm",
    keywords: /户外|公园|花|草|树|山|水|散步|晨练|太极|广场|冥想|打坐|静心|放松|呼吸|瑜伽|禅|平静|踏青|春游|郊外/,
    sfxVolume: 0.04,
    colorIntensity: 1.1,
    suggestedSfx: "ambient-park-birds.mp3"
  },
  {
    mood: "food-cooking",
    keywords: /烹饪|做饭|厨房|食[物材谱]|营养|蔬菜|水果|饮食|早餐|晚餐|种菜|花园|盆栽|园艺|阳台/,
    sfxVolume: 0.03,
    colorIntensity: 1.15,
    suggestedSfx: "ambient-kitchen-gentle.mp3"
  },
  {
    mood: "safety-alert",
    keywords: /安全|防骗|诈骗|提醒|警惕|保护|陷阱|风险|注意|小心|谨慎/,
    sfxVolume: 0.015,
    colorIntensity: 0.9,
    suggestedSfx: "ambient-alert-subtle.mp3"
  }
];

/**
 * Classify a scene's mood based on its text content.
 */
export const classifySceneMood = (scene: {
  title: string;
  summary: string;
  voiceover: string;
}): SceneMood => {
  const text = `${scene.title} ${scene.summary} ${scene.voiceover}`;
  for (const rule of MOOD_RULES) {
    if (rule.keywords.test(text)) {
      return rule.mood;
    }
  }
  return "neutral";
};

/**
 * Get the mood configuration for rendering adjustments.
 */
export const getMoodConfig = (mood: SceneMood): MoodRule => {
  return MOOD_RULES.find((r) => r.mood === mood) ?? {
    mood: "neutral",
    keywords: /./,
    sfxVolume: 0.02,
    colorIntensity: 1.0,
    suggestedSfx: ""
  };
};

/**
 * Classify all scenes in a plan and return mood annotations.
 */
export const classifyPlanMoods = (scenes: Array<{title: string; summary: string; voiceover: string}>): SceneMood[] => {
  return scenes.map(classifySceneMood);
};
