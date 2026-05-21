/**
 * Narrative Continuity Harness — deterministic scene-flow validation.
 *
 * Checks narrative logic, emotional arc (hook → tension → resolution),
 * information density, and transition smoothness. No LLM calls needed.
 * Follows the same pattern as consistency.ts and planning-harness.ts.
 */

import type {VideoPlan, VideoScene} from "../types";

// ── Beat classification keywords ────────────────────────────

export type EmotionalBeat =
  | "hook"
  | "tension"
  | "explanation"
  | "demonstration"
  | "reassurance"
  | "resolution"
  | "cta";

const HOOK_KEYWORDS = /千万别|千万不要|注意了|警惕|小心|你还在|90%的人|大多数人|别再|震惊|真相|误区|错了|原来|这样做|才是|才能|别中招|别被骗|其实很简单/;
const TENSION_KEYWORDS = /风险|危害|后果|严重|损失|陷阱|上当|受骗|忽视|忽略|问题|困扰/;
const DEMO_KEYWORDS = /步骤|第[一二三四五六七八九十\d]+步|点击|打开|设置|操作|扫码|输入|选择|按下/;
const EXPLAIN_KEYWORDS = /原因|原理|为什么|因为|科学|研究|专家|医生|其实|本质上|关键在于/;
const REASSURE_KEYWORDS = /放心|安心|简单|轻松|容易|不用担心|没关系|别怕|不难|一学就会|马上就能|几分钟|立刻见效/;
const RESOLUTION_KEYWORDS = /总结|记住|最后|总之|坚持|养成|习惯|受益|健康|幸福|美好/;
const CTA_KEYWORDS = /转发|分享|收藏|点赞|关注|评论|家人|老伴|朋友|受益|一起|明白吗|试试看|记住了吗|现在就做|别忘了|告诉你的/;

// ── Keyword extraction (reuses consistency.ts pattern) ──────

const STOP_PHRASES = new Set([
  "这个", "那个", "我们", "你们", "他们", "可以", "然后",
  "就是", "现在", "一下", "一个", "一种", "这样", "如果",
  "因为", "所以", "今天", "应该", "需要", "非常", "特别"
]);

const extractKeywords = (text: string): Set<string> => {
  const words = text
    .replace(/\s+/g, " ")
    .split(/[，。！？、；：,.!?/\n\r()\[\]（）【】]/)
    .flatMap((chunk) => chunk.trim().match(/[\u4e00-\u9fff]{2,6}/g) ?? [])
    .filter((w) => w.length >= 2 && !STOP_PHRASES.has(w));
  return new Set(words);
};

const jaccardSimilarity = (a: Set<string>, b: Set<string>): number => {
  if (a.size === 0 && b.size === 0) return 1;
  const intersection = [...a].filter((x) => b.has(x)).length;
  const union = new Set([...a, ...b]).size;
  return union === 0 ? 0 : intersection / union;
};

// ── Beat classification ─────────────────────────────────────

const classifyBeat = (scene: VideoScene, index: number, total: number): EmotionalBeat => {
  const text = `${scene.title} ${scene.summary} ${scene.voiceover}`;

  // Position-based overrides
  if (index === 0 && HOOK_KEYWORDS.test(text)) return "hook";
  if (index === total - 1 && CTA_KEYWORDS.test(text)) return "cta";
  if (index === total - 1 || index === total - 2) {
    if (RESOLUTION_KEYWORDS.test(text)) return "resolution";
  }

  // Content-based classification (priority order)
  if (TENSION_KEYWORDS.test(text) && index <= 1) return "tension";
  if (DEMO_KEYWORDS.test(text)) return "demonstration";
  if (EXPLAIN_KEYWORDS.test(text)) return "explanation";
  if (REASSURE_KEYWORDS.test(text)) return "reassurance";
  if (HOOK_KEYWORDS.test(text)) return "hook";
  if (CTA_KEYWORDS.test(text)) return "cta";

  return "explanation"; // default
};

// ── Types ───────────────────────────────────────────────────

export type TransitionQuality = "smooth" | "abrupt" | "redundant" | "n/a";

export type SceneContinuityCheck = {
  sceneId: string;
  inferredBeat: EmotionalBeat;
  transitionFromPrevious: TransitionQuality;
  informationDensity: "low" | "normal" | "high";
  issues: string[];
  suggestions: string[];
};

export type NarrativeContinuityReport = {
  overallArcValid: boolean;
  hasHook: boolean;
  hasResolution: boolean;
  hasCta: boolean;
  sceneChecks: SceneContinuityCheck[];
  globalIssues: string[];
  globalSuggestions: string[];
};

// ── Main assessment ─────────────────────────────────────────

export const assessNarrativeContinuity = (plan: VideoPlan): NarrativeContinuityReport => {
  const scenes = plan.scenes;
  const total = scenes.length;
  const sceneChecks: SceneContinuityCheck[] = [];
  const globalIssues: string[] = [];
  const globalSuggestions: string[] = [];

  let abruptCount = 0;
  let redundantCount = 0;

  for (let i = 0; i < total; i++) {
    const scene = scenes[i];
    const beat = classifyBeat(scene, i, total);
    const issues: string[] = [];
    const suggestions: string[] = [];

    // ── Transition analysis ──
    let transition: TransitionQuality = "n/a";
    if (i > 0) {
      const prevKeywords = extractKeywords(
        `${scenes[i - 1].title} ${scenes[i - 1].summary} ${scenes[i - 1].voiceover}`
      );
      const curKeywords = extractKeywords(
        `${scene.title} ${scene.summary} ${scene.voiceover}`
      );
      const sim = jaccardSimilarity(prevKeywords, curKeywords);

      if (sim < 0.08) {
        transition = "abrupt";
        abruptCount++;
        issues.push(`与上一场景内容关联度很低(${(sim * 100).toFixed(0)}%)，过渡突兀。`);
        suggestions.push("在旁白开头增加过渡句，衔接上一场景的要点。");
      } else if (sim > 0.55) {
        transition = "redundant";
        redundantCount++;
        issues.push(`与上一场景内容重复度高(${(sim * 100).toFixed(0)}%)，可能信息冗余。`);
        suggestions.push("精简重复内容，每个场景聚焦一个新要点。");
      } else {
        transition = "smooth";
      }
    }

    // ── Information density ──
    const voiceDensity = scene.voiceover.replace(/\s+/g, "").length / Math.max(scene.durationInSeconds, 1);
    let density: "low" | "normal" | "high" = "normal";
    if (voiceDensity > 9.5) {
      density = "high";
      issues.push("信息密度偏高，老年观众可能跟不上节奏。");
      suggestions.push("减少一句话或延长场景时长。");
    } else if (voiceDensity < 3.0 && scene.voiceover.length > 10) {
      density = "low";
      issues.push("信息密度偏低，场景可能显得空洞。");
      suggestions.push("补充一个实用要点或缩短场景时长。");
    }

    // ── Beat-specific checks ──
    if (i === 0 && beat !== "hook") {
      issues.push("开场缺少明确的钩子/痛点，可能无法在3秒内抓住注意力。");
      suggestions.push("用疑问句、数字或反常识开头。");
    }

    sceneChecks.push({
      sceneId: scene.id,
      inferredBeat: beat,
      transitionFromPrevious: transition,
      informationDensity: density,
      issues,
      suggestions
    });
  }

  // ── Global arc checks ──
  const beats = sceneChecks.map((c) => c.inferredBeat);
  const hasHook = beats[0] === "hook";
  const hasResolution = beats.includes("resolution");
  const hasCta = beats.includes("cta");

  if (!hasHook) {
    globalIssues.push("缺少开场钩子(hook)，前3秒抓不住老年观众。");
    globalSuggestions.push("第一个场景用痛点提问或数字警示开头。");
  }
  if (!hasResolution && total >= 4) {
    globalIssues.push("缺少总结/解决场景(resolution)，故事没有收尾感。");
    globalSuggestions.push("倒数第二个场景加入总结要点或习惯养成建议。");
  }
  if (!hasCta) {
    globalIssues.push("缺少行动号召(CTA)，转发/点赞引导不足。");
    globalSuggestions.push("最后一个场景加入'转发给家人'或'收藏起来'。");
  }
  if (abruptCount >= 2) {
    globalIssues.push(`${abruptCount}处场景过渡突兀，叙事不连贯。`);
    globalSuggestions.push("每个场景开头回顾上一场景要点，再引出新内容。");
  }
  if (redundantCount >= 2) {
    globalIssues.push(`${redundantCount}处场景内容重复，信息效率低。`);
    globalSuggestions.push("合并相似场景或让每个场景聚焦不同角度。");
  }

  const overallArcValid = hasHook && hasCta && abruptCount <= 1;

  return {
    overallArcValid,
    hasHook,
    hasResolution,
    hasCta,
    sceneChecks,
    globalIssues,
    globalSuggestions
  };
};
