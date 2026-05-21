/**
 * Performance Tracker — per-video metric tracking and metadata linking.
 *
 * Stores performance data in out/performance-data/ and links
 * each record back to original video plan metadata for correlation.
 */

import {existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from "node:fs";
import path from "node:path";
import type {VideoPerformanceRecord} from "./performance-import";

// ── Types ───────────────────────────────────────────────────

export type VideoMetadata = {
  topic: string;
  sceneCount: number;
  totalDurationSeconds: number;
  hookType: string;
  contentPresetId: string;
  topicTemplateId: string;
  voicePresetId: string;
  visualStyle: string;
  titleLength: number;
  avgVoiceoverLength: number;
  publishedAt?: string;
  postingHour?: number;
  postingDayOfWeek?: number;
};

export type TrackedVideoRecord = {
  id: string;
  performance: VideoPerformanceRecord;
  metadata: VideoMetadata;
  createdAt: string;
  updatedAt: string;
};

export type PerformanceSubmission = {
  title: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  bookmarks: number;
  completionRate: number;
  date: string;
  platform?: string;
  metadata?: Partial<VideoMetadata>;
};

// ── Constants ───────────────────────────────────────────────

const DATA_DIR = path.resolve("out", "performance-data");
const TRACKED_DIR = path.resolve("out", "performance-data", "tracked");

// ── Hook type detection ─────────────────────────────────────

const detectHookType = (title: string, hook?: string): string => {
  const combined = `${title} ${hook ?? ""}`;

  if (/^\d|[0-9]个|[0-9]件|[0-9]招/.test(combined)) return "数字列表";
  if (/你知道|为什么|怎么|吗\?|吗？/.test(combined)) return "提问式";
  if (/千万|别|不要|注意|小心/.test(combined)) return "警告式";
  if (/真相|揭秘|其实|原来/.test(combined)) return "揭秘式";
  if (/曾经|有一次|那年|记得/.test(combined)) return "故事式";
  if (/医生|专家|研究|数据/.test(combined)) return "权威式";

  return "陈述式";
};

// ── Data persistence ────────────────────────────────────────

const ensureTrackedDir = (): void => {
  mkdirSync(TRACKED_DIR, {recursive: true});
};

const makeRecordId = (): string =>
  `tr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export const saveTrackedRecord = (record: TrackedVideoRecord): void => {
  ensureTrackedDir();
  writeFileSync(
    path.join(TRACKED_DIR, `${record.id}.json`),
    JSON.stringify(record, null, 2),
    "utf-8"
  );
};

export const loadAllTrackedRecords = (): TrackedVideoRecord[] => {
  if (!existsSync(TRACKED_DIR)) return [];

  try {
    const files = readdirSync(TRACKED_DIR)
      .filter((f) => f.startsWith("tr-") && f.endsWith(".json"))
      .sort()
      .reverse();

    const records: TrackedVideoRecord[] = [];
    for (const file of files) {
      try {
        const raw = readFileSync(path.join(TRACKED_DIR, file), "utf-8");
        records.push(JSON.parse(raw) as TrackedVideoRecord);
      } catch {
        // Skip malformed files
      }
    }
    return records;
  } catch {
    return [];
  }
};

export const loadTrackedRecord = (id: string): TrackedVideoRecord | undefined => {
  const filePath = path.join(TRACKED_DIR, `${id}.json`);
  if (!existsSync(filePath)) return undefined;

  try {
    return JSON.parse(readFileSync(filePath, "utf-8")) as TrackedVideoRecord;
  } catch {
    return undefined;
  }
};

// ── Submission handling ─────────────────────────────────────

export const submitPerformanceData = (submission: PerformanceSubmission): TrackedVideoRecord => {
  const now = new Date().toISOString();
  const hookType = submission.metadata?.topic
    ? detectHookType(submission.title)
    : detectHookType(submission.title);

  const record: TrackedVideoRecord = {
    id: makeRecordId(),
    performance: {
      title: submission.title,
      views: submission.views,
      likes: submission.likes,
      comments: submission.comments,
      shares: submission.shares,
      bookmarks: submission.bookmarks,
      completionRate: submission.completionRate,
      date: submission.date,
      platform: submission.platform ?? "wechat"
    },
    metadata: {
      topic: submission.metadata?.topic ?? submission.title,
      sceneCount: submission.metadata?.sceneCount ?? 0,
      totalDurationSeconds: submission.metadata?.totalDurationSeconds ?? 0,
      hookType: submission.metadata?.hookType ?? hookType,
      contentPresetId: submission.metadata?.contentPresetId ?? "",
      topicTemplateId: submission.metadata?.topicTemplateId ?? "",
      voicePresetId: submission.metadata?.voicePresetId ?? "",
      visualStyle: submission.metadata?.visualStyle ?? "",
      titleLength: submission.title.length,
      avgVoiceoverLength: submission.metadata?.avgVoiceoverLength ?? 0,
      publishedAt: submission.metadata?.publishedAt ?? submission.date,
      postingHour: submission.metadata?.postingHour,
      postingDayOfWeek: submission.metadata?.postingDayOfWeek
    },
    createdAt: now,
    updatedAt: now
  };

  saveTrackedRecord(record);

  // Also persist to the legacy import format for analytics-engine compat
  ensureDataDir();
  const importRecord = {
    records: [record.performance],
    importedAt: now
  };
  const timestamp = now.replace(/[:.]/g, "-");
  writeFileSync(
    path.join(DATA_DIR, `import-${timestamp}.json`),
    JSON.stringify(importRecord, null, 2),
    "utf-8"
  );

  return record;
};

const ensureDataDir = (): void => {
  mkdirSync(DATA_DIR, {recursive: true});
};

// ── Bulk update (for editing tracked records) ───────────────

export const updateTrackedRecord = (
  id: string,
  updates: Partial<Pick<TrackedVideoRecord, "performance" | "metadata">>
): TrackedVideoRecord | undefined => {
  const existing = loadTrackedRecord(id);
  if (!existing) return undefined;

  const updated: TrackedVideoRecord = {
    ...existing,
    performance: updates.performance
      ? {...existing.performance, ...updates.performance}
      : existing.performance,
    metadata: updates.metadata
      ? {...existing.metadata, ...updates.metadata}
      : existing.metadata,
    updatedAt: new Date().toISOString()
  };

  saveTrackedRecord(updated);
  return updated;
};

// ── Statistics helpers ──────────────────────────────────────

export const getTrackedRecordCount = (): number => {
  if (!existsSync(TRACKED_DIR)) return 0;
  try {
    return readdirSync(TRACKED_DIR).filter((f) => f.endsWith(".json")).length;
  } catch {
    return 0;
  }
};
