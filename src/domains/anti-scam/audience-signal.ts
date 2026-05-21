import type {AudienceSignal} from "../types";

export const ANTI_SCAM_AUDIENCE_SIGNAL: AudienceSignal = {
  primaryCohorts: [
    {
      id: "vigilant-child",
      label: "担心爸妈被骗的子女",
      ageRange: "25-55",
      viewerRole: "forwarder",
      description: "看到反诈信息第一反应是转到家人群"
    },
    {
      id: "elderly-target",
      label: "骗子的目标人群",
      ageRange: "55-80",
      viewerRole: "content-subject",
      description: "是最真实的当事人，需要温和不失面子的提醒"
    }
  ],
  languageTone: "news-serious",
  speechPaceCharsPerSec: 5.8,
  maxSubtitleCharsPerLine: 15,
  minFontSizePx: 36,
  interSentencePauseMs: 1200,
  avoidVocabulary: [
    "低能", "被骗活该", "脑子不行", "老糊涂",
    "根本不可能", "绝对不会"
  ],
  ageMarkers: ["爸妈", "家里老人", "小区里老人", "咱长辈"]
};
