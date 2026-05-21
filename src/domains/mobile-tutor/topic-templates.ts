import type {TopicTemplateSpec} from "../types";

export const MOBILE_TUTOR_TOPIC_TEMPLATES: TopicTemplateSpec[] = [
  {
    id: "wechat_video_call",
    label: "微信视频通话",
    headline: "3 步打开视频通话，看孙子再也不用等儿女帮忙。",
    whyItWorks: "高频刚需、情感属性强、子女主动转发的典型代表。",
    riskLevel: "safe",
    contentPresetId: "wechat_basics",
    problemFrame: "想看孙子一眼，却不知道怎么发起视频，只能等儿女回来帮。",
    sceneFormula: [
      "开头：一个真实的想看孙子的场景。",
      "中间：手机屏幕分步演示 3 个点击步骤。",
      "结尾：视频通话接通的那一刻。"
    ],
    shareCue: "结尾鼓励'转给爸妈，教一次就会'。",
    promptTemplate:
      "做一条教长辈用微信视频通话的教学视频。3 步走完，屏幕操作要慢要大。",
    promptChecklist: ["屏幕特写", "步骤高亮", "接通瞬间", "转发 CTA"],
    seedKeywords: ["微信", "视频通话", "视频"]
  },
  {
    id: "payment_qr",
    label: "超市扫码付款",
    headline: "菜市场排队结账这一下，不用再让旁边人帮忙。",
    whyItWorks: "每天都要用、不会就尴尬，实操类内容保存率极高。",
    riskLevel: "safe",
    contentPresetId: "payment_guide",
    problemFrame: "到付款处了，别人都扫完了，自己的付款码还没找到。",
    sceneFormula: [
      "开头：菜市场排队情景。",
      "中间：打开微信/支付宝找到付款码的 2 步。",
      "结尾：成功付款的哔声。"
    ],
    shareCue: "结尾鼓励'转给家里长辈，下次买菜前练一遍'。",
    promptTemplate:
      "做一条教长辈在超市/菜市场用手机付款的教学视频。真实排队场景 + 手机屏幕分步演示。",
    promptChecklist: ["真实场景", "付款码特写", "付款成功提示", "转发 CTA"],
    seedKeywords: ["付款码", "扫码", "微信支付"]
  },
  {
    id: "font_enlarge",
    label: "微信字体放大",
    headline: "这个按钮打开，聊天字一下大一倍。",
    whyItWorks: "改善长辈体验的即时效果型内容，完播率极高。",
    riskLevel: "safe",
    contentPresetId: "elder_mode_tips",
    problemFrame: "看微信消息总眯着眼，字太小一直将就着用。",
    sceneFormula: [
      "开头：长辈眯眼看手机的画面。",
      "中间：微信设置里的字体放大入口。",
      "结尾：放大前后的对比画面。"
    ],
    shareCue: "结尾鼓励'转给家人群，都设一下更舒服'。",
    promptTemplate:
      "做一条教长辈把微信字体改大的教学视频。节奏快，前后对比明显。",
    promptChecklist: ["眯眼特写", "设置入口", "前后对比", "家人群 CTA"],
    seedKeywords: ["字体", "放大", "老年模式"]
  },
  {
    id: "hospital_register",
    label: "医院线上挂号",
    headline: "手机上挂号，省一上午排队。",
    whyItWorks: "医院挂号是长辈频繁痛点，子女远程教困难，视频替代子女讲解。",
    riskLevel: "safe",
    contentPresetId: "health_code_practical",
    problemFrame: "每次去医院挂号都要排一上午队，其实手机上就能先挂好。",
    sceneFormula: [
      "开头：医院大厅排队画面。",
      "中间：手机上找到医院公众号/APP → 选科室 → 选医生 → 付费。",
      "结尾：拿着挂号条直接去诊室。"
    ],
    shareCue: "结尾鼓励'转给爸妈，下次看病前一天晚上就先挂上'。",
    promptTemplate:
      "做一条教长辈在手机上挂号的教学视频。有医院实景开场，有手机操作分步。",
    promptChecklist: ["医院场景", "APP 操作", "挂号成功截图", "转发 CTA"],
    seedKeywords: ["挂号", "医院", "预约"]
  },
  {
    id: "suspicious_link",
    label: "识别不明短信链接",
    headline: "这种短信别点开，点进去就出事。",
    whyItWorks: "安全教育刚需，子女最希望爸妈看。",
    riskLevel: "medium",
    contentPresetId: "scam_avoidance",
    problemFrame: "一天收到好几条带链接的短信，分不清哪个是真、哪个是骗。",
    sceneFormula: [
      "开头：真实出现过的典型诈骗短信样式（非具体品牌）。",
      "中间：拆解 3 个识别信号（陌生号码 / 奖励太大 / 要求紧急操作）。",
      "结尾：遇到就长按删除，拉黑号码。"
    ],
    shareCue: "结尾鼓励'转给爸妈，明天可能就收到'。",
    promptTemplate:
      "做一条教长辈识别诈骗短信的视频。给出 3 个识别信号。不要给出真实的骗子链接或号码。",
    promptChecklist: ["典型样本", "识别信号字幕", "删除操作", "转发 CTA"],
    seedKeywords: ["短信", "诈骗", "识别"]
  },
  {
    id: "ride_hailing",
    label: "手机叫车",
    headline: "下雨天打不到车，手机上按这几步就来一辆。",
    whyItWorks: "现代出行刚需内容，长辈学会后使用频率高。",
    riskLevel: "safe",
    contentPresetId: "health_code_practical",
    problemFrame: "公交不方便、打车又不会用打车软件，出门变得很被动。",
    sceneFormula: [
      "开头：雨中路边等车的画面。",
      "中间：打车软件定位 → 选起终点 → 确认叫车。",
      "结尾：车子到门口接到人。"
    ],
    shareCue: "结尾鼓励'转给爸妈，下次不用硬在路边等车'。",
    promptTemplate:
      "做一条教长辈用手机叫车的教学视频。强调定位准确和上车前对车牌号。",
    promptChecklist: ["真实路边场景", "APP 叫车步骤", "对车牌提示", "转发 CTA"],
    seedKeywords: ["打车", "叫车", "滴滴"]
  }
];

export const MOBILE_TUTOR_DEFAULT_TOPIC_TEMPLATE_ID = "wechat_video_call";
