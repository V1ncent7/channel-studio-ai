/**
 * Performance Data Import — parse CSV with video performance metrics.
 *
 * Accepts CSV files exported from Douyin/WeChat/Kuaishou analytics.
 * Expected columns (flexible header matching):
 *   - title / 标题 / 视频标题
 *   - views / 播放量 / 浏览量
 *   - likes / 点赞 / 点赞数
 *   - comments / 评论 / 评论数
 *   - shares / 转发 / 分享 / 分享数
 *   - bookmarks / 收藏 / 收藏数
 *   - completion_rate / 完播率
 *   - date / 日期 / 发布日期
 *   - platform / 平台
 */

import {existsSync, readFileSync, writeFileSync, mkdirSync} from "node:fs";
import path from "node:path";

// ── Types ───────────────────────────────────────────────────

export type VideoPerformanceRecord = {
  title: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  bookmarks: number;
  completionRate: number;
  date: string;
  platform: string;
};

export type PerformanceImportResult = {
  records: VideoPerformanceRecord[];
  errors: string[];
  importedAt: string;
};

// ── Header mapping ──────────────────────────────────────────

const HEADER_MAP: Record<string, keyof VideoPerformanceRecord> = {
  title: "title",
  "标题": "title",
  "视频标题": "title",
  views: "views",
  "播放量": "views",
  "浏览量": "views",
  likes: "likes",
  "点赞": "likes",
  "点赞数": "likes",
  comments: "comments",
  "评论": "comments",
  "评论数": "comments",
  shares: "shares",
  "转发": "shares",
  "分享": "shares",
  "分享数": "shares",
  bookmarks: "bookmarks",
  "收藏": "bookmarks",
  "收藏数": "bookmarks",
  completion_rate: "completionRate",
  "完播率": "completionRate",
  date: "date",
  "日期": "date",
  "发布日期": "date",
  platform: "platform",
  "平台": "platform"
};

// ── CSV Parser ──────────────────────────────────────────────

const parseNumber = (value: string): number => {
  // Handle percentages (e.g., "45.2%")
  const cleaned = value.replace(/[,%]/g, "").trim();
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
};

const parseCsvLine = (line: string): string[] => {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (const char of line) {
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
};

export const parsePerformanceCsv = (csvContent: string): PerformanceImportResult => {
  const lines = csvContent.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const errors: string[] = [];

  if (lines.length < 2) {
    return {records: [], errors: ["CSV 文件至少需要包含表头和一行数据。"], importedAt: new Date().toISOString()};
  }

  // Parse header
  const headerLine = parseCsvLine(lines[0]);
  const columnMap = new Map<number, keyof VideoPerformanceRecord>();

  for (let i = 0; i < headerLine.length; i++) {
    const normalized = headerLine[i].toLowerCase().trim();
    const mapped = HEADER_MAP[normalized];
    if (mapped) {
      columnMap.set(i, mapped);
    }
  }

  if (!columnMap.size) {
    return {records: [], errors: ["无法识别任何列头。支持的列名: " + Object.keys(HEADER_MAP).join(", ")], importedAt: new Date().toISOString()};
  }

  // Parse data rows
  const records: VideoPerformanceRecord[] = [];

  for (let row = 1; row < lines.length; row++) {
    const values = parseCsvLine(lines[row]);
    const record: VideoPerformanceRecord = {
      title: "",
      views: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      bookmarks: 0,
      completionRate: 0,
      date: "",
      platform: ""
    };

    for (const [colIndex, field] of columnMap) {
      const value = values[colIndex] ?? "";
      if (field === "title" || field === "date" || field === "platform") {
        record[field] = value;
      } else {
        record[field] = parseNumber(value);
      }
    }

    if (!record.title) {
      errors.push(`第 ${row + 1} 行: 标题为空，已跳过。`);
      continue;
    }

    records.push(record);
  }

  return {records, errors, importedAt: new Date().toISOString()};
};

// ── File I/O ────────────────────────────────────────────────

const DATA_DIR = path.resolve("out", "performance-data");

export const importPerformanceCsvFile = (csvPath: string): PerformanceImportResult => {
  if (!existsSync(csvPath)) {
    return {records: [], errors: [`文件不存在: ${csvPath}`], importedAt: new Date().toISOString()};
  }
  const content = readFileSync(csvPath, "utf-8");
  const result = parsePerformanceCsv(content);

  // Persist parsed data
  mkdirSync(DATA_DIR, {recursive: true});
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  writeFileSync(
    path.join(DATA_DIR, `import-${timestamp}.json`),
    JSON.stringify(result, null, 2),
    "utf-8"
  );

  return result;
};

export const importPerformanceCsvContent = (csvContent: string): PerformanceImportResult => {
  const result = parsePerformanceCsv(csvContent);

  mkdirSync(DATA_DIR, {recursive: true});
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  writeFileSync(
    path.join(DATA_DIR, `import-${timestamp}.json`),
    JSON.stringify(result, null, 2),
    "utf-8"
  );

  return result;
};
