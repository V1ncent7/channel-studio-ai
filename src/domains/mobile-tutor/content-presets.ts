import type {ContentPresetSpec} from "../types";

export const MOBILE_TUTOR_CONTENT_PRESETS: ContentPresetSpec[] = [
  {
    id: "wechat_basics",
    label: "微信基础教学",
    description: "加好友、发消息、视频通话、红包、朋友圈",
    planningGuide:
      "Each clip teaches ONE WeChat action. Open with a real scenario that creates the need (孙子想视频). Walk through 2-3 taps max. End with the exact outcome to expect.",
    visualGuide:
      "Phone screen recorded or mirrored, with yellow circles around the exact button to tap. Include a hand for physical reference.",
    recommendedTopics: [
      "添加孙子为好友", "视频通话怎么按", "发送语音消息", "朋友圈点赞",
      "收发微信红包", "文字变大"
    ]
  },
  {
    id: "payment_guide",
    label: "手机支付教学",
    description: "付款码、扫码付款、转账、绑定银行卡",
    planningGuide:
      "Use a real errand context (买菜 / 付水电费). Highlight the security steps (不要把二维码给别人看). Never show a real QR code or account number.",
    visualGuide:
      "Payment app UI with obviously redacted numbers. Hand holding phone over a cashier display.",
    recommendedTopics: [
      "超市扫码付款", "给子女转账", "绑定自己的银行卡", "查询最近消费",
      "开通免密支付（要不要开）"
    ]
  },
  {
    id: "health_code_practical",
    label: "出行/健康码/挂号",
    description: "医院挂号、出行码、地铁公交、打车",
    planningGuide:
      "Each video starts at the real pain point (到了医院挂号机前打不开). Walk through exactly the steps needed. Close with the completed action (挂号成功 / 车子接到).",
    visualGuide:
      "A mix of real environment shots (hospital lobby, station) and phone screen close-ups.",
    recommendedTopics: [
      "医院线上挂号", "查化验单", "出行行程码", "打车软件怎么叫车",
      "公交老年卡绑定"
    ]
  },
  {
    id: "elder_mode_tips",
    label: "老年模式与辅助",
    description: "放大字体、语音输入、简易模式、关闭广告弹窗",
    planningGuide:
      "Zero in on ONE accessibility feature per video. Show before/after clearly (tiny font → large font). No marketing language.",
    visualGuide:
      "Side-by-side screen shots of before and after setting change.",
    recommendedTopics: [
      "微信字体放大", "开启关怀模式", "语音输入", "关闭应用内广告",
      "抖音极速版 vs 普通版怎么选"
    ]
  },
  {
    id: "scam_avoidance",
    label: "防误操作",
    description: "拒绝不明链接、误触扣费、弹窗广告识别",
    planningGuide:
      "Show the dangerous pattern (a fake SMS / pop-up ad / voice call) AS RECOGNISABLE. Then show the safe response. Never show real malicious links.",
    visualGuide:
      "Mock-up of suspicious interface with obvious red-flag callouts. Never real third-party branding.",
    recommendedTopics: [
      "识别不明短信链接", "弹窗广告怎么关", "陌生人视频通话该不该接",
      "APP 请求权限怎么看", "儿孙转账请求核对"
    ]
  }
];

export const MOBILE_TUTOR_DEFAULT_CONTENT_PRESET_ID = "wechat_basics";
