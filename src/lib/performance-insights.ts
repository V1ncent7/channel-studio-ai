/**
 * Performance Insights — data-driven patterns distilled from real WeChat
 * 视频号 channel performance data (2026-04, 11 videos, 3041 total views).
 *
 * These patterns are extracted from the top-performing videos and validated
 * against the bottom performers. Used by:
 *   • hook-variants.ts — to score hook variants
 *   • golden-script-formula.ts — to validate script structure
 *   • iterative-plan-agent.ts — to penalize weak patterns in quality scoring
 *   • content-schedule.ts — to rank topic tiers
 *
 * Data source: out/channel-stats/stats-*.json
 * Analysis    : data_analysis/analysis-report.md
 */

// ── Body-parts + symptoms (high-performing pattern) ─────────────
//
// The top video (467 views, 5 shares) used "膝盖发酸" — a specific
// body part + specific symptom. Generic topics like "睡眠" (74 views,
// 0% completion) perform much worse. Rewarding specificity forces
// the hook to be concrete.
export const BODY_SYMPTOM_TERMS = [
  // Body parts
  "膝盖", "腰", "肩", "颈", "腿", "脚", "手", "眼", "耳", "鼻",
  "肝", "肾", "胃", "肠", "心脏", "血管", "血压", "血糖",
  "骨", "关节", "肌肉", "皮肤", "头发",
  // Common elderly symptoms
  "发酸", "发胀", "发麻", "发冷", "酸痛", "刺痛", "隐痛", "胀痛",
  "乏力", "疲劳", "嘴苦", "嘴干", "口臭", "口苦",
  "失眠", "多梦", "易醒", "便秘", "尿频", "耳鸣",
  "记性差", "忘事", "健忘", "手抖"
];

// ── Age markers (builds trust + filters audience) ───────────────
export const AGE_MARKER_TERMS = [
  "60岁", "50岁", "40岁", "65岁", "70岁",
  "中老年", "老年人", "更年期", "绝经后", "退休后",
  "三高", "高血压", "糖尿病"
];

// ── Counter-intuitive framing (creates curiosity loop) ──────────
//
// Winning pattern: "原来是做错了两件常做的事" — implies reader's
// current behavior is wrong. Very high engagement.
export const COUNTER_INTUITIVE_TERMS = [
  "原来", "居然", "竟然", "没想到", "其实",
  "真相", "误区", "谣言", "骗局", "陷阱",
  "做错了", "搞错了", "弄反了", "反而", "越……越",
  "不是……而是", "不一定", "真没想到"
];

// ── Caution / urgency (loss aversion trigger) ───────────────────
export const CAUTION_TERMS = [
  "别乱", "千万别", "赶紧", "赶快", "立刻",
  "别等", "再不", "已经", "越来越", "最怕",
  "危险", "伤身", "伤肝", "伤肾", "伤胃",
  "毁掉", "害了", "后悔"
];

// ── Specific number patterns (specificity = credibility) ────────
//
// "三个小妙招" / "5种食物" / "3件事" — all outperformed videos
// without specific counts. LLMs often say "一些方法" — penalize
// that and force concrete numbers.
export const SPECIFIC_COUNT_REGEX = /(\d+|[一二三四五六七八九十两])\s*[个件种招样条步法样招]/;

// ── Daily life anchors (relatability) ───────────────────────────
export const DAILY_LIFE_TERMS = [
  "早上", "晨起", "起床", "睡前", "饭后", "空腹",
  "菜市场", "超市", "厨房", "客厅", "阳台",
  "散步", "遛弯", "下棋", "广场舞", "喝茶",
  "买菜", "做饭", "吃饭", "喝水", "煎药",
  "看电视", "手机", "微信", "视频通话",
  "孩子", "孙子", "儿女", "老伴", "家人"
];

// ── Benefit / outcome framing (value proposition) ───────────────
export const BENEFIT_TERMS = [
  // Feeling-based outcomes (high engagement)
  "舒心", "省心", "安心", "放心", "顺心",
  "少遭罪", "不遭罪", "不受罪", "少操心",
  "硬朗", "精神好", "睡得香", "吃得下", "走得稳",
  // Functional outcomes
  "不花钱", "不吃药", "不跑医院", "在家就能",
  "简单", "轻松", "实用", "管用", "有效",
  "方便", "省事"
];

// ── Anti-patterns (penalize) ────────────────────────────────────
//
// Phrases that the LLM overuses but don't match the winning patterns.
export const WEAK_PATTERN_TERMS = [
  "让我们", "接下来", "今天给大家",
  "这个方法", "这种方法", "一些方法",
  "非常重要", "非常有效", "效果很好",
  "众所周知", "大家都知道", "想必大家"
];

// ── Topic category performance tiers (from real data) ───────────
//
// Each tier is a list of keyword sets. A topic containing any keyword
// from a tier inherits that tier's predicted performance weight.
export const TOPIC_TIERS = {
  // S-tier — proven winners in our data + similar high-traffic categories
  S: {
    description: "高播放 + 高完播（平均 400+ 播放，12%+ 完播）",
    keywords: [
      // Bone/calcium/joint — top video (467 views)
      "钙", "钙片", "膝盖", "骨头", "关节", "骨质疏松",
      // Dietary harm — second video (410 views)
      "伤肾", "伤胃", "伤肝", "饮食", "餐桌",
      // Seasonal — "谷雨" (13.96% completion, highest)
      "谷雨", "立夏", "芒种", "夏至", "小满", "惊蛰", "清明", "冬至",
      // Liver health
      "养肝", "护肝", "肝火", "乏力",
    ],
    weight: 1.3
  },
  // A-tier — decent performers (200-350 views)
  A: {
    description: "中等表现（200-350 播放，5-10% 完播）",
    keywords: [
      "散步", "走路", "晨起", "喝水", "早餐",
      "补药", "护脑", "防痴呆", "记忆", "记性"
    ],
    weight: 1.0
  },
  // C-tier — underperformers (below 150 views, >80% skip)
  C: {
    description: "需避免或重构（<150 播放，>80% 跳过率）",
    keywords: [
      "春眠", "花粉过敏", "鼻痒",
      // Too generic "睡眠" alone (without body-part specificity)
    ],
    weight: 0.6
  }
} as const;

export type TopicTier = keyof typeof TOPIC_TIERS;

/**
 * Classify a topic/title string into a predicted performance tier.
 */
export const classifyTopicTier = (text: string): TopicTier => {
  for (const tier of ["S", "A", "C"] as const) {
    const cfg = TOPIC_TIERS[tier];
    if (cfg.keywords.some((k) => text.includes(k))) {
      return tier;
    }
  }
  return "A"; // default to mid-tier
};

// ── Winning title formulas (from data) ──────────────────────────
//
// Each formula is a template abstracted from top-performing titles.
// Used by the title generation prompt to force structural diversity.
export const WINNING_TITLE_FORMULAS = [
  {
    id: "problem-number-benefit",
    pattern: "[身体症状]？[数字][方法]，[情感收益]",
    example: "吃了钙片还总膝盖发酸？三个实用小妙招，身体硬朗少遭罪",
    sourceVideo: "467 播放，5 转发（数据最佳）",
    whenToUse: "身体不适类、饮食健康类"
  },
  {
    id: "counter-intuitive",
    pattern: "[行为]总[症状]？原来是做错了[数字]件事",
    example: "天天散步总膝盖疼？原来是做错了两件常做的事",
    sourceVideo: "310 播放",
    whenToUse: "生活习惯纠正类、运动健身类"
  },
  {
    id: "seasonal-warning",
    pattern: "[节气]时节别乱[动词]，做好这[数字]件事",
    example: "谷雨时节别乱养，做好这三件事整个春天都舒服",
    sourceVideo: "351 播放，13.96% 完播（完播最高）",
    whenToUse: "节气养生、季节性保健"
  },
  {
    id: "dietary-warning",
    pattern: "你家[场景]常吃的[食物]居然[伤害]？看看这[数字]种",
    example: "你家餐桌常吃的菜居然伤肾又伤胃？快看看这5种",
    sourceVideo: "410 播放",
    whenToUse: "饮食安全、食物误区"
  },
  {
    id: "age-gated-advice",
    pattern: "[年龄]后[日常行为]你[做对/错]了吗？[情感描述]",
    example: "60岁后晨起第一杯水你喝对了吗？喝对护肠胃助睡眠",
    sourceVideo: "300 播放",
    whenToUse: "年龄分层建议、日常习惯检视"
  }
] as const;

// ── Measured baselines (update when new data comes in) ──────────
export const CHANNEL_BASELINES = {
  /** As of 2026-04-17: avg views across 11 videos */
  avgViews: 276,
  /** Median views — use for outlier detection */
  medianViews: 300,
  /** Weighted avg completion rate (%) — target >= 10% */
  avgCompletionRate: 6.15,
  /** Weighted avg skip rate (%) — target <= 50% */
  avgSkipRate: 60.00,
  /** Avg watch time in seconds */
  avgWatchTimeSec: 16.2,
  /** Engagement rates — low bars but baseline */
  avgLikeRate: 0.60,
  avgShareRate: 0.54,
  /** Improvement targets derived from analysis */
  targets: {
    completionRate: 20.0,
    skipRate: 45.0,
    avgWatchTimeSec: 30.0
  }
} as const;
