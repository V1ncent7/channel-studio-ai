/**
 * Platform Adapter — multi-platform scoring and prompt briefs for
 * WeChat Video Channels, Douyin, and Kuaishou.
 *
 * Each platform has distinct audience behavior, algorithm preferences,
 * and content norms. The adapter provides:
 * - Platform-specific system prompt briefs
 * - Platform fit scoring heuristics
 * - Format and length guidance
 */

import {resolveElderContentPreset} from "./elder-content";
import {resolveTopicTemplate} from "./topic-templates";
import type {PlatformFitReport, VideoDraft} from "../types";
import {assessWechatVideoChannelFit, WECHAT_VIDEO_CHANNEL_BRIEF} from "./wechat-video-channel";

// ── Platform Types ──────────────────────────────────────────

export type PlatformId = "wechat" | "douyin" | "kuaishou";

export type PlatformProfile = {
  id: PlatformId;
  label: string;
  brief: string;
  idealSceneCount: [number, number];
  idealSceneDuration: [number, number];
  idealTitleLength: [number, number];
  hookMaxChars: number;
  preferredCtaStyle: string;
  algorithmNotes: string;
};

// ── Platform Profiles ───────────────────────────────────────

const PLATFORM_PROFILES: Record<PlatformId, PlatformProfile> = {
  wechat: {
    id: "wechat",
    label: "微信视频号",
    brief: WECHAT_VIDEO_CHANNEL_BRIEF,
    idealSceneCount: [5, 7],
    idealSceneDuration: [4.4, 6.4],
    idealTitleLength: [8, 26],
    hookMaxChars: 28,
    preferredCtaStyle: "收藏/转发给家人/发到群里",
    algorithmNotes: "社交推荐为主，完播率+互动率（收藏>转发>评论）驱动推荐。熟人信任链传播。"
  },
  douyin: {
    id: "douyin",
    label: "抖音",
    brief: [
      "Target platform: Douyin (抖音) for older Chinese viewers.",
      "Douyin's algorithm heavily weights completion rate and replay rate.",
      "The first 3 seconds MUST hook attention — use a surprising fact, question, or visual contrast.",
      "Pacing should be slightly faster than WeChat: get to the point immediately.",
      "Use numbered lists and clear structure — the algorithm favors 'organized' content.",
      "End with an engagement hook: ask a question, invite comments, or tease the next video.",
      "Douyin favors series content — include series branding when possible.",
      "Hashtags matter: include 2-3 relevant tags in the description.",
      "Avoid slow intros — Douyin users swipe within 1-2 seconds if not hooked."
    ].join("\n"),
    idealSceneCount: [4, 6],
    idealSceneDuration: [3.5, 5.5],
    idealTitleLength: [6, 22],
    hookMaxChars: 22,
    preferredCtaStyle: "评论区留言/关注看下一条/双击收藏",
    algorithmNotes: "算法推荐为主，完播率+重播率权重最高。标签匹配+互动率（评论>点赞>收藏）驱动流量池晋升。"
  },
  kuaishou: {
    id: "kuaishou",
    label: "快手",
    brief: [
      "Target platform: Kuaishou (快手) for older Chinese viewers.",
      "Kuaishou emphasizes authenticity and community trust over polish.",
      "Content should feel relatable, down-to-earth, and neighborly — avoid overly commercial production.",
      "The audience values sincerity over spectacle. Warm, conversational tone works best.",
      "Kuaishou users are highly loyal — series content and recurring personalities build strong followings.",
      "Community interaction is key: respond to comments, reference viewer questions.",
      "Show real scenarios over staged perfection — slight imperfection reads as authentic.",
      "End with a personal, warm CTA: '觉得有用就点个关注，下次继续聊'.",
      "Kuaishou's older demographic skews toward practical, actionable health and life advice."
    ].join("\n"),
    idealSceneCount: [4, 7],
    idealSceneDuration: [4.0, 6.0],
    idealTitleLength: [8, 24],
    hookMaxChars: 26,
    preferredCtaStyle: "点关注不迷路/觉得有用双击/老铁们评论区聊聊",
    algorithmNotes: "社区推荐+算法混合，粉丝粘性权重高。互动率（评论>关注>双击）和完播率并重。"
  }
};

// ── Public API ──────────────────────────────────────────────

export const getPlatformProfile = (platformId: PlatformId): PlatformProfile => {
  return PLATFORM_PROFILES[platformId];
};

export const getAllPlatformIds = (): PlatformId[] => {
  return Object.keys(PLATFORM_PROFILES) as PlatformId[];
};

export const getPlatformBrief = (platformId: PlatformId): string => {
  return PLATFORM_PROFILES[platformId].brief;
};

// ── Shared scoring helpers ──────────────────────────────────

const clampScore = (score: number): number => Math.max(0, Math.min(100, Math.round(score)));
const includesAny = (text: string, terms: string[]): boolean => terms.some((t) => text.includes(t));
const average = (values: number[]): number =>
  values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length;

// ── Term banks ──────────────────────────────────────────────

const BENEFIT_TERMS = ["省心", "省事", "放心", "安心", "少跑", "更快", "更方便", "少记", "少点", "一步", "舒服", "健康", "养生", "调理"];
const STEP_TERMS = ["第一", "第二", "第三", "一步", "两步", "三步", "先", "再", "最后"];
const FEAR_TERMS = ["立刻", "马上", "千万别", "吓人", "崩溃", "后果严重", "致命", "包治", "根治", "神药"];
const DAILY_LIFE_TERMS = ["手机", "家人", "客厅", "厨房", "提醒", "药盒", "社区", "公园", "散步", "喝茶", "早起", "晚饭"];

const DOUYIN_HOOK_TERMS = ["你知道吗", "万万没想到", "原来", "真相", "揭秘", "99%的人", "竟然", "居然", "反转", "颠覆"];
const DOUYIN_ENGAGEMENT_TERMS = ["评论", "你怎么看", "留言", "告诉我", "你也试试", "关注", "下一条", "系列"];
const KUAISHOU_TRUST_TERMS = ["老铁", "兄弟姐妹", "咱们", "实话", "亲身", "真实", "试过", "管用", "好使"];
const KUAISHOU_CTA_TERMS = ["关注", "双击", "老铁", "点个赞", "下次继续", "不迷路"];

// ── Douyin Fit Assessment ───────────────────────────────────

const assessDouyinFit = (draft: VideoDraft): PlatformFitReport => {
  const profile = PLATFORM_PROFILES.douyin;
  const title = draft.plan.title.trim();
  const hook = draft.plan.hook.trim();
  const cta = draft.plan.callToAction.trim();
  const allCopy = [
    title, draft.plan.subtitle, hook, cta,
    ...draft.plan.scenes.flatMap((s) => [s.title, s.summary, s.voiceover, s.bullets.join(" ")])
  ].join(" ");

  let score = 78;
  const strengths: string[] = [];
  const risks: string[] = [];
  const recommendations: string[] = [];

  // Scene count
  const [minScenes, maxScenes] = profile.idealSceneCount;
  if (draft.plan.scenes.length >= minScenes && draft.plan.scenes.length <= maxScenes) {
    score += 5;
    strengths.push("场景数量适合抖音的快节奏浏览习惯。");
  } else {
    score -= 5;
    risks.push(`场景数量偏离抖音最佳范围（${minScenes}-${maxScenes}段）。`);
    recommendations.push(`调整到 ${minScenes}-${maxScenes} 个场景，节奏更紧凑。`);
  }

  // Scene duration
  const avgDuration = average(draft.plan.scenes.map((s) => s.durationInSeconds));
  const [minDur, maxDur] = profile.idealSceneDuration;
  if (avgDuration >= minDur && avgDuration <= maxDur) {
    score += 4;
    strengths.push("单场景节奏适合抖音的快速消费模式。");
  } else {
    score -= 4;
    risks.push("场景节奏偏慢，抖音用户可能提前划走。");
    recommendations.push(`单场景控制在 ${minDur}-${maxDur} 秒，保持紧凑。`);
  }

  // Hook strength — Douyin requires ultra-strong hooks
  if (hook.length <= profile.hookMaxChars && includesAny(hook, [...DOUYIN_HOOK_TERMS, ...BENEFIT_TERMS])) {
    score += 8;
    strengths.push("开头钩子有冲击力，符合抖音前3秒留人的要求。");
  } else {
    score -= 8;
    risks.push("开头钩子不够有冲击力，抖音用户1-2秒内就会划走。");
    recommendations.push("开头用反常识、提问或数据冲击，3秒内必须抓住注意力。");
  }

  // Title
  const [minTitle, maxTitle] = profile.idealTitleLength;
  if (title.length >= minTitle && title.length <= maxTitle) {
    score += 4;
    strengths.push("标题长度适合抖音展示，信息密度高。");
  } else {
    score -= 3;
    risks.push("标题偏长或偏短，影响抖音信息流展示效果。");
  }

  // CTA — Douyin prefers engagement hooks
  if (includesAny(cta, DOUYIN_ENGAGEMENT_TERMS)) {
    score += 6;
    strengths.push("结尾有互动引导，有利于抖音评论区活跃度。");
  } else {
    score -= 5;
    risks.push("结尾缺少评论/关注引导，不利于抖音互动率。");
    recommendations.push("结尾加上提问或引导评论的话术，提升互动率。");
  }

  // Step structure
  if (draft.plan.scenes.some((s) => includesAny(s.voiceover, STEP_TERMS))) {
    score += 4;
    strengths.push("内容有步骤结构，抖音算法偏好有组织的内容。");
  }

  // Fear terms penalty
  if (includesAny(allCopy, FEAR_TERMS)) {
    score -= 6;
    risks.push("文案有夸张表达，可能触发抖音平台审核。");
    recommendations.push("去掉夸张恐吓词，抖音对健康类内容审核严格。");
  }

  // Consistency
  const avgConsistency = average(draft.sceneReviews.map((r) => r.consistency.score));
  if (avgConsistency >= 84) {
    score += 5;
    strengths.push("音画一致性好，有利于完播率和重播率。");
  } else if (avgConsistency < 76) {
    score -= 6;
    risks.push("音画一致性偏弱，影响完播率。");
  }

  return {
    score: clampScore(score),
    strengths: [...new Set(strengths)].slice(0, 4),
    risks: [...new Set(risks)].slice(0, 4),
    recommendations: [...new Set(recommendations)].slice(0, 4)
  };
};

// ── Kuaishou Fit Assessment ─────────────────────────────────

const assessKuaishouFit = (draft: VideoDraft): PlatformFitReport => {
  const profile = PLATFORM_PROFILES.kuaishou;
  const title = draft.plan.title.trim();
  const hook = draft.plan.hook.trim();
  const cta = draft.plan.callToAction.trim();
  const allCopy = [
    title, draft.plan.subtitle, hook, cta,
    ...draft.plan.scenes.flatMap((s) => [s.title, s.summary, s.voiceover, s.bullets.join(" ")])
  ].join(" ");

  let score = 80;
  const strengths: string[] = [];
  const risks: string[] = [];
  const recommendations: string[] = [];

  // Scene count
  const [minScenes, maxScenes] = profile.idealSceneCount;
  if (draft.plan.scenes.length >= minScenes && draft.plan.scenes.length <= maxScenes) {
    score += 4;
    strengths.push("场景数量适合快手的社区内容风格。");
  } else {
    score -= 4;
    risks.push(`场景数量偏离快手最佳范围（${minScenes}-${maxScenes}段）。`);
  }

  // Scene duration
  const avgDuration = average(draft.plan.scenes.map((s) => s.durationInSeconds));
  const [minDur, maxDur] = profile.idealSceneDuration;
  if (avgDuration >= minDur && avgDuration <= maxDur) {
    score += 4;
    strengths.push("单场景时长适中，符合快手用户的观看习惯。");
  } else {
    score -= 3;
    risks.push("场景节奏可能不太适合快手用户的观看习惯。");
  }

  // Authenticity and warmth — Kuaishou core value
  if (includesAny(allCopy, KUAISHOU_TRUST_TERMS) || includesAny(allCopy, DAILY_LIFE_TERMS)) {
    score += 8;
    strengths.push("内容有接地气的生活感和信任感，符合快手社区风格。");
  } else {
    score -= 6;
    risks.push("内容偏商业化或过于精致，快手用户更偏好真实接地气的内容。");
    recommendations.push("增加生活化场景和口语化表达，让内容更有邻里感。");
  }

  // Hook — Kuaishou prefers warm, relatable hooks
  if (hook.length <= profile.hookMaxChars && includesAny(hook, [...DAILY_LIFE_TERMS, ...BENEFIT_TERMS])) {
    score += 5;
    strengths.push("开头亲切自然，容易让快手用户产生信任感。");
  } else {
    score -= 4;
    risks.push("开头不够亲切自然，快手用户偏好生活化的切入方式。");
    recommendations.push("开头用聊天式语气，像邻居分享经验一样。");
  }

  // CTA
  if (includesAny(cta, KUAISHOU_CTA_TERMS)) {
    score += 6;
    strengths.push("结尾引导符合快手用户习惯，有利于粉丝留存。");
  } else {
    score -= 4;
    risks.push("结尾缺少快手风格的关注/双击引导。");
    recommendations.push("加上\"觉得有用就点个关注\"这类快手风格的引导。");
  }

  // Fear terms
  if (includesAny(allCopy, FEAR_TERMS)) {
    score -= 6;
    risks.push("文案有夸张表达，与快手真诚风格冲突。");
    recommendations.push("换成温和建议型表达，保持快手社区的信任感。");
  }

  // Consistency
  const avgConsistency = average(draft.sceneReviews.map((r) => r.consistency.score));
  if (avgConsistency >= 82) {
    score += 5;
    strengths.push("音画一致性稳定，有利于完播和粉丝信任。");
  } else if (avgConsistency < 74) {
    score -= 6;
    risks.push("音画一致性偏弱，影响观感信任度。");
  }

  return {
    score: clampScore(score),
    strengths: [...new Set(strengths)].slice(0, 4),
    risks: [...new Set(risks)].slice(0, 4),
    recommendations: [...new Set(recommendations)].slice(0, 4)
  };
};

// ── Unified Assessment ──────────────────────────────────────

export const assessPlatformFit = (
  draft: VideoDraft,
  platformId: PlatformId = "wechat"
): PlatformFitReport => {
  switch (platformId) {
    case "wechat":
      return assessWechatVideoChannelFit(draft);
    case "douyin":
      return assessDouyinFit(draft);
    case "kuaishou":
      return assessKuaishouFit(draft);
  }
};

/**
 * Assess fit across all platforms and return a map of reports.
 */
export const assessAllPlatformsFit = (
  draft: VideoDraft
): Record<PlatformId, PlatformFitReport> => {
  return {
    wechat: assessPlatformFit(draft, "wechat"),
    douyin: assessPlatformFit(draft, "douyin"),
    kuaishou: assessPlatformFit(draft, "kuaishou")
  };
};
