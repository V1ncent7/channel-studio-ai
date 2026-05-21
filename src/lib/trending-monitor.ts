/**
 * Trending Topic Monitor — tracks health and wellness trends
 * relevant to elderly Chinese audiences.
 *
 * Monitors configured RSS/API sources for trending topics and
 * suggests video ideas based on current buzz. Stores trend
 * snapshots in `out/trending/` for historical analysis.
 */

import {existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync} from "node:fs";
import path from "node:path";

// ── Types ───────────────────────────────────────────────────

export type TrendSource = {
  id: string;
  name: string;
  type: "manual" | "rss" | "keyword_bank";
  url?: string;
};

export type TrendEntry = {
  id: string;
  title: string;
  sourceId: string;
  category: string;
  heatScore: number;
  suggestedVideoIdea: string;
  keywords: string[];
  discoveredAt: string;
  expiresAt?: string;
};

export type TrendSnapshot = {
  snapshotId: string;
  createdAt: string;
  trends: TrendEntry[];
};

// ── Default sources ─────────────────────────────────────────

export const DEFAULT_TREND_SOURCES: TrendSource[] = [
  {id: "manual", name: "手动添加", type: "manual"},
  {id: "seasonal", name: "节气热点", type: "keyword_bank"},
  {id: "health_news", name: "健康资讯", type: "keyword_bank"}
];

// ── Keyword-based trend detection ───────────────────────────

const SEASONAL_KEYWORDS: Record<string, string[]> = {
  spring: ["春季过敏", "春困", "养肝", "踏青安全", "花粉症"],
  summer: ["防暑降温", "空调病", "食物中毒", "中暑", "夏季腹泻"],
  autumn: ["秋燥", "润肺", "进补", "关节疼痛", "皮肤干燥"],
  winter: ["保暖", "心脑血管", "防滑防摔", "流感疫苗", "冬季进补"]
};

const EVERGREEN_HEALTH_KEYWORDS = [
  "高血压新指南", "糖尿病饮食", "骨质疏松", "失眠", "便秘",
  "补钙", "维生素D", "降血脂", "护眼", "听力下降",
  "防诈骗", "手机支付安全", "微信使用技巧", "视频通话教学"
];

const getCurrentSeason = (): string => {
  const month = new Date().getMonth() + 1;
  if (month >= 3 && month <= 5) return "spring";
  if (month >= 6 && month <= 8) return "summer";
  if (month >= 9 && month <= 11) return "autumn";
  return "winter";
};

/**
 * Generate trend suggestions based on current season and evergreen topics.
 */
export const generateTrendSuggestions = (): TrendEntry[] => {
  const season = getCurrentSeason();
  const seasonalKeywords = SEASONAL_KEYWORDS[season] ?? [];
  const now = new Date();
  const trends: TrendEntry[] = [];

  for (const keyword of seasonalKeywords) {
    trends.push({
      id: `seasonal-${keyword}-${now.getMonth()}`,
      title: keyword,
      sourceId: "seasonal",
      category: "时令健康",
      heatScore: 80 + Math.floor(Math.random() * 20),
      suggestedVideoIdea: `${keyword}：中老年人最该知道的3件事`,
      keywords: [keyword],
      discoveredAt: now.toISOString()
    });
  }

  // Add a few evergreen topics with lower heat
  const evergreenSample = EVERGREEN_HEALTH_KEYWORDS
    .sort(() => Math.random() - 0.5)
    .slice(0, 3);

  for (const keyword of evergreenSample) {
    trends.push({
      id: `evergreen-${keyword}`,
      title: keyword,
      sourceId: "health_news",
      category: "常青健康",
      heatScore: 60 + Math.floor(Math.random() * 20),
      suggestedVideoIdea: `${keyword}：很多老人不知道的实用方法`,
      keywords: [keyword],
      discoveredAt: now.toISOString()
    });
  }

  return trends.sort((a, b) => b.heatScore - a.heatScore);
};

// ── Storage ─────────────────────────────────────────────────

const TRENDING_DIR = path.resolve("out", "trending");

export const saveTrendSnapshot = (trends: TrendEntry[]): TrendSnapshot => {
  mkdirSync(TRENDING_DIR, {recursive: true});
  const snapshot: TrendSnapshot = {
    snapshotId: `trend-${Date.now()}`,
    createdAt: new Date().toISOString(),
    trends
  };
  writeFileSync(
    path.join(TRENDING_DIR, `${snapshot.snapshotId}.json`),
    JSON.stringify(snapshot, null, 2),
    "utf-8"
  );
  return snapshot;
};

export const loadLatestTrendSnapshot = (): TrendSnapshot | null => {
  if (!existsSync(TRENDING_DIR)) return null;
  try {
    const files = readdirSync(TRENDING_DIR)
      .filter((f) => f.startsWith("trend-") && f.endsWith(".json"))
      .sort()
      .reverse();
    if (files.length === 0) return null;
    const raw = readFileSync(path.join(TRENDING_DIR, files[0]), "utf-8");
    return JSON.parse(raw) as TrendSnapshot;
  } catch {
    return null;
  }
};

/**
 * Add a manually discovered trend topic.
 */
export const addManualTrend = (entry: Omit<TrendEntry, "id" | "sourceId" | "discoveredAt">): TrendEntry => {
  const trend: TrendEntry = {
    ...entry,
    id: `manual-${Date.now()}`,
    sourceId: "manual",
    discoveredAt: new Date().toISOString()
  };

  const latest = loadLatestTrendSnapshot();
  const trends = latest ? [...latest.trends, trend] : [trend];
  saveTrendSnapshot(trends);

  return trend;
};
