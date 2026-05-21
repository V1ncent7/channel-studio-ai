import type {CtaPalette, CtaStrategySpec} from "../types";

export const ANTI_SCAM_CTA_STRATEGIES: CtaStrategySpec[] = [
  {
    id: "forward-to-parents_v1",
    label: "转给爸妈",
    audienceCohortId: "vigilant-child",
    psychology: "子女转发给爸妈是最直接的防护动作",
    template: "[转给爸妈]+[下次遇到]+[用得上]",
    example: "转给爸妈，下次小区门口再摆摊送鸡蛋他们就知道该绕开",
    badExamples: ["让更多人知道", "希望能帮到大家"]
  },
  {
    id: "community-group_v1",
    label: "转到小区群",
    audienceCohortId: "vigilant-child",
    psychology: "小区群广播效应最好",
    template: "[转到小区/家人群]+[大家互相提醒]+[具体情境]",
    example: "转到小区群，最近这个套路特别盯咱这个年龄段",
    badExamples: ["分享给需要的人", "大家一起"]
  },
  {
    id: "parent-pause_v1",
    label: "父母对话暂停",
    audienceCohortId: "elderly-target",
    psychology: "不要马上相信、先停一晚上",
    template: "[遇到这种事]+[先停一晚]+[第二天再说]",
    example: "遇到这种事别着急点头，先停一晚，明天跟儿女再聊一遍",
    badExamples: ["绝对不要", "坚决拒绝"]
  },
  {
    id: "hotline_v1",
    label: "拨打 96110",
    audienceCohortId: "vigilant-child",
    psychology: "给出唯一可验证的官方行动",
    template: "[遇到疑似]+[立刻拨 96110]+[反诈中心帮核实]",
    example: "真遇到疑似，立刻拨 96110，反诈中心会帮你核实",
    badExamples: ["找官方渠道", "相信自己判断"]
  },
  {
    id: "save-for-later_v1",
    label: "收藏备用",
    audienceCohortId: "elderly-target",
    psychology: "紧急应对类视频必须能被快速调出",
    template: "[收藏]+[贴冰箱]+[万一遇到打开照做]",
    example: "收藏后截图贴冰箱门，万一遇到，不慌照着做",
    badExamples: ["希望用不上", "赶紧收藏"]
  }
];

export const ANTI_SCAM_CTA_PALETTE: CtaPalette = {
  strategies: ANTI_SCAM_CTA_STRATEGIES,
  defaultStrategyId: "forward-to-parents_v1"
};
