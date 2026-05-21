import type {ContentPresetSpec} from "../types";

export const RETIREMENT_LIFE_CONTENT_PRESETS: ContentPresetSpec[] = [
  {
    id: "first_year_retiree",
    label: "退休头一年",
    description: "刚退休的落差、节奏重建、社交圈重搭",
    planningGuide:
      "Tell one concrete story from the first year of retirement, not a general essay. Show the shift: routine / identity / social loss. End with one small action the viewer tried that worked.",
    visualGuide:
      "Morning light in a quiet home. A retiree sitting with unused work clothes / packed-up office items. Later scenes show them in community settings.",
    recommendedTopics: ["退休第一天", "失眠三个月", "同事聚会之后", "重新学东西", "第一次带孙子"]
  },
  {
    id: "couple_daily",
    label: "老两口日常",
    description: "退休后的夫妻相处细节：买菜、散步、吵架、互相照顾",
    planningGuide:
      "Zoom in on ONE small moment — a sentence exchanged over dinner, a shared habit that emerged after retirement. Let the emotion be implicit; avoid narration about 'love' or 'companionship'.",
    visualGuide:
      "Two figures shot from behind or side. Domestic lighting. Avoid staged affection.",
    recommendedTopics: ["早饭约定", "饭后散步", "老伴生病那几天", "吵完架", "结婚纪念日"]
  },
  {
    id: "grandparenting",
    label: "爷奶日常",
    description: "退休后和孙辈的相处、育儿分歧、隔代温情",
    planningGuide:
      "Ground every scene in one specific grandchild moment. Show the generational gap honestly but without judgment. Close with the grandparent reflecting, not preaching.",
    visualGuide:
      "Indoor scenes with grandchildren doing homework, playing, or talking. Grandparent in soft focus or quietly watching.",
    recommendedTopics: ["辅导作业", "送上学路上", "买零食分歧", "假期来住一周", "第一次视频通话"]
  },
  {
    id: "community_life",
    label: "社区与同龄圈",
    description: "广场舞、老年大学、社区活动、老同事聚会",
    planningGuide:
      "Open with the social scene (dance square / classroom). Introduce ONE character (not a lecture on social needs). Close with the viewer being invited to find their own version.",
    visualGuide:
      "Morning or evening community scenes. Group shots from a middle distance — not crowd shots.",
    recommendedTopics: ["广场舞队长", "老年书法班", "社区志愿队", "老战友聚会", "同楼栋老邻居"]
  },
  {
    id: "memory_keepsake",
    label: "老物件与回忆",
    description: "从家里翻出的一件老物件引出一段故事",
    planningGuide:
      "Open on the object in close-up. Tell ONE specific memory it holds. Do NOT moralise or generalise to 'the good old days'.",
    visualGuide:
      "Still-life framing of the object. Optional flashback is verbal, not visual staging.",
    recommendedTopics: ["搪瓷缸", "老相册", "缝纫机", "粮票", "老工厂工牌"]
  }
];

export const RETIREMENT_LIFE_DEFAULT_CONTENT_PRESET_ID = "first_year_retiree";
