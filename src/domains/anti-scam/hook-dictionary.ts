import type {HookDictionary, HookSkeletonSpec} from "../types";

export const ANTI_SCAM_HOOK_DICTIONARY: HookDictionary = {
  timeAnchors: [
    "昨天", "上周", "最近", "前两天", "刚刚", "今早",
    "周末", "中午", "傍晚", "放学路上", "买菜路上"
  ],
  objectAnchors: [
    "电话", "短信", "微信", "公众号", "二维码", "扫码送",
    "免费鸡蛋", "保健品", "养生讲座", "体检", "旅游团",
    "理财", "基金", "投资", "兼职", "退款", "快递",
    "疫苗", "公安局", "社保局", "法院", "通缉令"
  ],
  subjectParts: [],
  subjectStates: [
    "被骗", "上当", "中招", "损失", "划走", "转走",
    "扫一扫", "加一加", "点一下", "交一笔"
  ],
  reversalMarkers: ["原来", "没想到", "居然", "真相是", "其实"],
  cautionMarkers: [
    "千万别", "绝对不", "立刻停", "别扫", "别加", "别点",
    "别接", "警惕", "注意"
  ],
  benefitTerms: [
    "少损失", "守住养老钱", "全家安心", "不再上当",
    "一眼识破", "一招看穿"
  ],
  dailyLifeTerms: [
    "小区", "门口", "菜市场", "药店", "银行", "社区",
    "公园", "广场", "家门口", "小区广告栏"
  ],
  avoidTemplates: [
    "老人傻",
    "爸妈容易被骗",
    "都是被骗的"
  ]
};

export const ANTI_SCAM_HOOK_SKELETONS: HookSkeletonSpec[] = [
  {
    id: "case_reveal_v1",
    label: "真实案例揭秘",
    description: "以一个具体的人、具体的事切入，揭露套路运作",
    template: "[时间/地点]+[具体一件事]+[骗子怎么做到的]",
    example: "上周隔壁小区一位阿姨在菜市场扫码送鸡蛋，半小时后 3000 块被划走",
    avoidPatterns: ["很多人被骗", "一般人都中招"]
  },
  {
    id: "red_flag_v1",
    label: "识别信号",
    description: "直接给出一两个识别骗局的关键信号",
    template: "[遇到这种]+[关键信号]+[就可以判断是骗局]",
    example: "只要对方开口让你加微信再说，基本可以 90% 判断是骗子",
    avoidPatterns: ["一定不会", "绝对识破"]
  },
  {
    id: "insider_reveal_v1",
    label: "圈内人揭秘",
    description: "从从业者或曾经的骗子视角拆解套路",
    template: "[身份]+[我以前参与过]+[这个流程是]+[怎么收割的]",
    example: "做过 2 年养生讲座销售，我告诉你免费讲座 3 天后怎么让老人掏 8 千",
    avoidPatterns: ["据说", "大概", "听说"]
  },
  {
    id: "parent_protect_v1",
    label: "父母守护者",
    description: "直接对子女说这条转给爸妈",
    template: "[家里有]+[具体类型的长辈]+[今天必须转一条]",
    example: "家里有还在做早晨广场舞的爸妈，今天这条必须转一遍",
    avoidPatterns: ["子女要孝顺", "常回家看看"]
  },
  {
    id: "new_trick_alert_v1",
    label: "新套路预警",
    description: "点出一种刚出现的新骗术",
    template: "[最近]+[新出现的]+[骗术名字]+[专攻 X 类人]",
    example: "最近新出现一种'退款高铁票'的骗术，专攻 60 岁以上坐过高铁的人",
    avoidPatterns: ["骇人听闻", "令人震惊"]
  }
];
