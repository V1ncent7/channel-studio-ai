/**
 * Analytics Engine — dashboard data model and content-performance correlation.
 *
 * Aggregates imported performance data (from CSV or manual entry),
 * correlates content attributes with performance metrics, and
 * generates actionable insights.
 */

import {existsSync, readdirSync, readFileSync} from "node:fs";
import path from "node:path";
import type {VideoPerformanceRecord} from "./performance-import";

// ── Types ───────────────────────────────────────────────────

export type PerformanceSummary = {
  totalVideos: number;
  avgViews: number;
  avgLikes: number;
  avgComments: number;
  avgShares: number;
  avgBookmarks: number;
  avgCompletionRate: number;
  topPerformers: VideoPerformanceRecord[];
  bottomPerformers: VideoPerformanceRecord[];
};

export type ContentAttribute = {
  name: string;
  value: string;
};

export type CorrelationResult = {
  attribute: string;
  attributeValue: string;
  sampleSize: number;
  avgViews: number;
  avgShares: number;
  avgBookmarks: number;
  avgCompletionRate: number;
  performanceIndex: number;
};

export type AnalyticsInsight = {
  type: "positive" | "negative" | "neutral";
  message: string;
  confidence: "high" | "medium" | "low";
  actionable: boolean;
};

// ── Data loading ────────────────────────────────────────────

const DATA_DIR = path.resolve("out", "performance-data");

/** Strip whitespace/punctuation so spelling drift in title doesn't fragment dedup. */
const normalizeTitle = (title: string): string =>
  title.replace(/[\s，。！？、,.!?'"'""（）()【】\[\]·]/g, "").toLowerCase();

/**
 * Stable identity for a single video. Titles drift when operators edit them
 * between pulls, so we normalize before keying. Platform is part of the key
 * because the same title can legitimately exist on wechat + douyin.
 */
const videoIdentity = (r: VideoPerformanceRecord): string =>
  `${r.platform ?? "wechat"}::${normalizeTitle(r.title)}`;

export const loadAllPerformanceData = (): VideoPerformanceRecord[] => {
  if (!existsSync(DATA_DIR)) return [];

  try {
    const files = readdirSync(DATA_DIR)
      .filter((f) => f.startsWith("import-") && f.endsWith(".json"))
      .sort(); // ascending — so the LAST occurrence of a (video, date) wins

    const allRecords: VideoPerformanceRecord[] = [];
    for (const file of files) {
      const raw = readFileSync(path.join(DATA_DIR, file), "utf-8");
      const data = JSON.parse(raw) as {records: VideoPerformanceRecord[]};
      allRecords.push(...data.records);
    }

    // Dedup by (videoIdentity, date). Same-day double-imports replace the
    // earlier snapshot — operators re-import when they refresh the
    // spreadsheet, and we want the latest cumulative metrics per day.
    const bySnapshotKey = new Map<string, VideoPerformanceRecord>();
    for (const record of allRecords) {
      const key = `${videoIdentity(record)}|${record.date}`;
      bySnapshotKey.set(key, record);
    }

    return [...bySnapshotKey.values()];
  } catch {
    return [];
  }
};

/**
 * Collapse multi-day snapshots down to one record per video. Each video's
 * representative record is the latest snapshot — the one with the highest
 * date, or as a tiebreaker the highest view count.
 *
 * This is what summary / ratios should be computed from. Reporting against
 * raw daily snapshots would triple-count a video that has three imports.
 */
export const dedupeByVideo = (records: VideoPerformanceRecord[]): VideoPerformanceRecord[] => {
  const byVideo = new Map<string, VideoPerformanceRecord>();
  for (const record of records) {
    const id = videoIdentity(record);
    const existing = byVideo.get(id);
    if (!existing) {
      byVideo.set(id, record);
      continue;
    }

    const existingDate = existing.date ?? "";
    const newerDate = record.date ?? "";
    if (newerDate > existingDate) {
      byVideo.set(id, record);
    } else if (newerDate === existingDate && record.views > existing.views) {
      byVideo.set(id, record);
    }
  }
  return [...byVideo.values()];
};

export const countUniqueVideos = (records: VideoPerformanceRecord[]): number => {
  const seen = new Set<string>();
  for (const r of records) seen.add(videoIdentity(r));
  return seen.size;
};

// ── Summary ─────────────────────────────────────────────────

const avg = (values: number[]): number =>
  values.length === 0 ? 0 : Math.round(values.reduce((a, b) => a + b, 0) / values.length);

export const generatePerformanceSummary = (records?: VideoPerformanceRecord[]): PerformanceSummary => {
  // Summary averages must be computed on *unique videos*, not daily snapshots.
  // Otherwise a video imported 5 times shows up 5x in the denominator and
  // skews the cohort mean toward whichever videos were imported most often.
  const raw = records ?? loadAllPerformanceData();
  const data = dedupeByVideo(raw);

  if (data.length === 0) {
    return {
      totalVideos: 0,
      avgViews: 0, avgLikes: 0, avgComments: 0,
      avgShares: 0, avgBookmarks: 0, avgCompletionRate: 0,
      topPerformers: [], bottomPerformers: []
    };
  }

  const sorted = [...data].sort((a, b) => b.views - a.views);

  return {
    totalVideos: data.length,
    avgViews: avg(data.map((d) => d.views)),
    avgLikes: avg(data.map((d) => d.likes)),
    avgComments: avg(data.map((d) => d.comments)),
    avgShares: avg(data.map((d) => d.shares)),
    avgBookmarks: avg(data.map((d) => d.bookmarks)),
    avgCompletionRate: avg(data.map((d) => d.completionRate)),
    topPerformers: sorted.slice(0, 5),
    bottomPerformers: sorted.slice(-3)
  };
};

// ── Correlation engine ──────────────────────────────────────

/**
 * Extract content attributes from video titles for correlation analysis.
 */
const extractAttributes = (title: string): ContentAttribute[] => {
  const attrs: ContentAttribute[] = [];

  // Topic category
  if (/高血压|血压/.test(title)) attrs.push({name: "topic", value: "高血压"});
  else if (/糖尿|血糖/.test(title)) attrs.push({name: "topic", value: "糖尿病"});
  else if (/睡眠|失眠/.test(title)) attrs.push({name: "topic", value: "睡眠"});
  else if (/饮食|吃/.test(title)) attrs.push({name: "topic", value: "饮食"});
  else if (/运动|锻炼/.test(title)) attrs.push({name: "topic", value: "运动"});
  else if (/中医|穴位|养生/.test(title)) attrs.push({name: "topic", value: "中医养生"});
  else if (/防骗|套路/.test(title)) attrs.push({name: "topic", value: "防骗"});
  else if (/节气/.test(title)) attrs.push({name: "topic", value: "节气"});

  // Hook style
  if (/^\d|[0-9]个|[0-9]件|[0-9]招/.test(title)) attrs.push({name: "hook_style", value: "数字列表"});
  else if (/你知道|为什么|怎么/.test(title)) attrs.push({name: "hook_style", value: "提问式"});
  else if (/千万|别|不要|注意/.test(title)) attrs.push({name: "hook_style", value: "警告式"});
  else if (/真相|揭秘|其实/.test(title)) attrs.push({name: "hook_style", value: "揭秘式"});

  // Title length
  if (title.length <= 15) attrs.push({name: "title_length", value: "短标题"});
  else if (title.length <= 25) attrs.push({name: "title_length", value: "中等标题"});
  else attrs.push({name: "title_length", value: "长标题"});

  return attrs;
};

/**
 * Correlate content attributes with performance metrics.
 * Groups videos by attribute values and compares performance.
 */
export const correlateContentPerformance = (records?: VideoPerformanceRecord[]): CorrelationResult[] => {
  // Correlate per video, not per snapshot — otherwise a video imported
  // 3 times counts 3x toward its attribute bucket and distorts the index.
  const raw = records ?? loadAllPerformanceData();
  const data = dedupeByVideo(raw);
  if (data.length < 5) return [];

  const globalAvgViews = avg(data.map((d) => d.views));

  // Group by attributes
  const groups = new Map<string, VideoPerformanceRecord[]>();

  for (const record of data) {
    const attrs = extractAttributes(record.title);
    for (const attr of attrs) {
      const key = `${attr.name}:${attr.value}`;
      const group = groups.get(key) ?? [];
      group.push(record);
      groups.set(key, group);
    }
  }

  // Calculate correlations
  const results: CorrelationResult[] = [];

  for (const [key, group] of groups) {
    if (group.length < 2) continue;

    const [attribute, attributeValue] = key.split(":");
    const groupAvgViews = avg(group.map((d) => d.views));
    const performanceIndex = globalAvgViews > 0
      ? Math.round((groupAvgViews / globalAvgViews) * 100)
      : 100;

    results.push({
      attribute,
      attributeValue,
      sampleSize: group.length,
      avgViews: groupAvgViews,
      avgShares: avg(group.map((d) => d.shares)),
      avgBookmarks: avg(group.map((d) => d.bookmarks)),
      avgCompletionRate: avg(group.map((d) => d.completionRate)),
      performanceIndex
    });
  }

  return results.sort((a, b) => b.performanceIndex - a.performanceIndex);
};

/**
 * Generate actionable insights from performance data.
 */
export const generateInsights = (records?: VideoPerformanceRecord[]): AnalyticsInsight[] => {
  const data = records ?? loadAllPerformanceData();
  const insights: AnalyticsInsight[] = [];

  if (data.length < 5) {
    insights.push({
      type: "neutral",
      message: `目前只有 ${data.length} 条数据，至少需要5条才能生成有意义的分析。继续导入更多数据。`,
      confidence: "high",
      actionable: true
    });
    return insights;
  }

  const correlations = correlateContentPerformance(data);
  const summary = generatePerformanceSummary(data);

  // Best performing content attributes
  const topCorrelations = correlations.filter((c) => c.performanceIndex > 120 && c.sampleSize >= 3);
  for (const corr of topCorrelations.slice(0, 3)) {
    insights.push({
      type: "positive",
      message: `「${corr.attributeValue}」类内容表现优于平均 ${corr.performanceIndex - 100}%（${corr.sampleSize} 条样本），建议增加此类内容产出。`,
      confidence: corr.sampleSize >= 5 ? "high" : "medium",
      actionable: true
    });
  }

  // Worst performing
  const bottomCorrelations = correlations.filter((c) => c.performanceIndex < 80 && c.sampleSize >= 3);
  for (const corr of bottomCorrelations.slice(0, 2)) {
    insights.push({
      type: "negative",
      message: `「${corr.attributeValue}」类内容表现低于平均 ${100 - corr.performanceIndex}%（${corr.sampleSize} 条样本），建议调整策略或减少产出。`,
      confidence: corr.sampleSize >= 5 ? "high" : "medium",
      actionable: true
    });
  }

  // Completion rate insight
  if (summary.avgCompletionRate > 0 && summary.avgCompletionRate < 40) {
    insights.push({
      type: "negative",
      message: `平均完播率仅 ${summary.avgCompletionRate}%，建议优化前3秒钩子和整体节奏。`,
      confidence: "high",
      actionable: true
    });
  }

  // Share vs bookmark ratio
  if (summary.avgShares > 0 && summary.avgBookmarks > 0) {
    const ratio = summary.avgShares / summary.avgBookmarks;
    if (ratio > 1.5) {
      insights.push({
        type: "positive",
        message: "转发率高于收藏率，内容社交传播性强。适合加强\"转给家人\"类CTA。",
        confidence: "medium",
        actionable: true
      });
    } else if (ratio < 0.5) {
      insights.push({
        type: "neutral",
        message: "收藏率高于转发率，内容实用性强但社交传播偏弱。建议增加分享引导。",
        confidence: "medium",
        actionable: true
      });
    }
  }

  return insights;
};
