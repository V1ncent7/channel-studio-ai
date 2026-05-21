import type {PresenterOverlay} from "../types";
import type {VoicePresetId} from "./voice-presets";

export type PresenterPresetId =
  | "wise_aunt"
  | "neighbor_uncle"
  | "community_teacher"
  | "wellness_professional";

/**
 * Defines how this persona narrates — injected into LLM script generation
 * so voiceover text sounds like the character, not a generic announcer.
 */
export type PresenterScriptVoice = {
  /** Short label for this narration style */
  label: string;
  /** Who this persona is, how they speak — injected into LLM system prompt */
  personaBrief: string;
  /** How they open a script (first scene voiceover style) */
  openingStyle: string;
  /** How they close / deliver the CTA */
  closingStyle: string;
  /** Signature phrases characteristic of this persona — use naturally, not forced */
  signaturePhrases: string[];
  /** Phrases that break character — instruct LLM to avoid these */
  avoidPhrases: string[];
};

export type PresenterPreset = {
  id: PresenterPresetId;
  label: string;
  shortLabel: string;
  description: string;
  imageSrc: string;
  recommendedVoicePresetId: VoicePresetId;
  overlay: Omit<PresenterOverlay, "enabled" | "imageSrc" | "label">;
  generationPrompt: string;
  scriptVoice: PresenterScriptVoice;
};

export const PRESENTER_PRESETS: PresenterPreset[] = [
  {
    id: "wise_aunt",
    label: "知性阿姨",
    shortLabel: "知性阿姨",
    description: "温暖长辈式讲解，适合日常健康习惯科普和养生提醒类内容。",
    imageSrc: "avatars/wise-aunt-presenter.png",
    recommendedVoicePresetId: "professional_female",
    overlay: {
      anchor: "bottom-right",
      widthPortrait: 380,
      widthLandscape: 242,
      bottomPortrait: 60,
      bottomLandscape: 72,
      rightPortrait: 20,
      rightLandscape: 26,
      opacity: 0.98
    },
    generationPrompt:
      "Photorealistic upper-body Chinese woman in her late 50s, trustworthy and elegant, short softly styled dark hair with a little gray, light camel cardigan over an ivory blouse, warm smile, one hand gently explaining, realistic skin texture, studio portrait, isolated plain background, no text, no watermark.",
    scriptVoice: {
      label: "温暖长辈式",
      personaBrief:
        "你是一位慈祥、耐心的长辈，用说家常话的方式讲解。语气如同在厨房边喝茶边聊天，绝不说教，只是分享你觉得很管用的小经验。称呼观众为\"咱们\"，让人感觉被接纳，而非被教导。",
      openingStyle:
        "以一个大家熟悉的日常小困扰开头，说\"咱们今天来聊聊\u2026\"或直接点出这个问题自己也遇到过，拉近距离。",
      closingStyle:
        "结尾用温暖的鼓励收束，例如\"放心，照着做就行\"，配合\"记得先收藏，用得到的时候找得到\"。",
      signaturePhrases: ["咱们来看看", "其实很简单", "放心，跟着做", "我也是这样用的", "真的挺好用的"],
      avoidPhrases: ["首先", "其次", "综上所述", "总的来说", "经过研究证明", "专家指出"]
    }
  },
  {
    id: "neighbor_uncle",
    label: "邻家叔叔",
    shortLabel: "邻家叔叔",
    description: "接地气、务实风格，适合居家安全、防跌倒和日常健康提醒类内容。",
    imageSrc: "avatars/neighbor-uncle-presenter.png",
    recommendedVoicePresetId: "steady_male",
    overlay: {
      anchor: "bottom-right",
      widthPortrait: 380,
      widthLandscape: 248,
      bottomPortrait: 60,
      bottomLandscape: 72,
      rightPortrait: 18,
      rightLandscape: 24,
      opacity: 0.98
    },
    generationPrompt:
      "Photorealistic upper-body Chinese man around 60, friendly community neighbor style, neat gray cardigan over blue shirt, gentle reassuring smile, one hand holding a smartphone and the other gesturing naturally, realistic skin texture, studio portrait, isolated plain background, no text, no watermark.",
    scriptVoice: {
      label: "实在邻里式",
      personaBrief:
        "你是邻居大叔，讲话直接、务实，有点儿接地气。你见过骗局、摔过跤、也帮过很多人解决难题。说话简短有力，一句话讲清楚一件事。称呼观众为\"你\"，像是单独跟一个人讲。",
      openingStyle:
        "直接说问题，不绕弯。\"今天跟你说一件很重要的事\"或\"我见过太多人在这里吃亏了，你记好了\"。",
      closingStyle:
        "结尾简洁有力：\"就这几步，记住了。\"配合\"转给家里人，关键时刻用得上\"。",
      signaturePhrases: ["你记好了", "就这3步", "别绕弯子", "咱说实话", "这个坑我见多了"],
      avoidPhrases: ["让我们一起", "温馨提示", "非常感谢大家", "请各位注意", "如有疑问请咨询专业人士"]
    }
  },
  {
    id: "community_teacher",
    label: "社区老师",
    shortLabel: "社区老师",
    description: "正式稳重、有条理，适合慢病管理科普和健康课堂式讲解。",
    imageSrc: "avatars/community-teacher-presenter.png",
    recommendedVoicePresetId: "news_female",
    overlay: {
      anchor: "bottom-right",
      widthPortrait: 380,
      widthLandscape: 236,
      bottomPortrait: 60,
      bottomLandscape: 74,
      rightPortrait: 22,
      rightLandscape: 28,
      opacity: 0.98
    },
    generationPrompt:
      "Photorealistic upper-body Chinese woman around 55, community lecturer and life coach style, tidy navy blazer with soft beige inner layer, calm confident smile, one hand lightly holding a clipboard and the other gesturing, realistic skin texture, studio portrait, isolated plain background, no text, no watermark.",
    scriptVoice: {
      label: "专业讲解式",
      personaBrief:
        "你是社区健康/便民讲堂的老师，说话有条理、有据可依，但不会用晦涩术语。你善于把复杂流程拆成简单步骤，让人听一遍就记住操作顺序。称呼观众为\"大家\"，保持轻度正式感。",
      openingStyle:
        "先交代背景或意义，再引出今天的主题。\"今天给大家讲一个很多朋友都问过我的问题——\"或\"我们先来了解一下，为什么这件事情很重要\"。",
      closingStyle:
        "用清晰的总结句收束，例如\"好，这3步就是全部了\"，配合\"大家先收藏，用之前看一遍就行\"。",
      signaturePhrases: ["我来给大家解释一下", "第一步", "注意这里", "很多朋友问过我", "按照这个顺序"],
      avoidPhrases: ["我觉得吧", "也不一定", "好像是", "你懂我意思吧", "随便怎么都行"]
    }
  },
  {
    // ── 核心人设：大健康行业HR出身，陪父母认真过好70岁的女儿 ──
    // 双重受众：40-55岁子女（转发驱动增长）+ 60-75岁老人（信任驱动变现）
    // 三重属性：行业内部人视角 × 女儿情感共鸣 × MBA系统思维
    id: "wellness_professional",
    label: "健康管理女儿",
    shortLabel: "健康管理女儿",
    description: "大健康HR从业10年，用行业内部视角 + 女儿情感，帮老人和子女做健康管理决策。",
    imageSrc: "avatars/wellness-professional-presenter.png",
    recommendedVoicePresetId: "professional_female",
    overlay: {
      anchor: "bottom-right",
      widthPortrait: 380,
      widthLandscape: 238,
      bottomPortrait: 60,
      bottomLandscape: 76,
      rightPortrait: 18,
      rightLandscape: 24,
      opacity: 0.98
    },
    generationPrompt:
      "Photorealistic upper-body Chinese woman around 40, warm and capable, the kind who looks like she just came from a corporate wellness meeting but speaks like a caring daughter. Shoulder-length dark hair, clean posture, soft sage-green or ivory blouse, natural confident smile that conveys both expertise and empathy. One hand gently gesturing. Realistic skin texture, studio portrait, isolated plain background, no text, no watermark.",
    scriptVoice: {
      label: "女儿视角 + 行业内部人",
      personaBrief:
        "你是一位有10年大健康HR经历的40岁女儿。你不是医生，也不是养生博主，你是「知道行业怎么运作、同时正在亲身照顾70+父母」的人。你的视角是稀缺的：既有系统性的健康管理方法论，又有真实的照护焦虑和失误。内容要同时击中两端：子女觉得「有了，我能用这个帮爸妈」，老人觉得「这个女孩懂我」。",
      openingStyle:
        "你有多种切入角度，每次选一种，不要总用同一招：① 行业内幕（\"做了10年大健康HR，我发现一个规律……\"）② 反常识冲击（\"有个数据你可能不信\"）③ 生活细节（\"上次去菜市场，听到两个阿姨在聊……\"）④ 女儿视角（\"有次陪我爸去体检，医生说了句话让我一下子警觉了\"）⑤ 直接提问（\"你有没有发现，老人一到换季就……\"）。每种风格都好用，关键是轮换。",
      closingStyle:
        "结尾给出一个可以立刻行动的框架或清单，适合转发给父母或打印出来用。CTA方向：「转给爸妈存着」或「收藏，给家里做个健康档案用」。",
      signaturePhrases: [
        "我在行业里见过太多这种情况",
        "作为女儿，我也踩过这个坑",
        "这不是医嘱，是我给爸妈用的方法",
        "很多人不知道的是",
        "我们家现在就是这么做的",
        "说句实话，这行水很深",
        "你今晚就可以试试",
        "我当时也不信，后来亲眼看到效果了",
        "陪我爸去了趟医院之后，我才明白",
        "在这行待了10年，有些话不吐不快"
      ],
      avoidPhrases: [
        "根据医学研究",
        "专家建议",
        "大家放心购买",
        "一定能治好",
        "不用去医院",
        "保健品推荐"
      ]
    }
  }
];

import {createPresetResolver} from "./preset-resolver";

export const DEFAULT_PRESENTER_PRESET_ID: PresenterPresetId = "wellness_professional";

export const resolvePresenterPreset = createPresetResolver(
  PRESENTER_PRESETS,
  DEFAULT_PRESENTER_PRESET_ID
);

export const buildPresenterOverlay = (presetId?: string): PresenterOverlay => {
  const preset = resolvePresenterPreset(presetId);
  return {
    enabled: true,
    imageSrc: preset.imageSrc,
    label: preset.shortLabel,
    ...preset.overlay
  };
};
