export type ElderContentPreset = {
  id: string;
  label: string;
  description: string;
  planningGuide: string;
  visualGuide: string;
  recommendedTopics: string[];
};

export const ELDER_CONTENT_PRESETS: ElderContentPreset[] = [
  {
    id: "health_habit_explainer",
    label: "健康习惯科普",
    description: "生活作息、用药提醒、运动与饮食习惯",
    planningGuide:
      "Use gentle education, concrete daily routines, and low-risk lifestyle tips. Avoid medical diagnosis or treatment claims. Frame every suggestion as easy, daily, and practical.",
    visualGuide:
      "Show bright kitchens, living rooms, parks, water cups, pill organizers, clocks, and soft morning light. Keep expressions positive and steady.",
    recommendedTopics: ["喝水提醒", "按时吃药", "散步习惯", "睡眠作息", "饮食记录", "节气养生", "时令饮食", "清明踏青", "端午艾草"]
  },
  {
    id: "mental_wellness",
    label: "心理健康与社交",
    description: "认知训练、冥想放松、社交连接、情绪管理",
    planningGuide:
      "Focus on gentle, non-clinical mental wellness tips. Frame every suggestion as a daily brain exercise or social activity — not therapy. Keep the tone warm and encouraging, never diagnostic.",
    visualGuide:
      "Show calm parks, puzzle and chess games, friends chatting over tea, serene home corners with soft natural light. Expressions should be peaceful, present, and socially connected.",
    recommendedTopics: ["记忆力训练", "冥想放松", "老友聚会", "兴趣小组", "情绪管理"]
  },
  {
    id: "safety_daily_living",
    label: "安全与日常生活",
    description: "防跌倒、应急准备、睡眠改善、换季养生、居家安全",
    planningGuide:
      "Provide practical safety tips with one concrete action per scene. Never use fear-mongering — frame every tip as a simple precaution that gives peace of mind. Emphasise how easy and immediate the benefit is.",
    visualGuide:
      "Show home safety setups, bathroom grab bars, well-lit hallways, first aid kits in visible locations, cozy bedroom routines, and seasonal outdoor scenes. Keep expressions calm and reassured.",
    recommendedTopics: ["防跌倒", "应急包准备", "睡眠改善", "换季养生", "居家安全检查"]
  },
  {
    id: "chronic_disease_education",
    label: "慢病管理科普",
    description: "高血压、糖尿病、骨质疏松、老年痴呆等慢性病的日常管理和认知",
    planningGuide:
      "Focus on everyday management and prevention — NOT diagnosis or treatment. Frame each scene as a small daily habit, a common misconception corrected, or a practical family-level observation. Always cite authority sources and close with a disclaimer.",
    visualGuide:
      "Show pill organizers, blood pressure monitors, morning routines, walks in parks, family kitchen tables, bright clean home settings. Keep expressions calm and empowered, not clinical or fearful.",
    recommendedTopics: ["高血压日常管理", "糖尿病饮食误区", "骨密度自查", "老年痴呆早期信号", "慢病体检项目"]
  },
  {
    id: "ink_painting_wellness",
    label: "水墨国画养生",
    description: "以传统水墨画风格呈现中医养生、古人智慧、四季养生和情志调养",
    planningGuide:
      "Frame all health advice through classical Chinese wisdom and proverbs. Open with an ancient saying, explain its meaning, then bridge to modern application. Use narrative storytelling, NOT numbered lists. Characters are ancient scholars/literati. Every scene should feel like a page from a classical Chinese painting album.",
    visualGuide:
      "Traditional Chinese ink wash painting (水墨画) style. Show ancient scholars in traditional robes: studying in a 书房, meditating in a courtyard, walking in mountain landscapes, practicing tai chi in bamboo groves. Use monochrome ink palette with occasional muted color accents. Generous negative space (留白). Rice paper texture backgrounds.",
    recommendedTopics: ["养心安神", "食补有道", "四季养生", "情志调养", "古人智慧", "中医常识", "节气养生", "静心修身"]
  },
  {
    id: "industry_insider_reveal",
    label: "行业内幕揭示",
    description: "大健康行业信息差、保健品真相、体检套餐选择、就医沟通技巧",
    planningGuide:
      "Lead with the insider identity: '做了N年大健康行业\u2026'. Reveal information asymmetry that benefits the viewer — which products are overpriced, which tests are essential, how to communicate effectively with doctors. Maintain a calm, trustworthy tone. Never make claims that require medical licensing.",
    visualGuide:
      "Show professional settings mixed with home life: pill bottles vs. clean kitchens, hospital corridors vs. family dining tables, product labels with clear text. Use documentary-style framing — clean, factual, grounded.",
    recommendedTopics: ["保健品智商税", "体检套餐选择", "医生沟通技巧", "处方药常识", "健康管理信息差"]
  }
];

import {createPresetResolver} from "./preset-resolver";

export const DEFAULT_ELDER_CONTENT_PRESET_ID = "health_habit_explainer";

export const resolveElderContentPreset = createPresetResolver(
  ELDER_CONTENT_PRESETS,
  DEFAULT_ELDER_CONTENT_PRESET_ID
);

export const buildElderContentBrief = (presetId?: string): string => {
  const preset = resolveElderContentPreset(presetId);
  return [
    `Content preset: ${preset.label}.`,
    `Topic pattern: ${preset.description}.`,
    `Planning guide: ${preset.planningGuide}`,
    `Visual guide: ${preset.visualGuide}`,
    `Recommended themes: ${preset.recommendedTopics.join(" / ")}.`
  ].join("\n");
};
