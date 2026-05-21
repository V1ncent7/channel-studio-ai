import type {AudienceSignal} from "../types";

export const FAMILY_COOKING_AUDIENCE_SIGNAL: AudienceSignal = {
  primaryCohorts: [
    {
      id: "home-cook",
      label: "家里做饭的人",
      ageRange: "30-65",
      viewerRole: "content-subject",
      description: "买菜做饭是每日主力的家庭煮妇/煮夫，信任经验分享"
    },
    {
      id: "household-helper",
      label: "家常菜受益者",
      ageRange: "18-75",
      viewerRole: "forwarder",
      description: "不亲自做饭但天天吃，看到好菜谱会转家人群"
    }
  ],
  languageTone: "practical-peer",
  speechPaceCharsPerSec: 6.0,
  maxSubtitleCharsPerLine: 16,
  minFontSizePx: 32,
  interSentencePauseMs: 900,
  avoidVocabulary: [
    "首先", "其次", "综上所述", "经过研究证明",
    "专业推荐", "科学实验"
  ],
  ageMarkers: ["一家人", "家里", "家常", "咱家", "自己家"]
};
