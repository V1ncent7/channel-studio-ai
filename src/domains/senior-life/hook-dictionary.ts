import type {HookDictionary, HookSkeletonSpec} from "../types";

/**
 * Domain keyword dictionary for the senior-life vertical.
 *
 * Moved out of src/lib/hook-variants.ts — the generic hook scorer no
 * longer hardcodes these. Callers pass the domain's dictionary in via
 * the DomainProfile so other verticals can supply their own vocabulary
 * without touching scoring logic.
 *
 * Compliance note: body parts that trigger platform medical gating
 * (肝 / 肾 / 胃 / 血 / 脑) have been pulled OUT of subjectParts here.
 * The pre-repositioning version scored them as winning signals, but they
 * concurrently trigger WeChat 视频号 medical-credential review. We keep
 * them off the hook surface and surface them only as compliance triggers
 * in the compliance profile.
 */
export const SENIOR_LIFE_HOOK_DICTIONARY: HookDictionary = {
  timeAnchors: [
    "谷雨", "立春", "立夏", "立秋", "立冬", "清明", "端午", "中秋",
    "重阳", "冬至", "春分", "秋分", "惊蛰", "雨水", "小满", "芒种",
    "夏至", "处暑", "白露", "寒露", "霜降", "小雪", "大雪", "小寒",
    "大寒", "小暑", "大暑",
    "早起", "晨起", "饭后", "睡前", "午后", "傍晚", "60岁后", "退休后"
  ],
  objectAnchors: [
    "菜", "汤", "水", "茶", "面条", "米饭", "粥", "饺子", "包子",
    "馒头", "餐桌", "厨房", "菜市场", "药盒", "水杯", "钙片", "枕头",
    "被子", "拖鞋", "老伴", "老伙计", "老姐妹", "孙子", "孙女"
  ],
  subjectParts: [
    // Kept: limbs + joints + neutral body parts (low regulatory sensitivity)
    "膝盖", "腰", "腿", "脚", "手", "颈", "背", "眼", "耳", "牙齿",
    "头", "骨", "肠"
    // Removed on purpose: "肝", "肾", "胃", "血", "脑" — these co-occur
    // with WeChat medical-gating. See compliance-profile.ts.
  ],
  subjectStates: [
    "酸", "麻", "疼", "痛", "胀", "累", "紧", "僵", "凉", "发酸",
    "发麻", "发紧", "发胀", "没劲", "使不上力", "打不直"
  ],
  reversalMarkers: ["原来", "居然", "没想到", "意外", "竟然", "其实是"],
  cautionMarkers: ["别乱", "别再", "小心", "千万别", "注意", "避开"],
  benefitTerms: [
    "省心", "省事", "放心", "安心", "少跑", "更方便", "少遭罪",
    "舒服", "舒心", "利索", "硬朗", "有劲", "精神好"
  ],
  dailyLifeTerms: [
    "手机", "家人", "客厅", "厨房", "提醒", "视频通话", "来电",
    "挂号", "药盒", "社区", "公园", "踏青", "散步", "喝茶", "早起",
    "晚饭", "菊花", "艾草", "买菜", "做饭", "吃饭", "喝水", "走路",
    "睡觉"
  ],
  avoidTemplates: [
    "春天...？3招...",
    "总...？...轻松解决",
    "一般来说",
    "很多人以为",
    "大家都知道"
  ]
};

/**
 * Hook skeleton variants — moved from src/lib/hook-variants.ts HOOK_VARIANTS.
 * Each skeleton is a sentence template the LLM is steered toward. The
 * `avoidPatterns` encode failure modes observed in Phase 1 attribution.
 */
export const SENIOR_LIFE_HOOK_SKELETONS: HookSkeletonSpec[] = [
  {
    id: "first_person_concrete_v1",
    label: "第一人称具象反差",
    description: "用具体生活瞬间引发共鸣，然后给出反差/痛点",
    template: "[具体时间/场景]+[熟悉行为]+[意外后果？]",
    example: "早上吃完钙片去买菜，走两步就膝盖发酸？",
    avoidPatterns: ["春天...？3招...", "总...？...轻松解决"]
  },
  {
    id: "counterintuitive_warning_v1",
    label: "反直觉警告 + 直接质询",
    description: "指向一个看似正常实则有害的行为，直接质问观众",
    template: "[反直觉判断]+[快看你有没有做]",
    example: "这5种菜老人要少吃，快看看你家有吗？",
    avoidPatterns: ["一般来说", "很多人以为"]
  },
  {
    id: "seasonal_urgency_v1",
    label: "节气/时令紧迫感 + 具象承诺",
    description: "结合当前节气，给出做/不做某几件事的明确对比",
    template: "[节气]+[别乱做]+[做这几件事就会]+[具象结果]",
    example: "谷雨时节别乱养，做好三件事整个春天都舒服",
    avoidPatterns: ["季节性养生很重要"]
  },
  {
    id: "number_shock_v1",
    label: "数字震撼 + 身份定向",
    description: "用一个具体数字点出风险规模或群体，迅速锁定注意力",
    template: "[具体数字]+[群体/人群]+[正在经历/忽视的事]+[请注意]",
    example: "60岁后每3个人里就有1个走两步就膝盖酸",
    avoidPatterns: ["很多人", "大家都", "据说", "大概"]
  },
  {
    id: "regret_reversal_v1",
    label: "后悔反转 + 过来人口吻",
    description: "以过来人的悔悟视角开场，制造情感代入感",
    template: "[早知道]+[就不会]+[具体错误行为]+[现在...]",
    example: "早知道这3件事，我就不会让我妈蹲着洗菜了",
    avoidPatterns: ["首先", "其次", "然后"]
  },
  {
    id: "insider_reveal_v1",
    label: "行业内部人揭秘",
    description: "以从业者或家属身份揭露一条外人不知道的实操信息差",
    template: "[从业/身份]+[一句揭露]+[具体建议钩子]",
    example: "做了10年大健康HR，我从不让我妈买这类保健品",
    avoidPatterns: ["一般来说", "理论上", "大家都知道"]
  }
];
