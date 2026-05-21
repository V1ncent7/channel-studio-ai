import type {HookDictionary, HookSkeletonSpec} from "../types";

export const FAMILY_COOKING_HOOK_DICTIONARY: HookDictionary = {
  timeAnchors: [
    "早饭", "午饭", "晚饭", "饭点", "周末", "周日", "下班回家",
    "立春", "谷雨", "立夏", "立秋", "立冬", "中秋", "端午", "春节",
    "月初", "月底", "发工资第二天", "过年前", "换季"
  ],
  objectAnchors: [
    "菜", "米", "面", "油", "盐", "酱油", "醋", "味精",
    "一锅", "一盘", "一碗", "蒸锅", "砂锅", "铁锅", "煎锅",
    "菜市场", "超市", "冰箱", "冻鱼", "猪肉", "牛肉", "鸡蛋",
    "豆腐", "茄子", "番茄", "黄瓜", "土豆", "白菜", "空心菜"
  ],
  subjectParts: [
    // No body parts — cooking domain steers clear of health framing
  ],
  subjectStates: [
    "新鲜", "不新鲜", "嫩", "老", "咸", "淡", "香", "腥",
    "烂", "脆", "柴", "干", "糊", "夹生"
  ],
  reversalMarkers: ["原来", "居然", "没想到", "竟然", "其实是", "一直错"],
  cautionMarkers: ["别买", "别选", "别乱放", "千万别", "避雷", "注意"],
  benefitTerms: [
    "省时", "省钱", "省油", "不糊锅", "不柴", "更嫩", "更香",
    "做一次吃两天", "10分钟搞定", "一锅出"
  ],
  dailyLifeTerms: [
    "菜市场", "超市", "冰箱", "厨房", "灶台", "案板", "菜刀",
    "做饭", "吃饭", "做菜", "炒菜", "炖菜", "蒸菜", "凉拌",
    "买菜", "洗菜", "切菜", "打包", "剩饭", "剩菜", "便当"
  ],
  avoidTemplates: [
    "XX的功效",
    "营养专家说",
    "这样吃最健康",
    "吃X防Y"
  ]
};

export const FAMILY_COOKING_HOOK_SKELETONS: HookSkeletonSpec[] = [
  {
    id: "market_scene_v1",
    label: "菜市场具象场景",
    description: "从买菜现场切入，给出一个即时可用的判断标准",
    template: "[菜市场/超市具体场景]+[常见错误选法]+[一招判断]",
    example: "菜市场的茄子别挑亮的，这种长斑的才是本地现摘？",
    avoidPatterns: ["营养专家说", "这样吃最健康"]
  },
  {
    id: "kitchen_mistake_v1",
    label: "厨房翻车反转",
    description: "点出一个大家都在犯的厨房小错误，紧接着给正解",
    template: "[日常做菜步骤]+[一直做错]+[正确做法只差一步]",
    example: "炒菜前锅里少放这一步，菜全糊在锅底？",
    avoidPatterns: ["一般来说", "大家都知道"]
  },
  {
    id: "one_pot_v1",
    label: "一锅出效率流",
    description: "承诺用一个锅一顿时间做完一桌菜",
    template: "[时间锚]+[一锅]+[菜数]+[一顿解决]",
    example: "下班回家20分钟，一口砂锅搞定3菜1汤",
    avoidPatterns: ["精心烹饪", "慢工出细活"]
  },
  {
    id: "seasonal_market_v1",
    label: "时令菜单清单",
    description: "结合当前节气推荐本周必买的3-5种菜",
    template: "[节气]+[菜市场最划算的]+[几样菜]+[照着买]",
    example: "立夏这一周，菜市场这5样最划算，别错过",
    avoidPatterns: ["季节性饮食很重要"]
  },
  {
    id: "leftover_rescue_v1",
    label: "剩菜改造反差",
    description: "昨晚的剩菜今天怎么换个样子吃",
    template: "[昨晚的剩菜]+[加一样东西]+[今天变成新菜]",
    example: "昨晚剩的白菜帮子，今早加个鸡蛋就是一顿新早饭",
    avoidPatterns: ["健康饮食", "营养均衡"]
  }
];
