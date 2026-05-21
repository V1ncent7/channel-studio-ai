import {resolveElderContentPreset} from "./elder-content";
import type {
  SceneConsistencyReport,
  SceneReview,
  SceneAssetSyncState,
  VideoDraft,
  VideoScene
} from "../types";

const DOMAIN_TERMS = [
  "老人",
  "长辈",
  "父母",
  "奶奶",
  "爷爷",
  "阿姨",
  "叔叔",
  "家人",
  "子女",
  "孙女",
  "孙子",
  "家庭",
  "客厅",
  "厨房",
  "卧室",
  "社区",
  "医院",
  "药盒",
  "水杯",
  "公园",
  "菜市场",
  "手机",
  "智能手机",
  "屏幕",
  "按钮",
  "界面",
  "语音助手",
  "语音",
  "提醒",
  "设置",
  "点击",
  "打开",
  "拨打",
  "视频通话",
  "二维码",
  "验证码",
  "来电",
  "短信",
  "转账",
  "防诈",
  "挂号",
  "医保",
  "公交",
  "缴费",
  "陪伴",
  "关怀",
  "散步",
  "吃药",
  "睡眠",
  "喝水"
];

const GENERIC_VISUAL_TERMS = [
  "温暖",
  "商业",
  "高级",
  "高级感",
  "高质感",
  "电影感",
  "写实",
  "暖光",
  "柔光",
  "构图",
  "镜头感",
  "高级商业摄影"
];

const ELDERLY_TERMS = ["老人", "长辈", "父母", "奶奶", "爷爷", "阿姨", "叔叔", "中老年", "老年"];
const DEVICE_TERMS = ["手机", "智能手机", "屏幕", "按钮", "界面", "App", "设置", "语音助手", "语音"];
const ACTION_TERMS = ["点击", "打开", "查看", "说", "提醒", "拨打", "操作", "扫码", "核验", "通话", "喝", "吃", "走", "散步", "拉伸", "泡茶", "做操"];
const HOME_TERMS = ["客厅", "厨房", "卧室", "餐桌", "沙发", "家中", "家里", "社区", "公园", "户外", "阳台", "花园", "小区"];

// Internet slang and Gen-Z terms that elderly viewers won't understand
const ELDERLY_UNFRIENDLY_TERMS = [
  "内卷", "躺平", "破防", "yyds", "种草", "拔草", "打卡", "佛系",
  "社恐", "社牛", "卷王", "摸鱼", "划水", "凡尔赛", "鸡娃",
  "EMO", "emo", "OOTD", "ootd", "PUA", "pua", "KPI", "kpi",
  "赛博", "元宇宙", "数字人", "AI赋能", "智能体",
  "绝绝子", "无语子", "离谱", "上头", "下头", "拉满", "整活",
  "干饭", "老铁", "家人们", "兄弟们", "姐妹们", "宝子",
  "暴击", "氛围感", "松弛感", "纯欲", "人设", "塌房",
  "DNA动了", "格局", "赢麻了", "绷不住"
];

const STOP_PHRASES = new Set([
  "这个",
  "那个",
  "我们",
  "你们",
  "他们",
  "可以",
  "然后",
  "就是",
  "现在",
  "一下",
  "一个",
  "一种",
  "这样",
  "如果",
  "因为",
  "所以",
  "今天"
]);

const normalizeText = (text: string): string => {
  return text.replace(/\s+/g, " ").trim();
};

const includesAny = (text: string, terms: string[]): boolean => {
  return terms.some((term) => text.includes(term.toLowerCase()));
};

const unique = (items: string[]): string[] => {
  return [...new Set(items.filter(Boolean))];
};

const extractPhraseCandidates = (text: string): string[] => {
  const normalized = normalizeText(text);
  const chunks = normalized
    .split(/[，。！？、；：,.!?/\n\r()\[\]（）【】]/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);

  return unique(
    chunks
      .flatMap((chunk) => {
        const words = chunk.match(/[A-Za-z0-9]+|[\u4e00-\u9fff]{2,8}/g) ?? [];
        return words;
      })
      .map((word) => word.trim())
      .filter((word) => word.length >= 2 && word.length <= 8 && !STOP_PHRASES.has(word))
  ).slice(0, 12);
};

const extractKeywords = (text: string): string[] => {
  const normalized = normalizeText(text).toLowerCase();
  const domainHits = DOMAIN_TERMS.filter((term) => normalized.includes(term.toLowerCase()));
  const candidates = extractPhraseCandidates(text);
  return unique([...domainHits, ...candidates]).slice(0, 12);
};

const clampScore = (score: number): number => {
  return Math.max(0, Math.min(100, Math.round(score)));
};

export const buildSceneAssetSignature = (scene: Pick<VideoScene, "summary" | "voiceover" | "imagePrompt">): string => {
  return JSON.stringify({
    summary: normalizeText(scene.summary),
    voiceover: normalizeText(scene.voiceover),
    imagePrompt: normalizeText(scene.imagePrompt)
  });
};

export const assessSceneConsistency = ({
  scene,
  contentPresetId
}: {
  scene: VideoScene;
  contentPresetId?: string;
}): SceneConsistencyReport => {
  const preset = resolveElderContentPreset(contentPresetId);
  // Exclude summary — it often contains structural/production labels (e.g. "痛点钩子", "承接上一场")
  // that are not visual elements and would generate false high-risk keyword flags.
  const sourceText = normalizeText(
    [scene.title, scene.bullets.join(" "), scene.voiceover].filter(Boolean).join(" ")
  );
  const imagePrompt = normalizeText(scene.imagePrompt);
  const sourceLower = sourceText.toLowerCase();
  const promptLower = imagePrompt.toLowerCase();

  const sourceKeywords = extractKeywords(sourceText);
  const promptKeywords = extractKeywords(imagePrompt);
  const matchedKeywords = sourceKeywords.filter((keyword) => promptLower.includes(keyword.toLowerCase()));
  const missingKeywords = sourceKeywords.filter((keyword) => !matchedKeywords.includes(keyword));
  const genericHits = GENERIC_VISUAL_TERMS.filter((term) => promptLower.includes(term.toLowerCase()));

  let score = 94;
  const reasons: string[] = [];
  const recommendedFixes: string[] = [];

  // Require at least 3 source keywords before applying a coverage penalty —
  // fewer than 3 means the scene is too sparse or unusual to score reliably.
  const keywordCoverage = sourceKeywords.length < 3 ? 1 : matchedKeywords.length / sourceKeywords.length;
  if (keywordCoverage < 0.60) {
    score -= 28;
    reasons.push("imagePrompt keyword coverage too low, risk of generating off-topic images.");
    recommendedFixes.push("Add core characters, actions, and objects from voiceover to imagePrompt.");
  } else if (keywordCoverage < 0.75) {
    score -= 16;
    reasons.push("imagePrompt covers only partial key info, audio-visual consistency at risk.");
    recommendedFixes.push("Add 1-2 most critical daily-life objects or actions.");
  }

  if (includesAny(sourceLower, ELDERLY_TERMS) && !includesAny(promptLower, ELDERLY_TERMS)) {
    score -= 14;
    reasons.push("旁白强调了长辈或家人，但画面提示词没有明确人物年龄层。");
    recommendedFixes.push("明确写出中老年人物、家人关系或长辈形象。");
  }

  if (includesAny(sourceLower, DEVICE_TERMS) && !includesAny(promptLower, DEVICE_TERMS)) {
    score -= 14;
    reasons.push("旁白讲的是手机或界面操作，但画面提示词没有锁定设备镜头。");
    recommendedFixes.push("明确加入手机、屏幕、按钮或语音交互的近景。");
  }

  if (includesAny(sourceLower, ACTION_TERMS) && !includesAny(promptLower, ACTION_TERMS)) {
    score -= 10;
    reasons.push("旁白有明确动作，但画面提示词偏静态，可能看起来像摆拍图。");
    recommendedFixes.push("写清一个主要动作，例如点击、说话、查看提醒或视频通话。");
  }

  // Removed generic visual terms penalty — the system prompt mandates style terms
  // like "cinematic" and "warm golden hour", so penalizing their presence is contradictory.

  if (preset.id === "health_habit_explainer" && !includesAny(promptLower, [...ELDERLY_TERMS, ...HOME_TERMS])) {
    score -= 8;
    reasons.push("\u5065\u5eb7\u4e60\u60ef\u7c7b\u5185\u5bb9\u66f4\u9002\u5408\u5c45\u5bb6\u751f\u6d3b\u573a\u666f\u548c\u4eba\u7269\u7ec6\u8282\uff0c\u76ee\u524d\u753b\u9762\u751f\u6d3b\u611f\u504f\u5f31\u3002");
    recommendedFixes.push("\u52a0\u5165\u5bb6\u5ead\u5ba2\u5385\u3001\u53a8\u623f\u3001\u836f\u76d2\u6216\u6c34\u676f\u7b49\u751f\u6d3b\u5316\u7ec6\u8282\u3002");
  }

  if (preset.id === "chronic_disease_education" && !includesAny(promptLower, [...ELDERLY_TERMS, ...HOME_TERMS])) {
    score -= 8;
    reasons.push("\u6162\u75c5\u7ba1\u7406\u7c7b\u5185\u5bb9\u9700\u8981\u8d34\u8fd1\u65e5\u5e38\u7ba1\u7406\u573a\u666f\uff0c\u76ee\u524d\u753b\u9762\u5065\u5eb7\u7ba1\u7406\u611f\u504f\u5f31\u3002");
    recommendedFixes.push("\u52a0\u5165\u8840\u538b\u8ba1\u3001\u836f\u76d2\u3001\u6668\u7ec3\u573a\u666f\u6216\u5bb6\u5ead\u9910\u684c\u7b49\u5065\u5eb7\u7ba1\u7406\u7ec6\u8282\u3002");
  }

  // Elderly-unfriendly vocabulary check — internet slang that seniors won't understand
  const unfriendlyHits = ELDERLY_UNFRIENDLY_TERMS.filter((term) => sourceLower.includes(term.toLowerCase()));
  if (unfriendlyHits.length > 0) {
    score -= 6 * Math.min(unfriendlyHits.length, 3);
    reasons.push(`旁白使用了老年人不熟悉的网络用语：${unfriendlyHits.join("、")}。`);
    recommendedFixes.push("替换为老年人能理解的日常用语，避免网络流行语。");
  }

  const subtitleDensity =
    scene.subtitleSegments && scene.subtitleSegments.length > 0
      ? Math.max(...scene.subtitleSegments.map((segment) => segment.text.length))
      : scene.voiceover.length;
  if (subtitleDensity > 18) {
    score -= 6;
    reasons.push("字幕单段偏长，长辈观看时会感觉挤。");
    recommendedFixes.push("把旁白拆成更短的句子，减少每句信息量。");
  }

  const voiceDensity = scene.voiceover.length / Math.max(scene.durationInSeconds, 1);
  if (voiceDensity > 9.5) {
    score -= 8;
    reasons.push("旁白密度偏高，图片和字幕都更容易跟不上。");
    recommendedFixes.push("删掉一句解释性重复话，给动作和字幕留出停顿。");
  }

  const finalScore = clampScore(score);
  const riskLevel = finalScore >= 85 ? "low" : finalScore >= 72 ? "medium" : "high";

  return {
    score: finalScore,
    riskLevel,
    matchedKeywords,
    missingKeywords,
    reasons: reasons.length > 0 ? reasons : ["当前场景的画面提示词与旁白信息基本一致。"],
    recommendedFixes:
      recommendedFixes.length > 0
        ? unique(recommendedFixes)
        : ["优先保留现在的结构，如需再优化，可继续强化人物年龄、动作和生活物件。"]
  };
};

const getAssetSyncState = ({
  scene,
  generatedAssetSignature,
  generateAssets
}: {
  scene: VideoScene;
  generatedAssetSignature?: string;
  generateAssets: boolean;
}): SceneAssetSyncState => {
  if (!generateAssets) {
    return "missing";
  }

  if (!generatedAssetSignature) {
    return "missing";
  }

  return generatedAssetSignature === buildSceneAssetSignature(scene) ? "synced" : "stale";
};

export const buildSceneReview = ({
  scene,
  sceneIndex,
  contentPresetId,
  generateAssets,
  generatedAssetSignature
}: {
  scene: VideoScene;
  sceneIndex: number;
  contentPresetId?: string;
  generateAssets: boolean;
  generatedAssetSignature?: string;
}): SceneReview => {
  return {
    sceneId: scene.id,
    sceneIndex,
    generatedAssetSignature,
    assetSyncState: getAssetSyncState({
      scene,
      generatedAssetSignature,
      generateAssets
    }),
    consistency: assessSceneConsistency({
      scene,
      contentPresetId
    })
  };
};

export const rebuildDraftReviews = (draft: VideoDraft): SceneReview[] => {
  const existingMap = new Map(draft.sceneReviews.map((review) => [review.sceneId, review]));
  const manifestSceneIds = new Set(draft.manifest?.assets.map((a) => a.sceneId) ?? []);
  return draft.plan.scenes.map((scene, index) => {
    // If the scene has a generated asset in the manifest, treat it as synced
    // (the asset was regenerated to match the current scene content).
    const signature = manifestSceneIds.has(scene.id)
      ? buildSceneAssetSignature(scene)
      : existingMap.get(scene.id)?.generatedAssetSignature;
    return buildSceneReview({
      scene,
      sceneIndex: index,
      contentPresetId: draft.contentPresetId,
      generateAssets: draft.generateAssets,
      generatedAssetSignature: signature
    });
  });
};

export const getHighRiskSceneIds = (draft: VideoDraft): string[] => {
  const maxFixes = Number(process.env.QUALITY_GATE_MAX_FIXES ?? "3");
  return draft.sceneReviews
    .filter((review) => review.consistency.riskLevel === "high" || review.assetSyncState === "stale")
    .sort((left, right) => left.consistency.score - right.consistency.score)
    .slice(0, maxFixes)
    .map((review) => review.sceneId);
};
