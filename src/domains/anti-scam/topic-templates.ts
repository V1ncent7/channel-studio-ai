import type {TopicTemplateSpec} from "../types";

export const ANTI_SCAM_TOPIC_TEMPLATES: TopicTemplateSpec[] = [
  {
    id: "qr_scam_breakdown",
    label: "扫码送礼骗局拆解",
    headline: "小区门口'扫码送鸡蛋'这一招，3 个小时能让老人损失几万。",
    whyItWorks: "扫码送礼是高频线下骗术，子女转发率极高。",
    riskLevel: "medium",
    contentPresetId: "case_breakdown",
    problemFrame: "小区门口常有人免费送鸡蛋、水杯让老人扫码，看似小便宜实则大坑。",
    sceneFormula: [
      "开头：小区门口摆摊扫码场景。",
      "中间：拆解 3 步套路 —— 扫码加群 → 做任务拉人 → 最终转账。",
      "结尾：给出一个识别信号（只要让加群就不扫）。"
    ],
    shareCue: "结尾鼓励'转给小区群，大家互相提醒'。",
    promptTemplate:
      "做一条拆解扫码送礼骗局的反诈视频。不点名具体品牌和真人，只讲共性套路。",
    promptChecklist: ["摆摊镜头", "拆解三步", "识别信号字幕", "社区 CTA"],
    seedKeywords: ["扫码", "免费送", "小区"]
  },
  {
    id: "fake_police_call",
    label: "假冒公安电话",
    headline: "说你涉嫌洗钱？接到这种电话先挂，再打 96110。",
    whyItWorks: "假冒公检法是老年人被骗的头号类型，反诈中心明确引导内容。",
    riskLevel: "medium",
    contentPresetId: "hotline_and_actions",
    problemFrame: "陌生电话说'你涉嫌洗钱/逃税'，让配合调查转账到安全账户。",
    sceneFormula: [
      "开头：电话响起、屏幕显示陌生号码。",
      "中间：识别 3 个信号 —— 陌生号码 + 涉及刑事案件 + 要求转账。",
      "结尾：提示 96110 反诈专线。"
    ],
    shareCue: "结尾鼓励'转给爸妈手机贴在冰箱上'。",
    promptTemplate:
      "做一条防范假冒公检法电话的反诈视频。不虚构警徽 / 国徽 / 官方印章。",
    promptChecklist: ["电话场景", "三个信号", "96110 标识", "家人群 CTA"],
    seedKeywords: ["假冒公安", "电话", "反诈"]
  },
  {
    id: "free_health_lecture",
    label: "免费养生讲座套路",
    headline: "三天免费讲座之后的那顿饭，才是收割开始。",
    whyItWorks: "养生讲座套路对目标账号天然贴合，从业者揭秘类内容完播率极高。",
    riskLevel: "medium",
    contentPresetId: "insider_confession",
    problemFrame: "\"免费讲座+免费餐\"看似是社区福利，实则是设计好的销售漏斗。",
    sceneFormula: [
      "开头：叙述者交代身份（曾从业 X 年）。",
      "中间：拆解 3 天讲座的销售设计 —— 登记 → 建立权威 → 最终推销。",
      "结尾：给出一个识别信号（免费三天必出售主张）。"
    ],
    shareCue: "结尾鼓励'爸妈想去听之前，先把这条转过去'。",
    promptTemplate:
      "做一条揭秘免费养生讲座销售套路的视频，第一人称从业者视角。不点名品牌。",
    promptChecklist: ["从业者交代", "销售漏斗图", "识别信号", "家人 CTA"],
    seedKeywords: ["免费讲座", "保健品", "养生"]
  },
  {
    id: "family_conversation",
    label: "劝爸妈对话剧本",
    headline: "别跟爸妈讲道理，问这 3 个问题比讲 30 分钟管用。",
    whyItWorks: "方法论类反诈内容，子女最需要，转发率极高。",
    riskLevel: "safe",
    contentPresetId: "family_dialogue",
    problemFrame: "每次跟爸妈说'这是骗子'，他们反而觉得儿女多管闲事。",
    sceneFormula: [
      "开头：一个典型对话失败现场。",
      "中间：示范 3 个问题怎么问（具体金额 / 对方身份 / 是否可以缓一天）。",
      "结尾：父母主动暂停的那个瞬间。"
    ],
    shareCue: "结尾鼓励'转给家人群，下次爸妈兴奋时用得上'。",
    promptTemplate:
      "做一条教子女如何劝父母的反诈对话视频。给出 3 个具体问题。",
    promptChecklist: ["失败对话", "3 个问题字幕", "转折镜头", "家人群 CTA"],
    seedKeywords: ["劝爸妈", "反诈沟通", "家人"]
  },
  {
    id: "just-fell-scam",
    label: "刚上当的紧急处置",
    headline: "刚扫了码 / 刚转了账？这 5 分钟决定能不能挽回。",
    whyItWorks: "应急类内容天然高价值，被转发保存的比例极高。",
    riskLevel: "safe",
    contentPresetId: "hotline_and_actions",
    problemFrame: "发现自己可能上当了，一下子慌了不知道先做什么。",
    sceneFormula: [
      "开头：快节奏强调时间紧迫。",
      "中间：4 步硬顺序 —— 立即断支付 → 留证据 → 拨 96110 → 拨 110 / 就近派出所。",
      "结尾：每一步对应一张字卡。"
    ],
    shareCue: "结尾鼓励'收藏，遇到了立刻打开照做'。",
    promptTemplate:
      "做一条发现被骗后 5 分钟内的紧急处置视频。硬顺序 4 步。不推销具体 APP。",
    promptChecklist: ["时间感", "4 步硬字卡", "96110 / 110", "收藏 CTA"],
    seedKeywords: ["刚被骗", "紧急", "96110"]
  },
  {
    id: "common-scam-skeleton",
    label: "骗术共同骨架",
    headline: "看着不一样的 5 个骗局，其实是一个模板做出来的。",
    whyItWorks: "拔高一层的拆解，观众学会后可以识别新骗局。",
    riskLevel: "safe",
    contentPresetId: "scam_pattern_playbook",
    problemFrame: "天天听说新骗局，其实只要看懂一个套路模板，绝大多数新骗局都不攻自破。",
    sceneFormula: [
      "开头：列出 3-5 个看似不同的骗局名字。",
      "中间：画出它们共同的 3 步骨架。",
      "结尾：点出 1 个最稳的识别信号。"
    ],
    shareCue: "结尾鼓励'转给爸妈当'反诈模板'用'。",
    promptTemplate:
      "做一条提炼骗局共同模板的反诈视频。用 3 步骨架贯穿多个骗局。",
    promptChecklist: ["多案例开头", "三步骨架图", "识别信号", "模板 CTA"],
    seedKeywords: ["套路", "骨架", "识别"]
  }
];

export const ANTI_SCAM_DEFAULT_TOPIC_TEMPLATE_ID = "qr_scam_breakdown";
