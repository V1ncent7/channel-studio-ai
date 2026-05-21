import type {CtaPalette, CtaStrategySpec} from "../types";

export const RETIREMENT_LIFE_CTA_STRATEGIES: CtaStrategySpec[] = [
  {
    id: "story_swap_v1",
    label: "故事交换",
    audienceCohortId: "new-retiree",
    psychology: "我说完你说，让退休族在评论区接龙",
    template: "[讲完自己的]+[评论区说你的]+[具体问题]",
    example: "我讲完了，你退休那天早上是怎么过的？评论区告诉我",
    badExamples: ["觉得有用就收藏", "转发给有需要的人"]
  },
  {
    id: "peer_forward_v1",
    label: "转给老同事",
    audienceCohortId: "long-retiree",
    psychology: "发给老同事一起聊聊",
    template: "[转发给老同事/老同学群]+[一起看看]+[具体动因]",
    example: "发给咱们老同事群，看看还有谁第一年也这样熬过来的",
    badExamples: ["发给更多人", "分享给家人"]
  },
  {
    id: "child_reach_v1",
    label: "女儿儿子看见",
    audienceCohortId: "caring-child",
    psychology: "让儿女看懂爸妈退休后真实的状态",
    template: "[转给你的儿女]+[让他们看懂]+[爸妈的 X]",
    example: "转给你家儿女，让他们知道爸妈真实的退休日子是什么样的",
    badExamples: ["子女要常回家看看", "希望大家都有孝心"]
  },
  {
    id: "subscribe_continue_v1",
    label: "追更下一集",
    audienceCohortId: "new-retiree",
    psychology: "给观众一个追看的钩子",
    template: "[关注]+[下一期讲]+[具体延续剧情]",
    example: "关注我，下一期讲老伴生病那三天我是怎么熬过来的",
    badExamples: ["关注我学更多", "喜欢请关注"]
  },
  {
    id: "small_action_v1",
    label: "微小尝试",
    audienceCohortId: "new-retiree",
    psychology: "今天就做一件小事",
    template: "[今天下午]+[试一下]+[具体小动作]",
    example: "今天下午就找件你放了 30 年的老物件，拿出来擦一遍",
    badExamples: ["立刻行动", "改变命运"]
  }
];

export const RETIREMENT_LIFE_CTA_PALETTE: CtaPalette = {
  strategies: RETIREMENT_LIFE_CTA_STRATEGIES,
  defaultStrategyId: "story_swap_v1"
};
