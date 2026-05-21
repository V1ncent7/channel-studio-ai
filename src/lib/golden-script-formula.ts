/**
 * Golden Script Formula Validator
 *
 * Validates that a VideoPlan follows the proven 4-section structure
 * for Chinese elderly health/education short videos:
 *
 *   Hook      (0-3s)   — Counter-intuitive statement or pain point
 *   Resonance (3-15s)  — Emotional validation, "this is about me"
 *   Core Value (15-50s) — 3 actionable points, each backed by evidence
 *   CTA       (last 5s) — Single call to action (save OR share, not both)
 *
 * Returns a section-by-section validation report used in the review
 * pipeline and displayed in the workbench UI.
 */

import type {VideoPlan, VideoScene} from "../types";
import {getContentTypeProfile, type ContentType} from "./content-type-classifier";
import {
  pickCommentHookStrategy,
  renderCommentHookPromptClause,
  type CommentHookStrategyId
} from "./cta-strategies";

// ── Types ───────────────────────────────────────────────────────

export type ScriptSection = "hook" | "resonance" | "core_value" | "cta";

export type SectionCheck = {
  section: ScriptSection;
  label: string;
  timeRange: string;
  passed: boolean;
  sceneIds: string[];
  cumulativeDuration: number;
  issues: string[];
};

export type CoreValuePointCheck = {
  pointIndex: number;
  sceneId: string;
  hasActionableContent: boolean;
  bulletCount: number;
};

export type GoldenScriptReport = {
  score: number;
  sections: SectionCheck[];
  coreValuePoints: CoreValuePointCheck[];
  ctaType: "save" | "share" | "both" | "none";
  /** Expected CTA type based on content type — null if no content type provided */
  expectedCtaType: "save" | "share" | null;
  /** Whether the actual CTA matches what the content type expects */
  ctaAligned: boolean;
  totalDuration: number;
  passed: boolean;
  summary: string;
};

// ── Term lists ──────────────────────────────────────────────────

// Persona-aligned hook terms — the pool is deliberately broad so that
// "我爸/我妈" style hooks are ONE of many paths to a good score, not THE path.
const PERSONA_HOOK_TERMS = [
  // Industry insider framing
  "做了", "从业", "行业", "内部", "大健康",
  "踩过坑", "见过太多", "真相", "信息差", "不会告诉你",
  // Daughter / family framing (valid, but now diluted by other terms)
  "我爸", "我妈", "父母", "爸妈",
  // General authority & curiosity
  "其实", "但", "千万", "别", "注意", "问题", "困扰",
  "危险", "忽视", "你知道吗", "烦恼",
  // Evidence-based framing (new — expands scoring diversity)
  "验证过", "亲测", "数据", "发现", "调查",
  // Daily life observation framing (new)
  "菜市场", "药店", "社区", "体检", "换季"
];

const RESONANCE_TERMS = [
  "很多人", "很多长辈", "很多老人", "大家都", "都会",
  "你是不是也", "你有没有", "不知道有没有", "你肯定遇到过",
  "其实", "说的就是我", "太常见了", "身边的人", "周围的人",
  "都说", "常听到", "每个家庭",
  // Caregiving empathy (family + community — broad pool)
  "照顾", "陪伴", "担心", "心疼", "无奈", "不听劝",
  "操心", "放心不下", "爸妈", "父母", "家里老人",
  "社区", "邻居", "街坊", "朋友圈", "身边"
];

const ACTIONABLE_TERMS = [
  "第一", "第二", "第三", "一步", "两步", "三步",
  "首先", "然后", "最后", "接下来", "具体方法",
  "做法", "步骤", "要点", "技巧", "方法",
  "试试", "动手", "照着做", "跟着做"
];

const SAVE_CTA_TERMS = ["收藏", "先存", "备用", "照着做", "回头看", "跟着做"];
const SHARE_CTA_TERMS = ["转给", "发给", "家人", "家族群", "群里", "告诉"];

// ── Scene Bridge (Hook Agent) ──────────────────────────────────
//
// Phase 1 data-attribution report (data_analysis/phase1/report.md) found
// a universal viewer cliff at 15.8s — which maps cleanly onto the Scene 1
// → Scene 2 transition. The LLM-generated voiceover usually starts Scene 2
// with mild connectors like "首先" / "其次" / "那么", which fail to hold
// the attention of scrollers on WeChat 视频号.
//
// The fix is to require Scene 2 to open with a high-momentum bridge phrase
// that re-hooks viewers who are about to swipe. The list below is verified
// against high-retention creator patterns on 视频号.

/**
 * Approved high-momentum bridge phrases. Scene 2's voiceover SHOULD begin
 * with one of these (or a close equivalent) to defeat the 15.8s cliff.
 */
export const APPROVED_SCENE_BRIDGES: readonly string[] = [
  "但是",
  "关键在这里",
  "问题来了",
  "更让人意外的是",
  "重点来了",
  "很多人没想到",
  "注意了",
  "真正的关键",
  "先别急着做",
  "说到这你可能不信",
  // Common LLM-generated synonyms observed in production — same momentum,
  // different surface form. Whitelisting them spares a rewrite roundtrip.
  "好多人以为",
  "好多人都以为",
  "很多人以为",
  "很多人都以为",
  "很多中老年",
  "不少中老年",
  "不少老人",
  "其实很多人",
  "大多数人",
  "你可能不知道",
  "你知道吗",
  "你以为",
  "别以为",
  "其实啊",
  "见过没",
  "你见过"
];

/**
 * Weak Scene-2 openers observed in the Phase 1 losers. Flat/academic
 * connectors that telegraph a list and invite swipe-away.
 */
const WEAK_SCENE2_OPENERS: readonly string[] = [
  "首先",
  "其次",
  "再次",
  "然后",
  "接下来",
  "那么",
  "一方面",
  "另一方面",
  "下面",
  "此外"
];

/**
 * Scene 1 voiceover cap — roughly 4 seconds at the elderly 5.5 char/sec
 * pace. Keeps the hook crisp and leaves budget for Scene 2's bridge.
 * Referenced by upstream prompt builders (iterative-plan-agent.ts).
 */
export const SCENE1_MAX_CHARS = 22;

const countLeadingMatches = (text: string, terms: readonly string[]): string | null => {
  const trimmed = (text || "").trim();
  if (!trimmed) return null;
  // Check both the raw start and the start after a common opening quote
  const candidates = [trimmed, trimmed.replace(/^[「"'【\[（(]+/, "")];
  for (const candidate of candidates) {
    for (const term of terms) {
      if (candidate.startsWith(term)) return term;
    }
  }
  return null;
};

export type SceneBridgeCheck = {
  hasBridge: boolean;
  matchedBridge: string | null;
  weakOpener: string | null;
  suggestion: string | null;
};

/**
 * Check whether Scene 2's voiceover opens with an approved bridge phrase.
 * Returns an actionable suggestion when the bridge is missing.
 *
 * Pure function. Handles empty / missing inputs gracefully.
 */
export const validateSceneBridge = (
  scene1Voiceover: string,
  scene2Voiceover: string
): SceneBridgeCheck => {
  const matchedBridge = countLeadingMatches(scene2Voiceover, APPROVED_SCENE_BRIDGES);
  if (matchedBridge) {
    return {hasBridge: true, matchedBridge, weakOpener: null, suggestion: null};
  }

  const weakOpener = countLeadingMatches(scene2Voiceover, WEAK_SCENE2_OPENERS);

  // Build a concrete rewrite suggestion that preserves Scene 2 content
  const s2 = (scene2Voiceover || "").trim();
  const withoutWeak = weakOpener
    ? s2.replace(new RegExp(`^${weakOpener}[，,。\\s]*`), "").trim()
    : s2;
  const suggestedBridge = APPROVED_SCENE_BRIDGES[0]; // "但是" — safest default
  const suggestion = withoutWeak
    ? `${suggestedBridge}，${withoutWeak}`
    : `${suggestedBridge}，${s2}`;

  // Silence unused-parameter lint (scene1 is reserved for future semantic
  // bridging heuristics, e.g. checking topic continuity).
  void scene1Voiceover;

  return {
    hasBridge: false,
    matchedBridge: null,
    weakOpener,
    suggestion
  };
};

/**
 * Reusable LLM prompt clause enforcing the Scene 1 → Scene 2 bridge.
 * Drop this into the user prompt of any scene-generating call.
 */
export const renderBridgePromptClause = (): string => {
  const bridgeList = APPROVED_SCENE_BRIDGES.slice(0, 6).join("／");
  const weakList = ["首先", "其次", "那么", "接下来"].join("／");
  return [
    "SCENE BRIDGE REQUIREMENT (defeat the 15.8s retention cliff):",
    `- Scene 2 的 voiceover 必须以下列气势衔接词之一开头：${bridgeList}。`,
    `- 不要使用'${weakList}'等平铺直叙的连接词。`,
    `- Scene 1 的 voiceover 必须严格控制在 ${SCENE1_MAX_CHARS} 个汉字以内（约 4 秒），为 Scene 2 的衔接词留出情绪空间。`,
    "- Scene 2 的第一句要回应/反转 Scene 1 抛出的疑问，不要复述 Scene 1 的内容。"
  ].join("\n");
};

// ── End Scene Bridge (Hook Agent) ──────────────────────────────

// ── Helpers ─────────────────────────────────────────────────────

const includesAny = (text: string, terms: string[]): boolean => {
  return terms.some((term) => text.includes(term));
};

const sceneCopy = (scene: VideoScene): string => {
  return [scene.title, scene.summary, scene.voiceover, scene.bullets.join(" ")].join(" ");
};

// ── Section assignment ──────────────────────────────────────────

type SceneWithCumulative = {
  scene: VideoScene;
  startSec: number;
  endSec: number;
};

const buildTimeline = (scenes: VideoScene[]): SceneWithCumulative[] => {
  let cursor = 0;
  return scenes.map((scene) => {
    const entry = {scene, startSec: cursor, endSec: cursor + scene.durationInSeconds};
    cursor += scene.durationInSeconds;
    return entry;
  });
};

const assignSections = (
  timeline: SceneWithCumulative[]
): Map<ScriptSection, SceneWithCumulative[]> => {
  const result = new Map<ScriptSection, SceneWithCumulative[]>([
    ["hook", []],
    ["resonance", []],
    ["core_value", []],
    ["cta", []]
  ]);

  if (timeline.length === 0) return result;

  // Last scene is always CTA
  const lastEntry = timeline[timeline.length - 1];

  for (const entry of timeline) {
    if (entry === lastEntry && timeline.length > 1) {
      result.get("cta")!.push(entry);
    } else if (entry.endSec <= 4) {
      // Scenes ending within first ~4 seconds → hook
      result.get("hook")!.push(entry);
    } else if (entry.startSec < 16 && entry.endSec <= 18) {
      // Scenes roughly in 3-15s range → resonance
      result.get("resonance")!.push(entry);
    } else {
      // Everything in the middle → core value
      result.get("core_value")!.push(entry);
    }
  }

  // Ensure at least one hook scene (always scene 1)
  if (result.get("hook")!.length === 0 && timeline.length > 0) {
    const first = result.get("resonance")!.shift() ?? result.get("core_value")!.shift();
    if (first) result.get("hook")!.push(first);
  }

  return result;
};

// ── Section validators ──────────────────────────────────────────

const checkHook = (entries: SceneWithCumulative[]): SectionCheck => {
  const sceneIds = entries.map((e) => e.scene.id);
  const duration = entries.reduce((sum, e) => sum + e.scene.durationInSeconds, 0);
  const issues: string[] = [];

  if (entries.length === 0) {
    issues.push("缺少钩子场景。第一个场景应在3秒内抛出痛点或反常识结论。");
  } else if (duration > 5) {
    issues.push(`钩子耗时 ${duration.toFixed(1)}s，建议控制在3-4秒以内。`);
  }

  if (entries.length > 0) {
    const copy = entries.map((e) => sceneCopy(e.scene)).join(" ");
    if (!includesAny(copy, PERSONA_HOOK_TERMS)) {
      issues.push("钩子缺少人设关键词（行业视角/女儿视角/痛点触发），开头吸引力和人设辨识度可能不足。");
    }
  }

  return {
    section: "hook",
    label: "钩子 Hook",
    timeRange: "0-3s",
    passed: issues.length === 0,
    sceneIds,
    cumulativeDuration: duration,
    issues
  };
};

const checkResonance = (entries: SceneWithCumulative[]): SectionCheck => {
  const sceneIds = entries.map((e) => e.scene.id);
  const duration = entries.reduce((sum, e) => sum + e.scene.durationInSeconds, 0);
  const issues: string[] = [];

  if (entries.length === 0) {
    issues.push("缺少共鸣段。在钩子之后应有1-2个场景让观众感到\"说的就是我\"。");
  } else {
    const copy = entries.map((e) => sceneCopy(e.scene)).join(" ");
    if (!includesAny(copy, RESONANCE_TERMS)) {
      issues.push("共鸣段缺少\"很多人/你是不是也/太常见了\"等共鸣表达。");
    }
  }

  return {
    section: "resonance",
    label: "共鸣 Resonance",
    timeRange: "3-15s",
    passed: issues.length === 0,
    sceneIds,
    cumulativeDuration: duration,
    issues
  };
};

const checkCoreValue = (entries: SceneWithCumulative[]): {
  section: SectionCheck;
  points: CoreValuePointCheck[];
} => {
  const sceneIds = entries.map((e) => e.scene.id);
  const duration = entries.reduce((sum, e) => sum + e.scene.durationInSeconds, 0);
  const issues: string[] = [];

  // Count actionable points
  const points: CoreValuePointCheck[] = entries.map((entry, i) => {
    const copy = sceneCopy(entry.scene);
    return {
      pointIndex: i + 1,
      sceneId: entry.scene.id,
      hasActionableContent: includesAny(copy, ACTIONABLE_TERMS) || entry.scene.bullets.length >= 1,
      bulletCount: entry.scene.bullets.length
    };
  });

  const actionableCount = points.filter((p) => p.hasActionableContent).length;

  if (entries.length === 0) {
    issues.push("缺少干货段。视频主体应包含2-4个具体可执行的要点。");
  } else if (actionableCount < 2) {
    issues.push(`干货段只有 ${actionableCount} 个可操作要点，建议至少包含2-3个。`);
  }

  if (entries.length > 0 && duration < 25) {
    issues.push(`干货段仅 ${duration.toFixed(1)}s，核心内容可能不够充实，建议至少25秒。`);
  }

  return {
    section: {
      section: "core_value",
      label: "干货 Core Value",
      timeRange: "15-70s",
      passed: issues.length === 0,
      sceneIds,
      cumulativeDuration: duration,
      issues
    },
    points
  };
};

const checkCTA = (entries: SceneWithCumulative[]): {
  section: SectionCheck;
  ctaType: "save" | "share" | "both" | "none";
} => {
  const sceneIds = entries.map((e) => e.scene.id);
  const duration = entries.reduce((sum, e) => sum + e.scene.durationInSeconds, 0);
  const issues: string[] = [];
  const copy = entries.map((e) => sceneCopy(e.scene)).join(" ");

  const hasSave = includesAny(copy, SAVE_CTA_TERMS);
  const hasShare = includesAny(copy, SHARE_CTA_TERMS);

  let ctaType: "save" | "share" | "both" | "none" = "none";
  if (hasSave && hasShare) {
    ctaType = "both";
    issues.push("CTA同时包含收藏和转发，建议只选一个以提高执行率。");
  } else if (hasSave) {
    ctaType = "save";
  } else if (hasShare) {
    ctaType = "share";
  } else {
    ctaType = "none";
    issues.push("结尾缺少明确的CTA（收藏/转发/照着做），建议补充。");
  }

  if (entries.length === 0) {
    issues.push("缺少CTA场景。最后一个场景应包含行动号召。");
  } else if (duration > 8) {
    issues.push(`CTA场景 ${duration.toFixed(1)}s 偏长，建议控制在5秒以内。`);
  }

  return {
    section: {
      section: "cta",
      label: "行动号召 CTA",
      timeRange: "最后5s",
      passed: issues.length === 0,
      sceneIds,
      cumulativeDuration: duration,
      issues
    },
    ctaType
  };
};

// ── Main validator ──────────────────────────────────────────────

export const validateGoldenScriptFormula = (
  plan: VideoPlan,
  contentType?: ContentType
): GoldenScriptReport => {
  const timeline = buildTimeline(plan.scenes);
  const sectionMap = assignSections(timeline);

  const hookCheck = checkHook(sectionMap.get("hook")!);
  const resonanceCheck = checkResonance(sectionMap.get("resonance")!);
  const coreValueResult = checkCoreValue(sectionMap.get("core_value")!);
  const ctaResult = checkCTA(sectionMap.get("cta")!);

  // CTA alignment check: does the actual CTA match the content type's preference?
  const expectedCtaType = contentType
    ? getContentTypeProfile(contentType).ctaPreference
    : null;
  const ctaAligned = expectedCtaType === null
    || ctaResult.ctaType === expectedCtaType
    || ctaResult.ctaType === "none"; // don't double-penalize missing CTA
  if (!ctaAligned && ctaResult.ctaType !== "none") {
    const expectedLabel = expectedCtaType === "save" ? "收藏/照着做" : "转给家人/发群里";
    const actualLabel = ctaResult.ctaType === "save" ? "收藏" : "转发";
    ctaResult.section.issues.push(
      `当前内容类型(${contentType})建议使用「${expectedLabel}」CTA，但实际是「${actualLabel}」。`
    );
    ctaResult.section.passed = false;
  }

  const sections = [hookCheck, resonanceCheck, coreValueResult.section, ctaResult.section];
  const passedCount = sections.filter((s) => s.passed).length;
  const totalDuration = timeline.length > 0
    ? timeline[timeline.length - 1].endSec
    : 0;

  // Score: base 60, +10 per passed section
  const score = Math.min(100, 60 + passedCount * 10);

  const allIssues = sections.flatMap((s) => s.issues);
  const summary = allIssues.length === 0
    ? "脚本完整符合黄金公式（钩子→共鸣→干货→CTA），结构优秀。"
    : `黄金公式检查发现 ${allIssues.length} 个问题：${allIssues[0]}`;

  return {
    score,
    sections,
    coreValuePoints: coreValueResult.points,
    ctaType: ctaResult.ctaType,
    expectedCtaType,
    ctaAligned,
    totalDuration,
    passed: passedCount === 4,
    summary
  };
};

// ── CTA Strategy (Share-Value Agent) ──
//
// The commentHookQuestion field on VideoPlan is the seed question that
// gets pinned under the video to spark comments and lift engagement
// signals. Phase 1 data showed those questions were weak and generic
// ("你清明打算去哪踏青呀？"), so we route them through a deterministic
// strategy picker.
//
// Prompt-building sites (openai.ts / iterative-plan-agent.ts) can call
// `buildCommentHookPromptSection(topic)` to get a drop-in Prompt fragment
// that steers the LLM toward one of the registered comment-hook
// strategies (family_poll_v1 / regret_share_v1 / scenario_choice_v1).
// Observability can log the chosen strategy id alongside the plan.

export type CommentHookPromptResult = {
  strategyId: CommentHookStrategyId;
  promptSection: string;
};

export const buildCommentHookPromptSection = (topic: string): CommentHookPromptResult => {
  const strategyId = pickCommentHookStrategy(topic);
  const promptSection = renderCommentHookPromptClause(strategyId, topic);
  return {strategyId, promptSection};
};

