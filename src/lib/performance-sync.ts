/**
 * Performance data sync — bridges `data_analysis/phase1/per-video.json`
 * (scraped + normalized video-channel stats) into the analytics pipeline's
 * native shape (`out/performance-data/import-*.json` + `tracked/*.json`).
 *
 * Called from two places:
 *   1. The `phase1-report` CLI as a post-hook so that re-running the
 *      attribution pipeline automatically refreshes the Command Center.
 *   2. The `/api/performance/sync` HTTP endpoint so the operator can
 *      force a refresh from the UI without leaving the workbench.
 *
 * Assumption: per-video entries already carry a `planFile` back-reference
 * (produced by `phase1-report`'s lineage matcher). We re-read that plan to
 * recover metadata (`topicTemplateId`, `voicePresetId`, etc.) so holdout
 * bucketing can actually separate variants.
 */

import {existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync} from "node:fs";
import path from "node:path";
import type {VideoPerformanceRecord} from "./performance-import";
import type {TrackedVideoRecord, VideoMetadata} from "./performance-tracker";

// ── Types ───────────────────────────────────────────────────

type PhaseOneEntry = {
  feedId: string;
  title: string;
  publishedAt: string;
  durationSec: number;
  views: number;
  completionRate: number; // 0-1 or 0-100 depending on source
  avgWatchSec?: number;
  skipRate?: number;
  likes: number;
  shares: number;
  bookmarks: number;
  newFollowers?: number;
  hook?: string;
  cta?: string;
  planFile?: string | null;
  matchScore?: number;
};

export type SyncSummary = {
  ok: boolean;
  syncedAt: string;
  perVideoPath: string;
  importFilePath: string;
  trackedCount: number;
  totalRecords: number;
  matchedRecords: number;
  unmatchedRecords: number;
  warnings: string[];
  sourceAgeMs: number;
};

export type LastSyncInfo = {
  lastSyncAt: string | null;
  /** Age of the upstream scraped data (ms). Null if no scrape found. */
  sourceAgeMs: number | null;
  /** Number of unique videos currently in the tracked store. */
  trackedVideos: number;
  /** Number of records across all import-*.json files. */
  importedRecords: number;
};

// ── Paths ───────────────────────────────────────────────────

const PER_VIDEO_PATH = path.resolve("data_analysis", "phase1", "per-video.json");
const DATA_DIR = path.resolve("out", "performance-data");
const TRACKED_DIR = path.resolve("out", "performance-data", "tracked");
const PLAN_DIR = path.resolve("out");

// ── Helpers ─────────────────────────────────────────────────

const ensure = (dir: string): void => {
  if (!existsSync(dir)) mkdirSync(dir, {recursive: true});
};

const normalizeCompletionRate = (raw: number): number => {
  if (!Number.isFinite(raw) || raw < 0) return 0;
  // phase1 emits 0-100 (e.g. 0.68 meaning 0.68%). We persist 0-100.
  return raw <= 1 ? raw * 100 : raw;
};

/**
 * Strip trailing WeChat hashtags and normalize whitespace so summaries
 * don't treat the same video with different hashtag lists as distinct.
 */
const cleanTitle = (title: string): string =>
  title.replace(/#[^\s#]+/g, "").replace(/\s+/g, " ").trim();

/** Read a plan file and extract the metadata we care about for holdout. */
const loadPlanMetadata = (planFile: string): Partial<VideoMetadata> => {
  const planPath = path.join(PLAN_DIR, planFile);
  if (!existsSync(planPath)) return {};
  try {
    const raw = readFileSync(planPath, "utf-8");
    const plan = JSON.parse(raw) as {
      idea?: string;
      title?: string;
      topicTemplateId?: string;
      voicePresetId?: string;
      visualStyle?: string;
      contentPresetId?: string;
      scenes?: unknown[];
      callToAction?: string;
      hook?: string;
    };
    const sceneCount = Array.isArray(plan.scenes) ? plan.scenes.length : 0;
    return {
      topic: plan.idea ?? plan.title ?? "",
      sceneCount,
      topicTemplateId: plan.topicTemplateId ?? "",
      voicePresetId: plan.voicePresetId ?? "",
      visualStyle: plan.visualStyle ?? "",
      contentPresetId: plan.contentPresetId ?? "",
      titleLength: (plan.title ?? "").length
    };
  } catch {
    return {};
  }
};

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

const entryToPerformanceRecord = (entry: PhaseOneEntry): VideoPerformanceRecord => ({
  title: cleanTitle(entry.title),
  views: Math.max(0, Math.round(entry.views ?? 0)),
  likes: Math.max(0, Math.round(entry.likes ?? 0)),
  comments: 0, // phase1 doesn't collect comments yet
  shares: Math.max(0, Math.round(entry.shares ?? 0)),
  bookmarks: Math.max(0, Math.round(entry.bookmarks ?? 0)),
  completionRate: normalizeCompletionRate(entry.completionRate ?? 0),
  date: entry.publishedAt ?? new Date().toISOString().slice(0, 10),
  platform: "wechat"
});

const entryToTrackedRecord = (
  entry: PhaseOneEntry,
  performance: VideoPerformanceRecord
): TrackedVideoRecord => {
  const planMeta = entry.planFile ? loadPlanMetadata(entry.planFile) : {};
  const now = new Date().toISOString();
  const hookType = detectHookType(performance.title, entry.hook);

  return {
    // Use the stable wechat feedId so daily re-syncs update in place.
    id: `tr-wechat-${entry.feedId}`,
    performance,
    metadata: {
      topic: planMeta.topic ?? performance.title,
      sceneCount: planMeta.sceneCount ?? 0,
      totalDurationSeconds: entry.durationSec ?? 0,
      hookType,
      contentPresetId: planMeta.contentPresetId ?? "",
      topicTemplateId: planMeta.topicTemplateId ?? "",
      voicePresetId: planMeta.voicePresetId ?? "",
      visualStyle: planMeta.visualStyle ?? "",
      titleLength: performance.title.length,
      avgVoiceoverLength: 0,
      publishedAt: entry.publishedAt ?? undefined,
      postingHour: undefined,
      postingDayOfWeek: undefined
    },
    createdAt: now,
    updatedAt: now
  };
};

// ── Source freshness ────────────────────────────────────────

const getSourceAgeMs = (): number | null => {
  if (!existsSync(PER_VIDEO_PATH)) return null;
  try {
    const stat = statSync(PER_VIDEO_PATH);
    return Date.now() - stat.mtimeMs;
  } catch {
    return null;
  }
};

// ── Core sync ───────────────────────────────────────────────

export const syncPerformanceFromPhase1 = (): SyncSummary => {
  const warnings: string[] = [];

  if (!existsSync(PER_VIDEO_PATH)) {
    return {
      ok: false,
      syncedAt: new Date().toISOString(),
      perVideoPath: PER_VIDEO_PATH,
      importFilePath: "",
      trackedCount: 0,
      totalRecords: 0,
      matchedRecords: 0,
      unmatchedRecords: 0,
      warnings: [`未找到 ${PER_VIDEO_PATH}，请先运行 \`npm run phase1-report\`（依赖 \`npm run fetch-stats\` 的原始抓取）。`],
      sourceAgeMs: 0
    };
  }

  ensure(DATA_DIR);
  ensure(TRACKED_DIR);

  const raw = readFileSync(PER_VIDEO_PATH, "utf-8");
  const entries = JSON.parse(raw) as PhaseOneEntry[];
  if (!Array.isArray(entries)) {
    return {
      ok: false,
      syncedAt: new Date().toISOString(),
      perVideoPath: PER_VIDEO_PATH,
      importFilePath: "",
      trackedCount: 0,
      totalRecords: 0,
      matchedRecords: 0,
      unmatchedRecords: 0,
      warnings: ["per-video.json 格式异常：期望数组。"],
      sourceAgeMs: getSourceAgeMs() ?? 0
    };
  }

  const performanceRecords: VideoPerformanceRecord[] = [];
  let matched = 0;
  let unmatched = 0;

  for (const entry of entries) {
    const perf = entryToPerformanceRecord(entry);
    performanceRecords.push(perf);

    const tracked = entryToTrackedRecord(entry, perf);
    if (entry.planFile) matched += 1; else unmatched += 1;

    writeFileSync(
      path.join(TRACKED_DIR, `${tracked.id}.json`),
      JSON.stringify(tracked, null, 2),
      "utf-8"
    );
  }

  const syncedAt = new Date().toISOString();
  const importPath = path.join(DATA_DIR, `import-sync-${syncedAt.replace(/[:.]/g, "-")}.json`);
  writeFileSync(
    importPath,
    JSON.stringify({records: performanceRecords, importedAt: syncedAt, source: "phase1-sync"}, null, 2),
    "utf-8"
  );

  const sourceAge = getSourceAgeMs() ?? 0;
  if (sourceAge > 24 * 3600 * 1000) {
    warnings.push(`原始抓取数据已经过期 ${Math.round(sourceAge / 3600000)} 小时，建议重跑 \`npm run fetch-stats\`。`);
  }
  if (unmatched > 0) {
    warnings.push(`${unmatched} 条视频未匹配到 plan 文件，元数据缺失（holdout 将忽略这些条目）。`);
  }

  return {
    ok: true,
    syncedAt,
    perVideoPath: PER_VIDEO_PATH,
    importFilePath: importPath,
    trackedCount: performanceRecords.length,
    totalRecords: performanceRecords.length,
    matchedRecords: matched,
    unmatchedRecords: unmatched,
    warnings,
    sourceAgeMs: sourceAge
  };
};

// ── Last-sync inspection ────────────────────────────────────

export const getLastSyncInfo = (): LastSyncInfo => {
  const info: LastSyncInfo = {
    lastSyncAt: null,
    sourceAgeMs: getSourceAgeMs(),
    trackedVideos: 0,
    importedRecords: 0
  };

  if (existsSync(TRACKED_DIR)) {
    try {
      info.trackedVideos = readdirSync(TRACKED_DIR).filter((f) => f.endsWith(".json")).length;
    } catch {
      // ignore
    }
  }

  if (existsSync(DATA_DIR)) {
    try {
      const imports = readdirSync(DATA_DIR).filter((f) => f.startsWith("import-") && f.endsWith(".json"));
      let latestMtime = 0;
      let totalRecords = 0;
      for (const file of imports) {
        const full = path.join(DATA_DIR, file);
        const stat = statSync(full);
        if (stat.mtimeMs > latestMtime) latestMtime = stat.mtimeMs;
        try {
          const parsed = JSON.parse(readFileSync(full, "utf-8")) as {records?: unknown[]};
          totalRecords += parsed.records?.length ?? 0;
        } catch {
          // skip malformed
        }
      }
      info.importedRecords = totalRecords;
      if (latestMtime > 0) info.lastSyncAt = new Date(latestMtime).toISOString();
    } catch {
      // ignore
    }
  }

  return info;
};
