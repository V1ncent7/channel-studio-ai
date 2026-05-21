import type {CtaPalette, CtaStrategySpec} from "../types";

export const FAMILY_COOKING_CTA_STRATEGIES: CtaStrategySpec[] = [
  {
    id: "tonight_try_v1",
    label: "今晚就做",
    audienceCohortId: "home-cook",
    psychology: "立刻行动、当天就能复现",
    template: "[具体菜名]+[今晚就做]+[需要的一样关键食材]",
    example: "今晚就做这碗番茄牛腩面，家里只要有一颗好番茄就行",
    badExamples: ["觉得有用就收藏", "快转发给家人", "希望对大家有帮助"]
  },
  {
    id: "family_group_forward_v1",
    label: "家人群转发",
    audienceCohortId: "household-helper",
    psychology: "转到家人群，下一顿就有话题",
    template: "[发到家人群]+[大家一起投票]+[下一顿就做]",
    example: "发家人群问一句：明天晚饭要不要来一锅？",
    badExamples: ["随便看看", "有空再说"]
  },
  {
    id: "market_cheatsheet_v1",
    label: "菜市场速查",
    audienceCohortId: "home-cook",
    psychology: "截图带去菜市场直接比对",
    template: "[截图保存]+[下次去菜市场]+[直接对照挑]",
    example: "截图保存，下次去菜市场直接拿出来比一比",
    badExamples: ["收藏起来慢慢看", "学到了"]
  },
  {
    id: "recipe_vote_v1",
    label: "评论点菜",
    audienceCohortId: "home-cook",
    psychology: "让观众点下一期想看的菜",
    template: "[评论区点菜]+[下一期做哪道]+[让你家人投个票]",
    example: "评论区告诉我你家下顿想吃哪道，我做给你看",
    badExamples: ["喜欢请关注", "期待下期"]
  },
  {
    id: "fridge_check_v1",
    label: "冰箱对照清单",
    audienceCohortId: "home-cook",
    psychology: "打开冰箱对一遍，剩什么做什么",
    template: "[打开冰箱]+[对一下]+[剩 X 就做 Y]",
    example: "打开冰箱对一眼，剩半颗白菜就能做这道",
    badExamples: ["大家一起", "希望能帮到"]
  }
];

export const FAMILY_COOKING_CTA_PALETTE: CtaPalette = {
  strategies: FAMILY_COOKING_CTA_STRATEGIES,
  defaultStrategyId: "tonight_try_v1"
};
