import type {ContentPresetSpec} from "../types";

export const FAMILY_COOKING_CONTENT_PRESETS: ContentPresetSpec[] = [
  {
    id: "daily_home_dish",
    label: "家常菜一道",
    description: "一道菜从买到做到上桌的全过程，3-5分钟讲完",
    planningGuide:
      "Stay concrete: the viewer should be able to cook this dish after one view. Avoid nutrition lectures. Name the dish, list ingredients by grocery-store units, walk through steps 1-3-5 not 1-2-3-4-5-6. End with a plating reveal, not a monologue.",
    visualGuide:
      "Shoot in a real home kitchen with natural light. Close-ups of hand-on-knife, oil shimmering, final plated dish on wooden or ceramic plate. Avoid studio lighting or staged minimalism.",
    recommendedTopics: [
      "番茄炒蛋", "红烧茄子", "清蒸鱼", "凉拌黄瓜", "白切鸡",
      "家常豆腐", "醋溜白菜", "糖醋排骨"
    ]
  },
  {
    id: "market_guide",
    label: "买菜挑选指南",
    description: "一种食材的挑选/保存/避坑技巧",
    planningGuide:
      "Lead with a buying scenario the viewer recognises. Then reveal the one visible cue that separates fresh from stale. Keep it sensory (color / smell / touch) — not scientific.",
    visualGuide:
      "Market stall lighting, real produce handled by hand. Side-by-side comparison of fresh vs stale. Include the price tag or vendor's hand.",
    recommendedTopics: [
      "挑排骨", "挑活鱼", "挑嫩豆腐", "挑新鲜绿叶菜", "挑土鸡蛋",
      "超市速冻饺子怎么选", "冰箱保鲜盒怎么用"
    ]
  },
  {
    id: "seasonal_menu",
    label: "应季食单",
    description: "结合节气给出本周必买食材 + 一顿饭搭配",
    planningGuide:
      "Anchor on the current solar term. Recommend 3-5 ingredients in season, explain WHY they're at peak (price, flavor, freshness). Close with one easy combo dish using two of them.",
    visualGuide:
      "Outdoor market scenes with seasonal foliage in the background. Ingredients arranged on a wooden board with handwritten-style labels.",
    recommendedTopics: [
      "立夏买菜清单", "谷雨这周吃什么", "立秋后必囤的5样",
      "春节前菜篮子", "梅雨季怎么存菜"
    ]
  },
  {
    id: "leftover_makeover",
    label: "剩菜改造",
    description: "昨天的剩菜今天怎么换样子吃",
    planningGuide:
      "Open with yesterday's leftover in the fridge. Add ONE simple thing (egg, bread, rice) to transform it into a new meal. Show the before-and-after clearly.",
    visualGuide:
      "Fridge open reveal → close-up of old dish → one new ingredient added → pan cook → new plated meal.",
    recommendedTopics: [
      "剩米饭的3种早饭做法", "剩白菜帮子怎么吃", "剩排骨改汤面",
      "剩蔬菜煎饼", "剩饺子皮变葱花饼"
    ]
  },
  {
    id: "home_kitchen_hack",
    label: "厨房小窍门",
    description: "一个让做菜更快/更省/更不翻车的技巧",
    planningGuide:
      "Pick ONE problem everyone has (garlic sticks to knife, rice burns, fish stinks up kitchen). Show the fix in under 60s. No backstory, no 'as you may know'.",
    visualGuide:
      "Close-up overhead shot. Minimal text overlay — let the visual carry the message.",
    recommendedTopics: [
      "剥蒜不费劲", "煎鱼不破皮", "煮鸡蛋不裂", "切洋葱不流泪",
      "刀钝了怎么磨", "油烟机一擦就净"
    ]
  }
];

export const FAMILY_COOKING_DEFAULT_CONTENT_PRESET_ID = "daily_home_dish";
