import type {HookDictionary, HookSkeletonSpec} from "../types";

export const RETIREMENT_LIFE_HOOK_DICTIONARY: HookDictionary = {
  timeAnchors: [
    "退休后", "退了以后", "头一个月", "第一年", "一天中",
    "早上", "中午", "傍晚", "晚饭后", "周末",
    "过年", "生日", "纪念日", "孙子放学", "女儿来电"
  ],
  objectAnchors: [
    "广场", "公园", "茶馆", "老干部大学", "菜地", "阳台花",
    "孙子", "孙女", "老伴", "老同事", "老战友", "老同学",
    "旧照片", "老物件", "老日记本", "老录像带", "信", "电话",
    "广场舞", "麻将", "下棋", "钓鱼", "书法", "养花"
  ],
  subjectParts: [],
  subjectStates: [
    "闲", "空", "慌", "失落", "自在", "踏实", "自得",
    "没意思", "没奔头", "有盼头", "有意思"
  ],
  reversalMarkers: ["原来", "没想到", "居然", "反而", "倒是"],
  cautionMarkers: ["别", "千万别", "这样不行", "注意"],
  benefitTerms: [
    "有事做", "不孤单", "踏实", "自在", "有盼头",
    "老两口", "一家人", "老朋友"
  ],
  dailyLifeTerms: [
    "广场", "公园", "社区", "菜市场", "超市", "门口",
    "阳台", "客厅", "厨房", "饭桌", "电话", "视频",
    "孙子", "孙女", "女儿", "儿子", "老伴"
  ],
  avoidTemplates: [
    "人生感悟",
    "励志鸡汤",
    "专家建议",
    "科学研究表明"
  ]
};

export const RETIREMENT_LIFE_HOOK_SKELETONS: HookSkeletonSpec[] = [
  {
    id: "first_day_retire_v1",
    label: "退休第一天具象",
    description: "刚退休那天早上的具体一幕，引出情绪落差",
    template: "[退休第 X 天]+[具体一幕]+[突然意识到]",
    example: "退休第一个礼拜一早上，闹钟没响，我反而坐在床边愣了半小时",
    avoidPatterns: ["人生新篇章", "开启退休生活"]
  },
  {
    id: "couple_moment_v1",
    label: "老两口小片段",
    description: "捕捉退休后老两口之间的一个小瞬间",
    template: "[具体生活场景]+[老伴一句话/动作]+[突然觉得...]",
    example: "昨晚饭后老伴说'明天咱去菜市场走两圈吧'，我一下子眼眶热了",
    avoidPatterns: ["相濡以沫", "白头偕老"]
  },
  {
    id: "grandchild_scene_v1",
    label: "爷孙日常具象",
    description: "一个爷奶与孙辈的具体互动，戳到退休族的情感开关",
    template: "[具体场景]+[孙子/孙女一句话或动作]+[那一刻]",
    example: "孙子写作业突然抬头说'爷爷你别走开'，我把计划好的广场舞推了",
    avoidPatterns: ["隔代亲", "天伦之乐"]
  },
  {
    id: "retired_problem_v1",
    label: "退休失落反转",
    description: "先承认退休后的失落，再给出具体小方法",
    template: "[承认一种失落感]+[试了一件小事]+[状态回来了]",
    example: "退休头三个月我真有点慌，后来我每周三固定去老同事家打一下午麻将",
    avoidPatterns: ["调整心态", "重新出发"]
  },
  {
    id: "old_object_v1",
    label: "老物件怀旧",
    description: "一件具体老物件勾出一段故事",
    template: "[从抽屉/柜子翻出]+[具体老物件]+[想起当年]",
    example: "抽屉最底翻出老厂发的搪瓷缸，上面还有'1987先进工作者'的字",
    avoidPatterns: ["岁月如歌", "时光荏苒"]
  }
];
