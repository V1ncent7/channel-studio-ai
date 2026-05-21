import {resolveElderContentPreset} from "./elder-content";
import {resolveTopicTemplate} from "./topic-templates";
import type {PlatformFitReport, VideoDraft} from "../types";

const BENEFIT_TERMS = ["省心", "省事", "放心", "安心", "少跑", "更快", "更方便", "少记", "少点", "一步", "舒服", "健康", "养生", "调理"];
const SHARE_TERMS = ["收藏", "转给", "发给", "家人", "家族群", "群里", "备用"];
const STEP_TERMS = ["第一", "第二", "第三", "一步", "两步", "三步", "先", "再", "最后"];
const FAMILY_EMOTION_TERMS = ["陪家人", "家人安心", "让孩子", "少担心", "孩子放心", "家人更", "给家人", "一家人", "家人健康", "多陪", "少操心", "放心"];
const GOLDEN_TIME_TERMS = ["早上", "早起", "睡前", "晚上", "今晚", "明天", "每天", "起床", "饭后"];
const FEAR_TERMS = ["立刻", "马上", "千万别", "吓人", "崩溃", "后果严重", "致命", "包治", "根治", "神药"];
const DAILY_LIFE_TERMS = ["手机", "家人", "客厅", "厨房", "提醒", "视频通话", "来电", "挂号", "药盒", "社区", "公园", "踏青", "散步", "喝茶", "早起", "晚饭", "菊花", "艾草"];

export const WECHAT_VIDEO_CHANNEL_BRIEF = [
  "Target platform: WeChat Video Channel for older Chinese viewers.",
  "Optimize for familiar life scenarios, low cognitive load, and easy family sharing.",
  "The first scene must reveal the practical benefit within roughly 3 seconds.",
  "Each scene should teach only one action, one reminder, or one reassurance point.",
  "Prefer calm, trustworthy phrasing over hype, internet slang, or fear.",
  "End with a soft call to action that encourages 收藏、转给家人、发到群里、回头照着做."
].join("\n");

const clampScore = (score: number): number => {
  return Math.max(0, Math.min(100, Math.round(score)));
};

const includesAny = (text: string, terms: string[]): boolean => {
  return terms.some((term) => text.includes(term));
};

const average = (values: number[]): number => {
  if (values.length === 0) {
    return 0;
  }

  return values.reduce((total, value) => total + value, 0) / values.length;
};

export const assessWechatVideoChannelFit = (draft: VideoDraft): PlatformFitReport => {
  const template = resolveTopicTemplate(draft.topicTemplateId);
  const preset = resolveElderContentPreset(draft.contentPresetId);
  const title = draft.plan.title.trim();
  const hook = draft.plan.hook.trim();
  const cta = draft.plan.callToAction.trim();
  const allCopy = [
    title,
    draft.plan.subtitle,
    hook,
    cta,
    ...draft.plan.scenes.flatMap((scene) => [scene.title, scene.summary, scene.voiceover, scene.bullets.join(" ")])
  ].join(" ");

  let score = 80;
  const strengths: string[] = [];
  const risks: string[] = [];
  const recommendations: string[] = [];

  if (draft.plan.scenes.length >= 5 && draft.plan.scenes.length <= 7) {
    score += 5;
    strengths.push("场景数量控制在 5 到 7 段，更适合视频号短视频的阅读节奏。");
  } else {
    score -= 5;
    risks.push("场景数量偏离 5 到 7 段，容易影响短视频节奏和完播。");
    recommendations.push("尽量把整条片子收拢到 5 到 7 个场景。");
  }

  const avgSceneDuration = average(draft.plan.scenes.map((scene) => scene.durationInSeconds));
  if (avgSceneDuration >= 4.4 && avgSceneDuration <= 6.4) {
    score += 4;
    strengths.push("单场景时长较稳，长辈更容易跟上字幕和旁白。");
  } else {
    score -= 4;
    risks.push("单场景时长偏长或偏短，可能影响读字幕和看动作。");
    recommendations.push("把单场景时长尽量控制在 4.5 到 6.5 秒左右。");
  }

  if (title.length >= 8 && title.length <= 26 && includesAny(title, [...BENEFIT_TERMS, ...STEP_TERMS])) {
    score += 6;
    strengths.push("标题兼顾了具体收益和步骤感，比较符合长辈“先看有没有用”的判断方式。");
  } else {
    score -= 6;
    risks.push("标题的具体收益或步骤感还不够强，首屏吸引力偏弱。");
    recommendations.push("标题里尽量出现明确收益词或“几步学会”这类表达。");
  }

  if (hook.length <= 28 && includesAny(hook, [...DAILY_LIFE_TERMS, ...BENEFIT_TERMS])) {
    score += 4;
    strengths.push("开头钩子比较生活化，容易让长辈快速对号入座。");
  } else {
    score -= 4;
    risks.push("开头钩子不够生活化，用户可能不容易马上意识到和自己有关。");
    recommendations.push("开头前一句优先说生活困扰或眼前收益。");
  }

  if (includesAny(cta, SHARE_TERMS)) {
    score += 6;
    strengths.push("结尾带有收藏或转发给家人的动作提示，更符合微信生态。");
  } else {
    score -= 5;
    risks.push("结尾还缺少“收藏 / 转给家人 / 发群里”这类微信内传播动作。");
    recommendations.push("把 CTA 改成更适合微信视频号的收藏或转发提示。");
  }

  const firstScene = draft.plan.scenes[0];
  if (
    firstScene &&
    includesAny(`${firstScene.title} ${firstScene.summary} ${firstScene.voiceover}`, [
      ...BENEFIT_TERMS,
      ...DAILY_LIFE_TERMS,
      ...STEP_TERMS
    ])
  ) {
    score += 5;
    strengths.push("首场景能较快说明问题和收益，开头效率较高。");
  } else {
    score -= 5;
    risks.push("首场景还不够快地交代问题和收益。");
    recommendations.push("首场景尽量在一句话里说清楚“谁遇到什么麻烦、马上能得到什么帮助”。");
  }

  if (draft.plan.scenes.some((scene) => includesAny(scene.voiceover, STEP_TERMS))) {
    score += 4;
    strengths.push("旁白带有步骤词，比较适合教学和便民类内容。");
  } else {
    score -= 3;
    risks.push("整条片子步骤感不够明显，长辈照着做时会偏吃力。");
    recommendations.push("至少在两个场景里明确使用”先、再、最后”或”一步、两步”之类提示。");
  }

  // Emotional priming in scenes 4-5 (pre-CTA family triggers)
  const preCTAScenes = draft.plan.scenes.slice(3, 5);
  const hasEmotionalPriming = preCTAScenes.some((scene) =>
    includesAny(`${scene.voiceover} ${scene.summary}`, FAMILY_EMOTION_TERMS)
  );
  if (hasEmotionalPriming) {
    score += 5;
    strengths.push("CTA前有家人情感铺垫，更容易触发转发意愿。");
  } else {
    score -= 3;
    risks.push("CTA前缺少家人情感铺垫，转发动力可能不足。");
    recommendations.push("在第4或第5个场景加入家人相关的情感触发语。");
  }

  // Golden time framing (breakfast/dinner viewing context)
  if (draft.plan.scenes.some((scene) => includesAny(scene.voiceover, GOLDEN_TIME_TERMS))) {
    score += 3;
    strengths.push("旁白有时间场景提示，方便长辈代入收看习惯。");
  }

  // Ultra-concise hook bonus
  if (hook.length <= 22) {
    score += 2;
    strengths.push("钩子文案极简，首屏冲击力更强。");
  }

  const averageConsistency = average(draft.sceneReviews.map((review) => review.consistency.score));
  if (averageConsistency >= 84) {
    score += 6;
    strengths.push("音画一致性较稳，更容易形成可信感。");
  } else if (averageConsistency < 76) {
    score -= 8;
    risks.push("音画一致性偏弱，成片容易像“旁白和画面各说各的”。");
    recommendations.push("优先修正最低分场景，让画面和旁白里的同一人物、动作、物件对齐。");
  }

  if (template.contentPresetId === preset.id) {
    score += 3;
    strengths.push("选题模板和内容路线匹配，整体调性更统一。");
  } else {
    score -= 2;
    risks.push("当前选题模板和内容路线不完全一致，可能削弱脚本稳定性。");
  }

  if (includesAny(allCopy, FEAR_TERMS)) {
    score -= 8;
    risks.push("文案里出现了偏夸张或高压的词，不太适合银龄用户的可信表达。");
    recommendations.push("删掉夸张恐吓式表达，改成提醒型、陪伴型语气。");
  }

  if (!draft.plan.scenes.some((scene) => includesAny(scene.summary + scene.voiceover, DAILY_LIFE_TERMS))) {
    score -= 5;
    risks.push("生活化细节不够，用户不容易代入自己的日常。");
    recommendations.push("每条视频至少保留 2 个具体生活场景或家庭物件。");
  }

  if (strengths.length === 0) {
    strengths.push("当前脚本已经具备基本的银龄向结构，可以继续围绕微信生态做细化。");
  }

  if (risks.length === 0) {
    risks.push("暂未发现明显的平台风险，当前更适合直接看关键节点复核。");
  }

  if (recommendations.length === 0) {
    recommendations.push("优先继续保持实用、温和、可转发的表达方式。");
  }

  return {
    score: clampScore(score),
    strengths: [...new Set(strengths)].slice(0, 4),
    risks: [...new Set(risks)].slice(0, 4),
    recommendations: [...new Set(recommendations)].slice(0, 4)
  };
};
