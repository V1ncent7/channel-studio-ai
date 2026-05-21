import type {ContentPresetSpec} from "../types";

export const ANTI_SCAM_CONTENT_PRESETS: ContentPresetSpec[] = [
  {
    id: "case_breakdown",
    label: "真实案例拆解",
    description: "近期发生的一起典型老年人受骗案例，拆解流程与识别点",
    planningGuide:
      "Open with WHEN + WHERE + WHAT (no real names or bank brands). Walk through the scam's 3 moves. End with 1 actionable way the target could have caught it in the first move.",
    visualGuide:
      "Text-overlay news style on plain backgrounds. Reconstruction silhouettes rather than real photos.",
    recommendedTopics: [
      "扫码送鸡蛋", "假冒公安", "免费体检", "退款骗局", "冒充孩子来电"
    ]
  },
  {
    id: "scam_pattern_playbook",
    label: "骗术结构拆解",
    description: "用几种常见骗术的共性结构帮观众一眼识别",
    planningGuide:
      "Introduce the 3-part scam skeleton: 铺垫 → 建立信任 → 要求转账 / 扫码. Show how different-looking scams share this shape. Give ONE red flag per stage.",
    visualGuide:
      "Diagram-style explainer with 3 boxes, filled in with different scam variants.",
    recommendedTopics: [
      "养生讲座的共通套路", "投资理财群的共通信号", "退款诈骗的共同话术"
    ]
  },
  {
    id: "insider_confession",
    label: "圈内人自述",
    description: "以曾经的从业者视角拆解行业如何盯上老年人",
    planningGuide:
      "Establish credibility in 1 sentence (what you did, how long, why you stopped). Then pick ONE move from the playbook. Do not glamorise — the tone should be regretful, not boastful.",
    visualGuide:
      "Quiet home interview setting. Subject in medium shot talking directly to camera.",
    recommendedTopics: [
      "做过养生讲座销售的那 2 年", "曾经帮骗子打过电话那半年", "保健品柜台 3 年学到的"
    ]
  },
  {
    id: "family_dialogue",
    label: "家庭对话剧本",
    description: "演一段父母和子女的真实对话，示范怎么不伤面子地劝",
    planningGuide:
      "Script a 60-90s dialogue. Start with the parent excited about a 'free benefit'. Show the child asking 3 specific questions instead of lecturing. End with the parent agreeing to pause.",
    visualGuide:
      "Two-person home setting. Both characters visible; avoid aggressive cross-cutting.",
    recommendedTopics: [
      "爸妈要去听讲座", "妈妈要给孩子转账救急", "爸爸想投资陌生基金", "外孙突然电话借钱"
    ]
  },
  {
    id: "hotline_and_actions",
    label: "紧急处置指引",
    description: "遇到怀疑被骗的 5 分钟内应该做的几步",
    planningGuide:
      "Assume the viewer is panicking. List actions 1-2-3-4 in hard order. Reference official hotlines (96110 / 110). No graphics of real banks or police.",
    visualGuide:
      "Clean instruction card style. Each step = one text slide.",
    recommendedTopics: [
      "刚扫了码怎么办", "刚转了账怎么办", "刚加了陌生微信怎么办", "刚接了假公安电话怎么办"
    ]
  }
];

export const ANTI_SCAM_DEFAULT_CONTENT_PRESET_ID = "case_breakdown";
