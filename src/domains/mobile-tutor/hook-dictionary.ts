import type {HookDictionary, HookSkeletonSpec} from "../types";

export const MOBILE_TUTOR_HOOK_DICTIONARY: HookDictionary = {
  timeAnchors: [
    "今天", "明天", "这两天", "过年", "看病", "买菜", "交水电费",
    "去银行", "回老家", "孙子开学"
  ],
  objectAnchors: [
    "手机", "微信", "支付宝", "银行卡", "二维码", "付款码",
    "视频通话", "语音消息", "朋友圈", "公众号", "小程序",
    "红包", "健康码", "挂号", "打车", "外卖", "滴滴",
    "字体", "放大", "老年模式", "屏幕", "摄像头", "充电线"
  ],
  subjectParts: [],
  subjectStates: [
    "点不开", "找不到", "卡住", "忘密码", "按错", "看不清",
    "听不清", "打不开", "发不出", "连不上", "转不了账"
  ],
  reversalMarkers: ["原来", "没想到", "居然", "以为", "一直"],
  cautionMarkers: ["别乱点", "千万别", "小心", "注意"],
  benefitTerms: [
    "一次学会", "一分钟", "不用再问", "自己能搞", "更方便",
    "省一趟", "省一次排队"
  ],
  dailyLifeTerms: [
    "微信", "支付宝", "视频", "电话", "短信", "验证码",
    "充电", "开机", "关机", "连 WiFi", "数据", "流量"
  ],
  avoidTemplates: [
    "科技改变生活",
    "手机功能强大",
    "智能新体验"
  ]
};

export const MOBILE_TUTOR_HOOK_SKELETONS: HookSkeletonSpec[] = [
  {
    id: "scenario_stuck_v1",
    label: "具体卡点场景",
    description: "点出一个长辈真实卡住的具体步骤",
    template: "[具体生活场景]+[卡在哪一步]+[一招搞定]",
    example: "医院挂号机前排着队，到你这里二维码打不开？2 步就好",
    avoidPatterns: ["智能时代", "科技改变生活"]
  },
  {
    id: "replace_errand_v1",
    label: "省一趟行程",
    description: "承诺用手机代替一次实际奔波",
    template: "[原本要跑一趟]+[手机上这样做]+[就省了]",
    example: "原本要去银行排一上午队，手机上按这 3 步钱就到账",
    avoidPatterns: ["一键操作", "简单易用"]
  },
  {
    id: "child_cant_explain_v1",
    label: "子女讲不清",
    description: "从子女视角切入，把重复讲不通的那一步讲清",
    template: "[子女反复教]+[还是不会]+[今天这条讲完就会]",
    example: "我妈学了 3 遍支付宝付款还是记不住，这条视频专门讲这一步",
    avoidPatterns: ["轻松掌握", "再也不用发愁"]
  },
  {
    id: "elder_mode_reveal_v1",
    label: "老年模式揭秘",
    description: "告诉长辈一个藏起来的老年友好功能",
    template: "[手机上藏着]+[老年专用功能]+[打开就能用]",
    example: "手机里藏着一个按钮，打开之后字一下变大一半",
    avoidPatterns: ["超好用", "不可思议"]
  },
  {
    id: "risk_avoid_v1",
    label: "防误触警告",
    description: "点出一个常被误点的入口和危险后果",
    template: "[这个地方]+[长辈最容易误点]+[点了之后 X]+[学会绕开]",
    example: "微信这个地方长辈最容易误点，点下去钱就可能划走，看好怎么绕开",
    avoidPatterns: ["一定要小心", "千万注意"]
  }
];
