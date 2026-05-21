import type {TopicTemplateSpec} from "../types";

export const RETIREMENT_LIFE_TOPIC_TEMPLATES: TopicTemplateSpec[] = [
  {
    id: "retire_first_morning",
    label: "退休第一天早上",
    headline: "第一天没闹钟响起来那一刻，比想象中难。",
    whyItWorks: "这是所有退休者的共同切面，情感共鸣极强，评论区自然成为故事接龙。",
    riskLevel: "safe",
    contentPresetId: "first_year_retiree",
    problemFrame: "退休前很期待，真退了发现人有点慌，不知道手该往哪放。",
    sceneFormula: [
      "开头一个具体镜头：闹钟、日历、办公桌上已经收走的名牌。",
      "中段讲那一天做了什么，讲细节。",
      "结尾给一个微小的\"我找到自己的节奏\"的行动。"
    ],
    shareCue: "结尾鼓励\"评论区说说你退休第一天是怎么过的\"。",
    promptTemplate:
      "做一条关于退休第一天的真实生活感短视频。不讲人生感悟，只讲具体的一天。最后给出一个作者自己的微小仪式或习惯。",
    promptChecklist: ["具体早晨镜头", "一个标志性物件", "无口号", "微小行动收束", "评论 CTA"],
    seedKeywords: ["退休", "第一天", "节奏"]
  },
  {
    id: "couple_after_work",
    label: "退休老两口",
    headline: "退休以后才真正把日子过在一起。",
    whyItWorks: "中年子女会转发给爸妈，同龄人会在评论里补自己的故事，互动双重叠加。",
    riskLevel: "safe",
    contentPresetId: "couple_daily",
    problemFrame: "退休之前两个人各自忙，真正面对面过日子是这几年才开始。",
    sceneFormula: [
      "一个具体吃饭/散步/睡前小场景。",
      "一句对话或一个小动作。",
      "隐含的情感不说破。"
    ],
    shareCue: "结尾鼓励\"点进关注追更，下次讲老两口吵架那天\"。",
    promptTemplate:
      "做一条退休夫妻日常短视频。选一个极具体的 30 秒生活片段。避免煽情叙事。",
    promptChecklist: ["双人远景或背影", "对白极简", "无煽情配乐", "追更 CTA"],
    seedKeywords: ["老两口", "退休夫妻", "日常"]
  },
  {
    id: "grandparent_moment",
    label: "爷奶带孙辈",
    headline: "第一次把孙辈从学校接回家的路上。",
    whyItWorks: "爷奶带娃是退休人群的高发场景，情感浓度和社交属性极强。",
    riskLevel: "safe",
    contentPresetId: "grandparenting",
    problemFrame: "退休以后才真正有时间陪孙子，但教育理念和自己当年已经不一样了。",
    sceneFormula: [
      "开头是一个具体的爷孙互动画面。",
      "讲一件发生的小事（孙子说了什么、做了什么）。",
      "不讲道理，只讲感受。"
    ],
    shareCue: "结尾鼓励\"评论区聊聊你家孙辈最近让你惊讶的一句话\"。",
    promptTemplate:
      "做一条爷爷奶奶带孙辈的日常短视频。避免育儿说教，讲一个具体互动瞬间。",
    promptChecklist: ["爷孙互动", "孙辈视角", "无教育论调", "评论 CTA"],
    seedKeywords: ["带孙子", "爷爷奶奶", "隔代"]
  },
  {
    id: "rebuild_routine",
    label: "重建退休节奏",
    headline: "退休后靠这一件小事，把一天过顺了。",
    whyItWorks: "极度实用，适合对刚退休人群做心理兜底；老读者会把自己的方案写在评论里。",
    riskLevel: "safe",
    contentPresetId: "first_year_retiree",
    problemFrame: "不少人退休后一段时间感觉日子松垮，需要重新安排的抓手。",
    sceneFormula: [
      "承认自己也经历过的那种松散感。",
      "介绍自己找到的 1 个小锚点（固定时间/活动）。",
      "展示这个锚点一个月后的效果。"
    ],
    shareCue: "结尾鼓励\"评论区分享你自己退休的那个小锚点\"。",
    promptTemplate:
      "做一条关于退休后如何重建节奏的短视频。分享作者自己具体试过的 1 个小习惯，不列 3 招。",
    promptChecklist: ["真实承认松散", "1 个具体锚点", "一个月后效果", "评论 CTA"],
    seedKeywords: ["退休节奏", "每天", "生活安排"]
  },
  {
    id: "community_character",
    label: "社区里的人物",
    headline: "我们小区这位老同事，退休后活出了新样子。",
    whyItWorks: "真人小故事最适合分享给同龄人，社交分发比例天然高。",
    riskLevel: "safe",
    contentPresetId: "community_life",
    problemFrame: "身边总有几个让人敬佩的老邻居，他们的选择值得被看见。",
    sceneFormula: [
      "介绍一个真实的社区人物。",
      "讲他/她退休后做的 1 件事。",
      "结尾让观众想到自己身边类似的人。"
    ],
    shareCue: "结尾鼓励\"转给那个让你敬佩的老朋友看看\"。",
    promptTemplate:
      "做一条以社区人物为主角的短视频。选一个普通但让人佩服的老朋友。不拔高不煽情。",
    promptChecklist: ["人物群像", "一件具体事", "不煽情", "转发 CTA"],
    seedKeywords: ["老邻居", "社区", "老年大学"]
  },
  {
    id: "keepsake_story",
    label: "一件老物件",
    headline: "从抽屉最底翻出的这个，我收了 30 年。",
    whyItWorks: "怀旧内容在银龄群体中天然触达，平台对非遗/民俗类有算法加持。",
    riskLevel: "safe",
    contentPresetId: "memory_keepsake",
    problemFrame: "退休以后收拾老家总会翻出些东西，每一件背后都是一段故事。",
    sceneFormula: [
      "开头：具体的抽屉、具体的物件。",
      "讲物件背后的一段故事。",
      "把物件放回原处，镜头定格。"
    ],
    shareCue: "结尾鼓励\"评论区晒你收了最久的那件老物件\"。",
    promptTemplate:
      "做一条以一件老物件为引子的怀旧短视频。讲一段具体故事，不感叹岁月。",
    promptChecklist: ["物件静物特写", "一段具体回忆", "无感叹口号", "评论 CTA"],
    seedKeywords: ["老物件", "怀旧", "回忆"]
  }
];

export const RETIREMENT_LIFE_DEFAULT_TOPIC_TEMPLATE_ID = "retire_first_morning";
