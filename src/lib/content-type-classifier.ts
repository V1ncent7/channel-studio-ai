/**
 * Content Type Classifier
 *
 * Classifies video ideas into one of 5 content formats used in the
 * strategy's rotating content matrix for WeChat Video Channel:
 *
 *   1. counter_intuitive — "We've all been doing X wrong"
 *   2. case_study         — "Here's a real person's story"
 *   3. practical_checklist — "Step-by-step list you can act on"
 *   4. industry_insider    — "Here's what the industry knows"
 *   5. emotional_resonance — "You're not alone in feeling this"
 *
 * Used in plan generation to inject content-type-specific prompts
 * and in the UI as a selector for editorial planning.
 */

// ── Types ───────────────────────────────────────────────────────

export type ContentType =
  | "counter_intuitive"
  | "case_study"
  | "practical_checklist"
  | "industry_insider"
  | "emotional_resonance";

export type ContentTypeProfile = {
  id: ContentType;
  label: string;
  emoji: string;
  hookStyle: string;
  bodyStructure: string;
  exampleHooks: string[];
  audienceTarget: "elderly_self" | "children_share" | "both";
  ctaPreference: "save" | "share";
  /** Emotional trajectory across scenes — guides LLM to shape the emotional arc */
  emotionalArc: string;
};

// ── Profiles ────────────────────────────────────────────────────

export const CONTENT_TYPE_PROFILES: readonly ContentTypeProfile[] = [
  {
    id: "counter_intuitive",
    label: "反常识",
    emoji: "💡",
    hookStyle: "打破常见认知，提出让观众\"停下来想一想\"的结论。",
    bodyStructure: "旧认知 → 为什么是错的 → 正确做法 → 证据/案例 → CTA",
    exampleHooks: [
      "高血压患者最危险的时间不是晚上，是早上这3件事",
      "糖尿病老人吃水果，99%的人做错了",
      "老人失眠：根源不是失眠，是这个"
    ],
    audienceTarget: "elderly_self",
    ctaPreference: "save",
    emotionalArc: "震惊(原来错了) → 释然(还好现在知道了) → 掌控感(我能做对) → 感恩(谢谢提醒)"
  },
  {
    id: "case_study",
    label: "真实案例",
    emoji: "📖",
    hookStyle: "用真实的人物和经历开头，有细节、有数据、有结果。",
    bodyStructure: "人物介绍 → 遇到的问题 → 采取的行动 → 结果/数据 → 情感收束",
    exampleHooks: [
      "75岁阿姨靠这个方法改善了10年的失眠",
      "隔壁张叔血压高了3年，用了个笨办法，居然稳住了",
      "陪我爸去了趟医院，医生一句话让我后背发凉"
    ],
    audienceTarget: "children_share",
    ctaPreference: "share",
    emotionalArc: "共情(这就是身边人的情况) → 悬念(后来怎么样了) → 释然(原来可以这样) → 温暖(原来没那么难)"
  },
  {
    id: "practical_checklist",
    label: "实用清单",
    emoji: "📋",
    hookStyle: "直接告诉观众\"这几件事你需要知道/做\"，强调可操作性。",
    bodyStructure: "痛点引入 → 清单第1项 → 第2项 → 第3项 → 总结 + CTA",
    exampleHooks: [
      "老人体检必查的5个项目（多数人漏掉）",
      "5分钟颈椎操（坐着就能做）",
      "家里这3个地方最容易跌倒"
    ],
    audienceTarget: "children_share",
    ctaPreference: "save",
    emotionalArc: "困扰(这个问题我也有) → 清晰(原来这样做就行) → 自信(我记住了) → 分享冲动(转给家人)"
  },
  {
    id: "industry_insider",
    label: "行业视角",
    emoji: "🔍",
    hookStyle: "用\"内部人视角\"揭露信息差，让观众觉得获得了别人不知道的信息。",
    bodyStructure: "行业身份亮出 → 揭示信息差 → 具体建议 → 为什么这么做 → CTA",
    exampleHooks: [
      "做了10年大健康HR：这些保健品别买",
      "如何帮父母选靠谱的体检套餐",
      "医院不会主动告诉你：这个检查其实可以不做"
    ],
    audienceTarget: "both",
    ctaPreference: "save",
    emotionalArc: "好奇(行业内部人要说什么) → 惊讶(原来这里面有门道) → 信任(这个人懂行) → 保护欲(得告诉爸妈)"
  },
  {
    id: "emotional_resonance",
    label: "情感共鸣",
    emoji: "💕",
    hookStyle: "展示真实的脆弱和不确定感，让观众感到\"我也是这样\"。",
    bodyStructure: "情感场景 → 内心独白 → 行动尝试 → 小收获 → 温暖CTA",
    exampleHooks: [
      "每次回家都想多待一天，但总是做不到",
      "退休后最怕的不是没钱，是没人说话",
      "楼下王阿姨搬走那天，整栋楼的老人都沉默了"
    ],
    audienceTarget: "children_share",
    ctaPreference: "share",
    emotionalArc: "脆弱(我也有做不好的时候) → 认同(你不是一个人) → 安慰(慢慢来就好) → 连接(我们一起)"
  }
] as const;

// ── Inference ───────────────────────────────────────────────────

const COUNTER_INTUITIVE_PATTERNS = [
  /(做错|错了|别再|千万别|禁忌|不是.*而是|其实不|反而|颠覆|99%|大多数人)/,
  /(真相|误区|以为.*其实|常见错误|最危险的)/
];

const CASE_STUDY_PATTERNS = [
  /(我[妈爸爷奶]|奶奶|爷爷|阿姨|叔叔|邻居|朋友|老人家)/,
  /(真实|亲身|经历|案例|故事|那天|那次|上周|去年)/
];

const PRACTICAL_CHECKLIST_PATTERNS = [
  /(\d+个|几个|必[查做看]|清单|步骤|指南|方法|技巧|诀窍)/,
  /(怎么做|如何|教程|教你|学会|一步|操作)/
];

const INDUSTRY_INSIDER_PATTERNS = [
  /(行业|内部|HR|从业|业内|保健品|体检套餐|信息差)/,
  /(揭秘|不会告诉你|内幕|真实情况|背后的)/
];

const EMOTIONAL_PATTERNS = [
  /(想念|思念|陪伴|回家|温暖|感动|泪|哭|心疼)/,
  /(不舍|遗憾|没办法|无能为力|孤独|牵挂|担心)/
];

const matchCount = (text: string, patterns: RegExp[]): number => {
  return patterns.filter((p) => p.test(text)).length;
};

export const inferContentType = (idea: string): ContentType => {
  const text = idea.toLowerCase();

  const scores: [ContentType, number][] = [
    ["counter_intuitive", matchCount(text, COUNTER_INTUITIVE_PATTERNS)],
    ["case_study", matchCount(text, CASE_STUDY_PATTERNS)],
    ["practical_checklist", matchCount(text, PRACTICAL_CHECKLIST_PATTERNS)],
    ["industry_insider", matchCount(text, INDUSTRY_INSIDER_PATTERNS)],
    ["emotional_resonance", matchCount(text, EMOTIONAL_PATTERNS)]
  ];

  const sorted = [...scores].sort((a, b) => b[1] - a[1]);
  // Default to practical_checklist if no strong signal
  if (sorted[0][1] === 0) return "practical_checklist";
  return sorted[0][0];
};

// ── Profile lookup ──────────────────────────────────────────────

export const getContentTypeProfile = (
  contentType: ContentType
): ContentTypeProfile => {
  return CONTENT_TYPE_PROFILES.find((p) => p.id === contentType) ?? CONTENT_TYPE_PROFILES[2];
};

// ── Prompt guide for LLM injection ─────────────────────────────

export const buildContentTypeGuide = (contentType: ContentType): string => {
  const profile = getContentTypeProfile(contentType);
  return [
    `CONTENT FORMAT: ${profile.label} (${profile.id})`,
    `Hook style: ${profile.hookStyle}`,
    `Body structure: ${profile.bodyStructure}`,
    `Example hooks:`,
    ...profile.exampleHooks.map((h) => `  - "${h}"`),
    `CTA preference: ${profile.ctaPreference === "save" ? "收藏/照着做" : "转给家人/发群里"}`,
    `Target audience: ${profile.audienceTarget === "elderly_self" ? "老人自看" : profile.audienceTarget === "children_share" ? "子女转发" : "双向"}`,
    `Emotional arc (scenes should follow this trajectory): ${profile.emotionalArc}`
  ].join("\n");
};

// ── All profiles for UI ─────────────────────────────────────────

export const getAllContentTypeOptions = (): readonly {
  id: ContentType;
  label: string;
  emoji: string;
}[] => {
  return CONTENT_TYPE_PROFILES.map((p) => ({
    id: p.id,
    label: p.label,
    emoji: p.emoji
  }));
};
