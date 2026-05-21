import type {AudienceSignal} from "../types";

export const RETIREMENT_LIFE_AUDIENCE_SIGNAL: AudienceSignal = {
  primaryCohorts: [
    {
      id: "new-retiree",
      label: "刚退休的人",
      ageRange: "55-68",
      viewerRole: "content-subject",
      description: "离开职场 1-5 年，正在重构生活节奏和社交圈"
    },
    {
      id: "long-retiree",
      label: "资深退休族",
      ageRange: "68-80",
      viewerRole: "content-subject",
      description: "已经建立退休节奏，注重同龄人的情感共鸣"
    },
    {
      id: "caring-child",
      label: "关心爸妈的子女",
      ageRange: "30-55",
      viewerRole: "forwarder",
      description: "希望让爸妈有事做、不孤单"
    }
  ],
  languageTone: "intimate-family",
  speechPaceCharsPerSec: 5.5,
  maxSubtitleCharsPerLine: 14,
  minFontSizePx: 36,
  interSentencePauseMs: 1400,
  avoidVocabulary: [
    "首先", "其次", "经过研究", "我们应该", "各位观众",
    "让我们一起", "专家建议"
  ],
  ageMarkers: ["退休后", "退了以后", "老两口", "退了就", "闲下来以后"]
};
