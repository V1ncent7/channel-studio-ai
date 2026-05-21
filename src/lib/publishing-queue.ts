/**
 * Publishing Queue — schedule and track video publishing across platforms.
 *
 * Manages a queue of videos ready to be published to WeChat, Douyin,
 * and Kuaishou. Actual publishing is manual (platform APIs require
 * OAuth), but this module tracks status and optimal timing.
 *
 * Storage: `out/publishing-queue.json`
 */

import {existsSync, readFileSync, writeFileSync, mkdirSync} from "node:fs";
import path from "node:path";
import type {PlatformId} from "./platform-adapter";

// ── Types ───────────────────────────────────────────────────

export type PublishStatus = "queued" | "scheduled" | "published" | "failed" | "skipped";

export type PublishItem = {
  id: string;
  videoTitle: string;
  videoPath?: string;
  coverImagePath?: string;
  planPath?: string;
  platform: PlatformId;
  status: PublishStatus;
  scheduledAt?: string;
  publishedAt?: string;
  publishedUrl?: string;
  description: string;
  hashtags: string[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
};

export type PublishingQueue = {
  items: PublishItem[];
  lastUpdated: string;
};

// ── Optimal posting times (based on elderly audience behavior) ──

export const OPTIMAL_POSTING_TIMES: Record<PlatformId, string[]> = {
  wechat: ["06:30", "11:30", "17:00", "20:00"],
  douyin: ["07:00", "12:00", "18:00", "21:00"],
  kuaishou: ["06:00", "11:00", "17:30", "20:30"]
};

// ── Storage ─────────────────────────────────────────────────

const QUEUE_PATH = path.resolve("out", "publishing-queue.json");

const loadQueue = (): PublishingQueue => {
  if (!existsSync(QUEUE_PATH)) return {items: [], lastUpdated: new Date().toISOString()};
  try {
    return JSON.parse(readFileSync(QUEUE_PATH, "utf-8")) as PublishingQueue;
  } catch {
    return {items: [], lastUpdated: new Date().toISOString()};
  }
};

const saveQueue = (queue: PublishingQueue): void => {
  mkdirSync(path.dirname(QUEUE_PATH), {recursive: true});
  queue.lastUpdated = new Date().toISOString();
  writeFileSync(QUEUE_PATH, JSON.stringify(queue, null, 2), "utf-8");
};

// ── Public API ──────────────────────────────────────────────

export const getPublishingQueue = (): PublishingQueue => loadQueue();

export const addToPublishingQueue = (item: Omit<PublishItem, "id" | "createdAt" | "updatedAt" | "status">): PublishItem => {
  const queue = loadQueue();
  const now = new Date().toISOString();
  const newItem: PublishItem = {
    ...item,
    id: `pub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    status: item.scheduledAt ? "scheduled" : "queued",
    createdAt: now,
    updatedAt: now
  };
  queue.items.push(newItem);
  saveQueue(queue);
  return newItem;
};

export const updatePublishStatus = (
  itemId: string,
  status: PublishStatus,
  updates?: Partial<Pick<PublishItem, "publishedUrl" | "publishedAt" | "notes">>
): PublishItem | null => {
  const queue = loadQueue();
  const item = queue.items.find((i) => i.id === itemId);
  if (!item) return null;

  item.status = status;
  item.updatedAt = new Date().toISOString();
  if (updates?.publishedUrl) item.publishedUrl = updates.publishedUrl;
  if (updates?.publishedAt) item.publishedAt = updates.publishedAt;
  if (updates?.notes) item.notes = updates.notes;
  if (status === "published" && !item.publishedAt) item.publishedAt = new Date().toISOString();

  saveQueue(queue);
  return item;
};

export const getQueuedItems = (platform?: PlatformId): PublishItem[] => {
  const queue = loadQueue();
  const items = platform
    ? queue.items.filter((i) => i.platform === platform)
    : queue.items;
  return items.filter((i) => i.status === "queued" || i.status === "scheduled");
};

export const getPublishedItems = (platform?: PlatformId): PublishItem[] => {
  const queue = loadQueue();
  const items = platform
    ? queue.items.filter((i) => i.platform === platform)
    : queue.items;
  return items.filter((i) => i.status === "published");
};

/**
 * Suggest the next optimal posting time for a platform.
 */
export const suggestNextPostingTime = (platform: PlatformId): string => {
  const times = OPTIMAL_POSTING_TIMES[platform];
  const now = new Date();
  const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

  const nextTime = times.find((t) => t > currentTime);
  if (nextTime) {
    return `今天 ${nextTime}`;
  }
  return `明天 ${times[0]}`;
};
