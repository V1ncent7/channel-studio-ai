import type {TopicTemplateSpec} from "../types";
import {TOPIC_TEMPLATES as LEGACY_TOPIC_TEMPLATES} from "../../lib/topic-templates";

/**
 * Risk classification for the senior-life vertical.
 *
 * Keys match legacy TopicTemplateId values in src/lib/topic-templates.ts.
 * The legacy templates are re-exported as TopicTemplateSpec with a
 * `riskLevel` + `seedKeywords` attached so the compliance gate and the
 * topic-queue can filter before generation.
 */
const RISK_OVERRIDES: Record<string, TopicTemplateSpec["riskLevel"]> = {
  // SAFE — no medical framing, platform-safe
  seasonal_health: "safe",
  seasonal_diet: "safe",
  mental_retirement: "safe",
  meditation_relaxation: "safe",
  fall_prevention: "safe",
  cognitive_training: "safe",
  exercise_taichi: "safe",
  exercise_home: "safe",
  dietary_taboo: "safe",

  // MEDIUM — requires careful copy review (soft-rewrite likely)
  medicine_reminder: "medium",
  sleep_improvement: "medium",
  acupoint_therapy: "medium",
  tcm_basics: "medium",
  industry_supplement: "medium",

  // BLOCKED — disease-management topics, do not publish on non-credentialed accounts
  chronic_hypertension: "blocked",
  chronic_diabetes: "blocked"
};

const SEED_KEYWORDS: Record<string, string[]> = {
  medicine_reminder: ["提醒", "服药", "喝水"],
  cognitive_training: ["健脑", "记忆", "手指操"],
  meditation_relaxation: ["冥想", "呼吸", "静心"],
  fall_prevention: ["防跌", "扶手", "卫生间"],
  sleep_improvement: ["睡眠", "入睡", "晚安"],
  seasonal_health: ["节气", "春分", "谷雨", "立夏"],
  dietary_taboo: ["饮食禁忌", "搭配", "别一起吃"],
  chronic_hypertension: ["高血压", "血压"],
  chronic_diabetes: ["糖尿病", "血糖"],
  acupoint_therapy: ["穴位", "按摩"],
  tcm_basics: ["中医", "寒凉", "气血"],
  exercise_taichi: ["太极", "八段锦"],
  exercise_home: ["居家运动", "椅子操"],
  industry_supplement: ["保健品", "套路"],
  mental_retirement: ["退休", "空巢"],
  seasonal_diet: ["当季", "买菜", "菜市场"]
};

export const SENIOR_LIFE_TOPIC_TEMPLATES: TopicTemplateSpec[] =
  LEGACY_TOPIC_TEMPLATES.map((t) => ({
    id: t.id,
    label: t.label,
    headline: t.headline,
    whyItWorks: t.whyItWorks,
    riskLevel: RISK_OVERRIDES[t.id] ?? "medium",
    contentPresetId: t.contentPresetId,
    problemFrame: t.problemFrame,
    sceneFormula: [...t.sceneFormula],
    shareCue: t.shareCue,
    promptTemplate: t.promptTemplate,
    promptChecklist: [...t.promptChecklist],
    recommendedVoicePresetId: t.recommendedVoicePresetId,
    recommendedPresenterPresetId: t.recommendedPresenterPresetId,
    seedKeywords: SEED_KEYWORDS[t.id] ?? []
  }));

export const SENIOR_LIFE_DEFAULT_TOPIC_TEMPLATE_ID = "seasonal_health";
