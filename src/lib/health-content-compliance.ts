/**
 * Health Content Compliance Module
 *
 * Scans video scripts for health-content regulatory violations before
 * publication. Designed for Chinese short-video platforms (WeChat Video
 * Channel, Douyin) where health misinformation carries severe penalties
 * including account suspension.
 *
 * Checks:
 *  1. Exaggeration / efficacy claims (治愈, 根治, 特效, etc.)
 *  2. Medical advice (specific dosages, stop-medication advice)
 *  3. Disclaimer presence (遵医嘱, 不代替诊断, etc.)
 *  4. Data source citations (根据XXX指南/研究)
 *  5. Opening phrase quality (no generic "大家好我是XXX")
 */

import type {VideoPlan} from "../types";

// ── Types ───────────────────────────────────────────────────────

export type HealthRiskLevel = "pass" | "warning" | "violation";

export type HealthCheckResult = {
  name: string;
  risk: HealthRiskLevel;
  flaggedPhrases: string[];
  recommendation: string;
};

export type HealthComplianceReport = {
  overallRisk: HealthRiskLevel;
  checks: HealthCheckResult[];
  violations: string[];
  warnings: string[];
  autoPublishBlocked: boolean;
};

// ── Banned / flagged term lists ─────────────────────────────────

const EXAGGERATION_TERMS = [
  "包治", "根治", "药到病除", "100%有效", "绝对安全",
  "永久治愈", "一针见血", "神医秘方", "神丹妙药", "祖传秘方",
  "立刻见效", "马上缓解", "完全消除", "百分之百", "特效",
  "立竿见影", "包治百病", "一劳永逸", "断根", "永不复发",
  "无副作用", "纯天然无害", "万能", "速效"
];

const MEDICAL_ADVICE_PATTERNS = [
  /每天吃\d+[毫克克片粒颗]/,
  /每次服用?\d+/,
  /停[用服吃].*[药片剂]/,
  /不需要[手术开刀治疗]/,
  /替代.*[西医中医治疗]/,
  /不用去医院/,
  /不用看医生/,
  /减[少停].*药[量物]/,
  /加[大量].*药[量物]/
];

const DISCLAIMER_TERMS = [
  "遵医嘱", "咨询医生", "请先咨询", "不代替", "仅供参考",
  "因人而异", "不构成医疗建议", "具体用药", "建议就医", "请教专业",
  "专科医生"
];

const BANNED_OPENINGS = [
  /^大家好[，,]?我是/,
  /^Hello大家好/,
  /^哈喽大家好/,
  /^今天[我们来]?[给大家]?[聊聊讲讲分享]/,
  /^今天要?告诉大家一个秘[方密]/,
  /^震惊[！!]/,
  /^重磅[！!]/
];

const SOURCE_CITATION_PATTERNS = [
  /根据.*[指南研究报告数据]/,
  /来源[：:]/,
  /[《].*[》].*[指出显示表明]/,
  /世界卫生组织/,
  /中国.*[学会协会指南]/,
  /柳叶刀|Lancet/i,
  /新英格兰|NEJM/i,
  /国家卫[生健]委/,
  /疾控中心|CDC/i
];

// ── Health-sensitive content preset IDs ─────────────────────────

const HEALTH_PRESET_IDS = new Set([
  "health_habit_explainer",
  "mental_wellness",
  "safety_daily_living",
  "chronic_disease_education"
]);

export const isHealthContent = (contentPresetId?: string): boolean => {
  if (!contentPresetId) return false;
  return HEALTH_PRESET_IDS.has(contentPresetId);
};

// ── Individual checks ───────────────────────────────────────────

const collectAllCopy = (plan: VideoPlan): string => {
  return [
    plan.title,
    plan.subtitle,
    plan.hook,
    plan.callToAction,
    ...plan.scenes.flatMap((s) => [s.title, s.summary, s.voiceover, s.bullets.join(" ")])
  ].join(" ");
};

const checkExaggeration = (allCopy: string): HealthCheckResult => {
  const found = EXAGGERATION_TERMS.filter((term) => allCopy.includes(term));
  if (found.length > 0) {
    return {
      name: "夸大功效词检测",
      risk: "violation",
      flaggedPhrases: found,
      recommendation: "删除所有夸大功效词汇，改用温和的提醒式表达。"
    };
  }
  return {
    name: "夸大功效词检测",
    risk: "pass",
    flaggedPhrases: [],
    recommendation: ""
  };
};

const checkMedicalAdvice = (allCopy: string): HealthCheckResult => {
  const found: string[] = [];
  for (const pattern of MEDICAL_ADVICE_PATTERNS) {
    const match = allCopy.match(pattern);
    if (match) {
      found.push(match[0]);
    }
  }
  if (found.length > 0) {
    return {
      name: "医疗建议检测",
      risk: "violation",
      flaggedPhrases: found,
      recommendation: "禁止出现具体用药剂量、停药建议或替代医疗建议。改为\"具体用药请遵医嘱\"。"
    };
  }
  return {
    name: "医疗建议检测",
    risk: "pass",
    flaggedPhrases: [],
    recommendation: ""
  };
};

const checkDisclaimer = (allCopy: string, isHealth: boolean): HealthCheckResult => {
  if (!isHealth) {
    return {
      name: "免责声明检测",
      risk: "pass",
      flaggedPhrases: [],
      recommendation: ""
    };
  }
  const hasDisclaimer = DISCLAIMER_TERMS.some((term) => allCopy.includes(term));
  if (!hasDisclaimer) {
    return {
      name: "免责声明检测",
      risk: "warning",
      flaggedPhrases: [],
      recommendation: "健康类内容建议添加\"具体用药请遵医嘱\"或\"本内容仅供参考，不代替医生诊断\"。"
    };
  }
  return {
    name: "免责声明检测",
    risk: "pass",
    flaggedPhrases: [],
    recommendation: ""
  };
};

const checkDataSources = (allCopy: string, isHealth: boolean): HealthCheckResult => {
  if (!isHealth) {
    return {
      name: "数据来源检测",
      risk: "pass",
      flaggedPhrases: [],
      recommendation: ""
    };
  }
  const hasSource = SOURCE_CITATION_PATTERNS.some((pattern) => pattern.test(allCopy));
  if (!hasSource) {
    return {
      name: "数据来源检测",
      risk: "warning",
      flaggedPhrases: [],
      recommendation: "健康类数据建议标注来源，如\"根据《中国高血压防治指南》\"。"
    };
  }
  return {
    name: "数据来源检测",
    risk: "pass",
    flaggedPhrases: [],
    recommendation: ""
  };
};

const checkOpeningPhrase = (plan: VideoPlan): HealthCheckResult => {
  const firstScene = plan.scenes[0];
  if (!firstScene) {
    return {
      name: "开头质量检测",
      risk: "pass",
      flaggedPhrases: [],
      recommendation: ""
    };
  }
  const opening = firstScene.voiceover.trim();
  const flagged: string[] = [];
  for (const pattern of BANNED_OPENINGS) {
    if (pattern.test(opening)) {
      const match = opening.match(pattern);
      if (match) flagged.push(match[0]);
    }
  }
  if (flagged.length > 0) {
    return {
      name: "开头质量检测",
      risk: "warning",
      flaggedPhrases: flagged,
      recommendation: "避免\"大家好我是XXX\"式开头。改用钩子式开头，如\"我妈上周体检，有个指标让我警觉了……\""
    };
  }
  return {
    name: "开头质量检测",
    risk: "pass",
    flaggedPhrases: [],
    recommendation: ""
  };
};

// ── Main assessment ─────────────────────────────────────────────

export const assessHealthCompliance = (
  plan: VideoPlan,
  contentPresetId?: string
): HealthComplianceReport => {
  const allCopy = collectAllCopy(plan);
  const isHealth = isHealthContent(contentPresetId);

  const checks: HealthCheckResult[] = [
    checkExaggeration(allCopy),
    checkMedicalAdvice(allCopy),
    checkDisclaimer(allCopy, isHealth),
    checkDataSources(allCopy, isHealth),
    checkOpeningPhrase(plan)
  ];

  const violations = checks
    .filter((c) => c.risk === "violation")
    .map((c) => `${c.name}: ${c.flaggedPhrases.join("、")} — ${c.recommendation}`);

  const warnings = checks
    .filter((c) => c.risk === "warning")
    .map((c) => `${c.name}: ${c.recommendation}`);

  const hasViolation = checks.some((c) => c.risk === "violation");
  const hasWarning = checks.some((c) => c.risk === "warning");

  const overallRisk: HealthRiskLevel = hasViolation
    ? "violation"
    : hasWarning
      ? "warning"
      : "pass";

  return {
    overallRisk,
    checks,
    violations,
    warnings,
    autoPublishBlocked: hasViolation
  };
};

// ── Disclaimer suggestion by category ───────────────────────────

export const suggestDisclaimer = (contentPresetId?: string): string => {
  switch (contentPresetId) {
    case "health_habit_explainer":
    case "chronic_disease_education":
      return "本视频仅供健康参考，具体用药和治疗请遵医嘱。";
    case "mental_wellness":
      return "如感到持续情绪困扰，建议寻求专业心理咨询。";
    case "safety_daily_living":
      return "本视频仅供参考，严重症状请及时就医。";
    default:
      return "本内容仅供参考，不构成任何医疗建议。";
  }
};
