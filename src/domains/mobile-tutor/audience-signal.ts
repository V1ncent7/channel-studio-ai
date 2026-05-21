import type {AudienceSignal} from "../types";

export const MOBILE_TUTOR_AUDIENCE_SIGNAL: AudienceSignal = {
  primaryCohorts: [
    {
      id: "elderly-learner",
      label: "学用手机的长辈",
      ageRange: "55-78",
      viewerRole: "learner",
      description: "想跟上手机/微信/支付，但一步卡住就放弃"
    },
    {
      id: "child-teacher",
      label: "要教爸妈的子女",
      ageRange: "25-55",
      viewerRole: "helper",
      description: "远程教不明白，希望一条视频替自己讲完"
    }
  ],
  languageTone: "tutorial-patient",
  speechPaceCharsPerSec: 5.2,
  maxSubtitleCharsPerLine: 14,
  minFontSizePx: 38,
  interSentencePauseMs: 1700,
  avoidVocabulary: [
    "界面", "接口", "按钮交互", "点击事件", "UI", "设置项",
    "一键开启", "立即生效", "技术支持"
  ],
  ageMarkers: ["咱们", "叔叔阿姨", "爸妈", "长辈", "学一次就会"]
};
