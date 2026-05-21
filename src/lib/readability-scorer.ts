/**
 * Readability Scorer — measures how elder-friendly a script is.
 *
 * Scores Chinese text on multiple dimensions relevant to elderly viewers:
 * - Character complexity (rare/complex characters)
 * - Sentence length (shorter = better for comprehension)
 * - Vocabulary familiarity (daily-life words vs. jargon)
 * - Information density (concepts per sentence)
 * - Subtitle friendliness (fits within elder-readable line limits)
 */

import type {VideoPlan} from "../types";

// ── Types ───────────────────────────────────────────────────

export type ReadabilityReport = {
  overallScore: number;
  sentenceLength: {score: number; avgChars: number; longSentences: number};
  vocabularySimplicity: {score: number; jargonTerms: string[]};
  subtitleFit: {score: number; oversizedLines: number};
  informationDensity: {score: number; avgConceptsPerScene: number};
  recommendations: string[];
};

// ── Configuration ───────────────────────────────────────────

const MAX_COMFORTABLE_SENTENCE_LENGTH = 25;
const MAX_SUBTITLE_LINE_CHARS = 14;
const IDEAL_CONCEPTS_PER_SCENE = 2;

// Common jargon/technical terms that are hard for elderly readers
const JARGON_TERMS = [
  "代谢综合征", "胰岛素抵抗", "糖化血红蛋白", "交感神经", "副交感神经",
  "线粒体", "抗氧化", "自由基", "端粒", "基因表达",
  "BMI", "HDL", "LDL", "WHO", "ICU",
  "生物钟", "昼夜节律", "褪黑素", "皮质醇", "多巴胺",
  "益生菌", "肠道菌群", "微生态", "膳食纤维",
  "有氧运动", "无氧运动", "心率区间", "最大摄氧量",
  "认知功能", "神经可塑性", "海马体", "前额叶",
  "炎症因子", "C反应蛋白", "免疫球蛋白"
];

// Daily-life vocabulary that elderly viewers understand well
const FAMILIAR_TERMS = [
  "吃饭", "喝水", "睡觉", "走路", "散步", "做操",
  "量血压", "吃药", "看医生", "挂号", "体检",
  "家人", "孙子", "老伴", "邻居", "朋友",
  "厨房", "客厅", "卧室", "公园", "菜市场",
  "早上", "晚上", "饭后", "睡前",
  "简单", "舒服", "安心", "放心", "健康"
];

// ── Scoring functions ───────────────────────────────────────

const splitSentences = (text: string): string[] => {
  return text.split(/[。！？；\n]+/).filter((s) => s.trim().length > 0);
};

const scoreSentenceLength = (voiceovers: string[]): ReadabilityReport["sentenceLength"] => {
  const allSentences = voiceovers.flatMap(splitSentences);
  if (allSentences.length === 0) return {score: 50, avgChars: 0, longSentences: 0};

  const lengths = allSentences.map((s) => s.replace(/\s+/g, "").length);
  const avgChars = Math.round(lengths.reduce((a, b) => a + b, 0) / lengths.length);
  const longSentences = lengths.filter((l) => l > MAX_COMFORTABLE_SENTENCE_LENGTH).length;

  let score = 100;
  if (avgChars > MAX_COMFORTABLE_SENTENCE_LENGTH) score -= (avgChars - MAX_COMFORTABLE_SENTENCE_LENGTH) * 3;
  if (avgChars > 18) score -= 5;
  score -= longSentences * 5;

  return {score: Math.max(0, Math.min(100, score)), avgChars, longSentences};
};

const scoreVocabulary = (text: string): ReadabilityReport["vocabularySimplicity"] => {
  const foundJargon = JARGON_TERMS.filter((term) => text.includes(term));
  const familiarCount = FAMILIAR_TERMS.filter((term) => text.includes(term)).length;

  let score = 90;
  score -= foundJargon.length * 8;
  score += Math.min(familiarCount * 2, 20);

  return {
    score: Math.max(0, Math.min(100, score)),
    jargonTerms: foundJargon
  };
};

const scoreSubtitleFit = (voiceovers: string[]): ReadabilityReport["subtitleFit"] => {
  const allSentences = voiceovers.flatMap(splitSentences);
  let oversizedLines = 0;

  for (const sentence of allSentences) {
    const charCount = sentence.replace(/\s+/g, "").length;
    // A sentence needs to be split into subtitle lines; check if any natural segment exceeds limit
    const segments = sentence.split(/[，、：]+/);
    for (const seg of segments) {
      if (seg.replace(/\s+/g, "").length > MAX_SUBTITLE_LINE_CHARS) {
        oversizedLines++;
      }
    }
  }

  const totalSegments = allSentences.flatMap((s) => s.split(/[，、：]+/)).length;
  const overRatio = totalSegments > 0 ? oversizedLines / totalSegments : 0;

  let score = 100;
  score -= overRatio * 60;
  score -= oversizedLines * 2;

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    oversizedLines
  };
};

const scoreInformationDensity = (scenes: VideoPlan["scenes"]): ReadabilityReport["informationDensity"] => {
  // Approximate concepts per scene by counting unique topic shifts
  const conceptCounts = scenes.map((scene) => {
    const text = `${scene.title} ${scene.voiceover}`;
    const sentences = splitSentences(text);
    // Each distinct recommendation/fact ≈ 1 concept
    return Math.max(1, sentences.length);
  });

  const avgConcepts = conceptCounts.reduce((a, b) => a + b, 0) / Math.max(1, conceptCounts.length);
  let score = 100;
  if (avgConcepts > IDEAL_CONCEPTS_PER_SCENE + 2) score -= (avgConcepts - IDEAL_CONCEPTS_PER_SCENE - 2) * 10;
  if (avgConcepts > IDEAL_CONCEPTS_PER_SCENE + 4) score -= 15;

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    avgConceptsPerScene: Math.round(avgConcepts * 10) / 10
  };
};

// ── Main scorer ─────────────────────────────────────────────

export const scoreReadability = (plan: VideoPlan): ReadabilityReport => {
  const voiceovers = plan.scenes.map((s) => s.voiceover);
  const allText = voiceovers.join(" ");

  const sentenceLength = scoreSentenceLength(voiceovers);
  const vocabularySimplicity = scoreVocabulary(allText);
  const subtitleFit = scoreSubtitleFit(voiceovers);
  const informationDensity = scoreInformationDensity(plan.scenes);

  const overallScore = Math.round(
    sentenceLength.score * 0.3 +
    vocabularySimplicity.score * 0.25 +
    subtitleFit.score * 0.25 +
    informationDensity.score * 0.2
  );

  const recommendations: string[] = [];

  if (sentenceLength.avgChars > MAX_COMFORTABLE_SENTENCE_LENGTH) {
    recommendations.push(`平均句子长度 ${sentenceLength.avgChars} 字，建议控制在 ${MAX_COMFORTABLE_SENTENCE_LENGTH} 字以内。`);
  }
  if (sentenceLength.longSentences > 0) {
    recommendations.push(`有 ${sentenceLength.longSentences} 个长句子，建议拆分为更短的表达。`);
  }
  if (vocabularySimplicity.jargonTerms.length > 0) {
    recommendations.push(`发现专业术语：${vocabularySimplicity.jargonTerms.join("、")}。建议用日常用语替换。`);
  }
  if (subtitleFit.oversizedLines > 0) {
    recommendations.push(`有 ${subtitleFit.oversizedLines} 处字幕超过 ${MAX_SUBTITLE_LINE_CHARS} 字/行，建议缩短。`);
  }
  if (informationDensity.avgConceptsPerScene > IDEAL_CONCEPTS_PER_SCENE + 2) {
    recommendations.push("部分场景信息密度偏高，建议每个场景只讲一个核心要点。");
  }
  if (recommendations.length === 0) {
    recommendations.push("文案可读性良好，适合银龄用户阅读和收听。");
  }

  return {
    overallScore,
    sentenceLength,
    vocabularySimplicity,
    subtitleFit,
    informationDensity,
    recommendations
  };
};
