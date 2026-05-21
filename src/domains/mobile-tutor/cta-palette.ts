import type {CtaPalette, CtaStrategySpec} from "../types";

export const MOBILE_TUTOR_CTA_STRATEGIES: CtaStrategySpec[] = [
  {
    id: "child_forward_v1",
    label: "转给爸妈学一次",
    audienceCohortId: "child-teacher",
    psychology: "儿女转发视频等于讲了一遍",
    template: "[转给爸妈]+[让他们看一遍]+[比你讲好使]",
    example: "转给爸妈，这条视频讲一遍比你教三遍还清楚",
    badExamples: ["分享给更多人", "希望能帮到有需要的"]
  },
  {
    id: "try_together_v1",
    label: "视频通话时一起试",
    audienceCohortId: "child-teacher",
    psychology: "下次跟爸妈视频的时候打开这条视频一起跟做",
    template: "[下次跟爸妈视频]+[打开这条一起跟做]+[一次就会]",
    example: "下次跟爸妈视频时一起打开这条，跟着做一次就会",
    badExamples: ["关注我学更多", "支持一下"]
  },
  {
    id: "self_practice_v1",
    label: "自己今天就练",
    audienceCohortId: "elderly-learner",
    psychology: "趁热打铁今天就练一次，不要等",
    template: "[今天下午]+[找个地方]+[自己练一次]",
    example: "今天下午就找个安静角落，照这视频自己练一次，不会再忘",
    badExamples: ["有空再说", "收藏起来慢慢看"]
  },
  {
    id: "safe_redirect_v1",
    label: "安全提醒",
    audienceCohortId: "elderly-learner",
    psychology: "遇到这种信号就停一停，别自己瞎点",
    template: "[下次遇到]+[这种信号]+[先停]+[问一下子女]",
    example: "下次看到这种短信，先别点，拍个照发给儿女问一下",
    badExamples: ["绝对不会被骗", "100%安全"]
  }
];

export const MOBILE_TUTOR_CTA_PALETTE: CtaPalette = {
  strategies: MOBILE_TUTOR_CTA_STRATEGIES,
  defaultStrategyId: "child_forward_v1"
};
