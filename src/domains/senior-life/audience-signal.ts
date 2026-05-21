import type {AudienceSignal} from "../types";

/**
 * Elderly-primary audience pacing spec. Same values Channel Studio used
 * when it only served silver-age health content. Slower speech, shorter
 * subtitle lines, larger minimum font, longer inter-sentence pauses.
 *
 * Secondary cohort: the 35-55 adult-child forwarder. CTA strategies in
 * this domain address both cohorts; language tone stays warm-elder so
 * the elder cohort doesn't feel lectured at.
 */
export const SENIOR_LIFE_AUDIENCE_SIGNAL: AudienceSignal = {
  primaryCohorts: [
    {
      id: "elderly-self",
      label: "银龄本人",
      ageRange: "55-80",
      viewerRole: "content-subject",
      description: "视频里的建议就是给自己用的，用完了转发给老伙计"
    },
    {
      id: "adult-child-forwarder",
      label: "成年子女",
      ageRange: "35-55",
      viewerRole: "forwarder",
      description: "看完第一反应是转发给爸妈/家人群"
    }
  ],
  languageTone: "warm-elder",
  speechPaceCharsPerSec: 5.5,
  maxSubtitleCharsPerLine: 14,
  minFontSizePx: 36,
  interSentencePauseMs: 1500,
  avoidVocabulary: [
    "首先", "其次", "综上所述", "经过研究证明", "请各位注意",
    "专家建议", "医学研究表明", "百分之"
  ],
  ageMarkers: ["60岁后", "50岁后", "70岁后", "中老年", "老年人", "长辈", "爸妈", "叔叔阿姨"]
};
