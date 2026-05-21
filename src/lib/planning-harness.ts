import type {VideoPlan} from "../types";
import {getSceneRole, getLimitsForRole} from "./voiceover-limits";

const normalizeWhitespace = (text: string): string => {
  return text.replace(/\s+/g, " ").trim();
};

const dedupe = (items: string[]): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    const normalized = normalizeWhitespace(item);
    if (!normalized) {
      continue;
    }
    const key = normalized.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(normalized);
  }
  return result;
};

const hexToRgb = (hex: string): {r: number; g: number; b: number} | null => {
  const normalized = hex.replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) {
    return null;
  }

  return {
    r: parseInt(normalized.slice(0, 2), 16),
    g: parseInt(normalized.slice(2, 4), 16),
    b: parseInt(normalized.slice(4, 6), 16)
  };
};

const srgbToLinear = (value: number): number => {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
};

const luminance = (hex: string): number => {
  const rgb = hexToRgb(hex);
  if (!rgb) {
    return 0;
  }

  const r = srgbToLinear(rgb.r);
  const g = srgbToLinear(rgb.g);
  const b = srgbToLinear(rgb.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrastRatio = (a: string, b: string): number => {
  const l1 = luminance(a);
  const l2 = luminance(b);
  const light = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (light + 0.05) / (dark + 0.05);
};

const averageHex = (left: string, right: string): string => {
  const l = hexToRgb(left);
  const r = hexToRgb(right);
  if (!l || !r) {
    return "#402315";
  }

  const toHex = (value: number): string => Math.round(value).toString(16).padStart(2, "0");
  return `#${toHex((l.r + r.r) / 2)}${toHex((l.g + r.g) / 2)}${toHex((l.b + r.b) / 2)}`;
};

const isMostlyCjk = (text: string): boolean => {
  const cjkMatches = text.match(/[\u4e00-\u9fff]/g) ?? [];
  return cjkMatches.length >= Math.max(2, text.length * 0.35);
};

const estimateReadableSeconds = (
  text: string,
  bulletsCount: number,
  sceneIndex: number = 0,
  totalScenes: number = 6
): number => {
  // Adapt reading rate per scene role
  const isHook = sceneIndex === 0;
  const isClosing = sceneIndex === totalScenes - 1;
  const cjkRate = isHook ? 7.0 : isClosing ? 5.0 : 6.0;
  const enRate = isHook ? 3.0 : isClosing ? 2.0 : 2.5;

  const normalized = normalizeWhitespace(text);
  const base = isMostlyCjk(normalized)
    ? normalized.length / cjkRate
    : normalized.split(/\s+/).filter(Boolean).length / enRate;
  return Math.max(4.0, Math.min(14.0, base + bulletsCount * 0.25 + 1.2));
};

export const refineVideoPlanLocally = (plan: VideoPlan): VideoPlan => {
  const refinedScenes = plan.scenes.map((scene, index) => {
    const bullets = dedupe(scene.bullets).slice(0, 4);
    const safeBullets = bullets.length >= 2 ? bullets : [...bullets, "信息更清楚", "步骤更简单"].slice(0, 2);
    const normalizedTitle = normalizeWhitespace(scene.title);
    const normalizedSummary = normalizeWhitespace(scene.summary);
    const normalizedVoiceover = normalizeWhitespace(scene.voiceover);
    const normalizedPrompt = normalizeWhitespace(scene.imagePrompt);
    const recommendedDuration = estimateReadableSeconds(normalizedVoiceover, safeBullets.length, index, plan.scenes.length);
    const averageBackground = averageHex(scene.palette.backgroundFrom, scene.palette.backgroundTo);
    const preferredText = contrastRatio(averageBackground, "#fff8ef") >= 5.5 ? "#fff8ef" : "#2b1a11";

    return {
      ...scene,
      id: scene.id || `scene-${index + 1}`,
      title: normalizedTitle,
      summary: normalizedSummary,
      bullets: safeBullets,
      voiceover: normalizedVoiceover,
      imagePrompt: normalizedPrompt,
      durationInSeconds: Number(Math.max(scene.durationInSeconds, recommendedDuration).toFixed(2)),
      palette: {
        ...scene.palette,
        text: preferredText
      }
    };
  });

  return {
    ...plan,
    title: normalizeWhitespace(plan.title),
    subtitle: normalizeWhitespace(plan.subtitle),
    hook: normalizeWhitespace(plan.hook),
    callToAction: normalizeWhitespace(plan.callToAction),
    scenes: refinedScenes
  };
};

// Production labels that should never appear in viewer-facing scene titles
const PRODUCTION_TITLE_RE = /^(开篇钩子|转发引导|结尾引导|行动号召|CTA|hook|outro)/i;
const PRODUCTION_FRAGMENT_RE = /(钩子|引导$|合规提醒|CTA$|hook$|outro$)/i;

export const assessVideoPlan = (plan: VideoPlan): string[] => {
  const issues: string[] = [];
  const sceneTitles = new Set<string>();
  let totalDuration = 0;

  if (plan.scenes.length < 5 || plan.scenes.length > 7) {
    issues.push("场景数量应尽量保持在 5 到 7 个之间，确保内容深度和节奏控制。");
  }

  for (const scene of plan.scenes) {
    totalDuration += scene.durationInSeconds;

    // Flag production-stage titles that would be shown to viewers
    if (PRODUCTION_TITLE_RE.test(scene.title.trim()) || PRODUCTION_FRAGMENT_RE.test(scene.title.trim())) {
      issues.push(`场景标题是内部标注而非观众标题，请改为内容描述：${scene.title}`);
    }

    if (sceneTitles.has(scene.title.toLowerCase())) {
      issues.push(`场景标题重复：${scene.title}`);
    }
    sceneTitles.add(scene.title.toLowerCase());

    if (scene.title.length > 26) {
      issues.push(`标题过长，可能影响大字排版：${scene.title}`);
    }

    if (scene.summary.length > 76) {
      issues.push(`摘要偏长，可能压缩画面空间：${scene.title}`);
    }

    if (scene.bullets.some((bullet) => bullet.length > 26)) {
      issues.push(`要点过长，建议进一步精炼：${scene.title}`);
    }

    if (scene.voiceover.length / Math.max(scene.durationInSeconds, 1) > 10.5) {
      issues.push(`旁白信息密度偏高，可能影响长辈理解节奏：${scene.title}`);
    }

    // Check voiceover minimum length by scene role (limits from voiceover-limits.ts)
    const sceneIndex = plan.scenes.indexOf(scene);
    const role = getSceneRole(sceneIndex, plan.scenes.length);
    const limits = getLimitsForRole(role);
    if (scene.voiceover.length < limits.min) {
      const roleLabel = role === "hook" ? "开场" : role === "cta" ? "结尾" : "核心场景";
      issues.push(`${roleLabel}旁白过短（${scene.voiceover.length}字），建议至少${limits.min}字：${scene.title}`);
    }

    if (scene.imagePrompt.length < 28) {
      issues.push(`画面提示词偏弱，可能导致镜头质感不稳定：${scene.title}`);
    }

    const averageBackground = averageHex(scene.palette.backgroundFrom, scene.palette.backgroundTo);
    if (contrastRatio(averageBackground, scene.palette.text) < 4.8) {
      issues.push(`配色对比度不足，影响可读性：${scene.title}`);
    }
  }

  if (totalDuration < 60 || totalDuration > 90) {
    issues.push("总时长建议控制在 60 到 90 秒之间，确保深度内容和观看完整率。");
  }

  if (plan.callToAction.length < 10) {
    issues.push("结尾行动号召偏弱，建议更明确。");
  }

  return dedupe(issues);
};
