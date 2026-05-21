/**
 * 微信视频号数据抓取脚本
 *
 * 用途: 抓取视频号后台的帖子统计和概览数据，保存为 JSON + Markdown 报告，
 *       供选题策略分析使用。
 *
 * 使用方式:
 *   npm run fetch-stats
 *
 * 脚本会打开一个可见的 Chrome 窗口，如未登录则等待用户扫码，
 * 登录后自动采集数据并关闭浏览器。
 */

import "../lib/env.js";
import puppeteer from "puppeteer-core";
import type { Browser, Page, HTTPResponse } from "puppeteer-core";
import fs from "fs";
import path from "path";

// ── 配置 ─────────────────────────────────────────────────────────

const CHANNELS_URL = "https://channels.weixin.qq.com";
const STATS_POST_URL = `${CHANNELS_URL}/platform/statistic/post`;
const STATS_OVERVIEW_URL = `${CHANNELS_URL}/platform/statistic/overview`;
/** Newer "micro" tab actually triggers the /statistic/post_list XHR that
 *  returns the concrete post list — confirmed by diffing a successful vs
 *  failed raw response set. */
const STATS_POST_MICRO_URL = `${CHANNELS_URL}/micro/statistic/post`;
const OUTPUT_DIR = "out/channel-stats";
/** 逐视频深度数据（留存曲线 + 流量来源）输出目录。下游 analytics-diagnose.ts
 *  读 `merged.json`，所以这里必须生成。以前靠独立的 scrape-detail-deep.ts
 *  通过 CDP 连接二次抓，会丢掉刚发布的新视频（15 抓到但只分析 11）。
 *  现在直接内联，保持"抓一次就完整"。 */
const DEEP_OUTPUT_DIR = "data_analysis/detail-deep";
/** WeChat 单视频统计 API 的基础路径。两个接口共用：
 *  - get_feed_lost_rate                    → 留存曲线
 *  - feed_aggreagate_data_by_tab_type      → 流量来源分布 */
const STATS_API_BASE = `${CHANNELS_URL}/micro/statistic/cgi-bin/mmfinderassistant-bin/statistic`;
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000; // 5 分钟等待登录
const DEEP_THROTTLE_MS = 200; // 每条深抓之间的礼貌间隔

// macOS Chrome 路径（优先顺序）
const CHROME_PATHS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium-browser",
];

// ── 类型定义 ─────────────────────────────────────────────────────

interface PostStat {
  feedId: string;
  title: string;
  cover: string;
  publishTime: string;
  duration?: number;
  stats: {
    views: number;
    likes: number;
    shares: number;
    comments: number;
    bookmarks: number;
    followers?: number;
  };
}

interface OverviewStat {
  totalViews?: number;
  totalLikes?: number;
  totalShares?: number;
  totalFollowers?: number;
  [key: string]: unknown;
}

interface CapturedResponse {
  url: string;
  timestamp: string;
  status: number;
  data: unknown;
}

interface ChannelStats {
  fetchedAt: string;
  overview: OverviewStat;
  posts: PostStat[];
  rawResponses: CapturedResponse[];
}

// ── 深度数据类型（供 merged.json / analytics-diagnose 消费）──────────

interface LostRateItem {
  sec: number;
  rate: number;
}

interface LostRateData {
  items?: LostRateItem[];
  videoLen?: number;
  maxLostRateSec?: number;
  mediaType?: number;
}

interface LostRateResponse {
  errCode: number;
  errMsg?: string;
  data?: LostRateData;
}

/** 单个 tab（朋友圈/分享/个人页...）的 7 天明细，每个指标都是按天序列。 */
interface TabData {
  browse: string[];
  like: string[];
  comment: string[];
  forward: string[];
  fav: string[];
  ringset: string[];
  snscover: string[];
  statusref: string[];
  forwardAggregation: string[];
  follow: string[];
}

interface TabEntry {
  tabType: number;
  tabTypeName: string;
  data: TabData;
}

interface AggregateResponse {
  errCode: number;
  errMsg?: string;
  data?: {
    feedData?: Array<{
      dataByTabtype?: TabEntry[];
    }>;
  };
}

/** 下游 cliff-detector.DeepRecord 兼容结构。cliff-detector 只需
 *  feedId / title / publishedAt / durationSec / baseline.{views,shares} /
 *  retention。我们也带上 bySource（analytics-diagnose 用来算 sharePct）。 */
interface DeepDetail {
  feedId: string;
  title: string;
  publishedAt: string;
  durationSec: number;
  capturedAt: string;
  baseline: Record<string, number>;
  retention: {items: LostRateItem[]; videoLen: number; maxLostRateSec: number} | null;
  bySource: {
    startTs: number;
    endTs: number;
    tabTypes: Array<{
      tabType: number;
      tabTypeName: string;
      totals: Record<keyof TabData, number>;
      daily: TabData;
    }>;
  } | null;
  errors: string[];
}

// ── 工具函数 ─────────────────────────────────────────────────────

function findChrome(): string {
  for (const p of CHROME_PATHS) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error(
    "未找到 Chrome/Chromium 浏览器，请安装 Google Chrome 后重试。\n" +
      "下载地址: https://www.google.com/chrome/"
  );
}

function extractNested(obj: Record<string, unknown>, keys: string[]): unknown {
  let cur: unknown = obj;
  for (const k of keys) {
    if (typeof cur !== "object" || cur === null) return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

function extractArray(obj: Record<string, unknown>, ...keyPaths: string[][]): unknown[] | null {
  for (const keys of keyPaths) {
    const v = extractNested(obj, keys);
    if (Array.isArray(v) && v.length > 0) return v;
  }
  return null;
}

function numOf(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const n = Number(v);
    return isNaN(n) ? 0 : n;
  }
  return 0;
}

function strOf(v: unknown): string {
  if (v == null) return "";
  return String(v);
}

// ── 解析逻辑 ─────────────────────────────────────────────────────

function parseFeedItem(raw: unknown): PostStat | null {
  if (typeof raw !== "object" || raw === null) return null;
  const f = raw as Record<string, unknown>;

  const feedId = strOf(f.feedId ?? f.id ?? f.msgid ?? f.objectId ?? "");
  if (!feedId) return null;

  // stat 字段可能嵌套
  const stat = (typeof f.stat === "object" && f.stat !== null
    ? f.stat
    : f) as Record<string, unknown>;

  // WeChat API 的 title 实际在 desc 对象里：
  //   desc.description  — 完整长标题（首选）
  //   desc.shortTitle[0].shortTitle — 短标题
  // f.desc 是对象而不是字符串，之前的 strOf(f.desc) 直接得到 "[object Object]"。
  const desc = typeof f.desc === "object" && f.desc !== null ? (f.desc as Record<string, unknown>) : null;
  const titleFromDesc = desc ? extractTitleFromDesc(desc) : "";
  const title = titleFromDesc
    || (typeof f.title === "string" ? f.title : "")
    || (typeof f.description === "string" ? f.description : "")
    || (typeof f.content === "string" ? f.content : "")
    || "";

  const coverFromDesc = desc ? extractCoverFromDesc(desc) : "";
  const cover = coverFromDesc
    || strOf(f.cover ?? f.thumb ?? f.thumbUrl ?? "");

  return {
    feedId,
    title,
    cover,
    publishTime: strOf(f.createTime ?? f.publishTime ?? f.ctime ?? f.pubTime ?? ""),
    duration: numOf(f.duration ?? f.mediaDuration ?? 0),
    stats: {
      views: numOf(stat.readCount ?? stat.views ?? stat.viewCount ?? stat.playCount ?? f.readCount ?? 0),
      likes: numOf(stat.likeCount ?? stat.likes ?? stat.like ?? f.likeCount ?? 0),
      shares: numOf(stat.shareCount ?? stat.shares ?? stat.share ?? f.shareCount ?? f.forwardCount ?? 0),
      comments: numOf(stat.commentCount ?? stat.comments ?? stat.comment ?? f.commentCount ?? 0),
      bookmarks: numOf(stat.collectionCount ?? stat.bookmarks ?? stat.collect ?? f.collectionCount ?? f.favCount ?? 0),
      followers: numOf(stat.followCount ?? stat.newFollowers ?? 0),
    },
  };
}

function extractTitleFromDesc(desc: Record<string, unknown>): string {
  // 首选 description（带 hashtag 的完整标题）
  if (typeof desc.description === "string" && desc.description.trim()) {
    return desc.description.trim();
  }
  // 次选 shortTitle[0].shortTitle
  const shortList = desc.shortTitle;
  if (Array.isArray(shortList) && shortList.length > 0) {
    const first = shortList[0];
    if (typeof first === "object" && first !== null) {
      const s = (first as Record<string, unknown>).shortTitle;
      if (typeof s === "string") return s.trim();
    } else if (typeof first === "string") {
      return first.trim();
    }
  }
  return "";
}

function extractCoverFromDesc(desc: Record<string, unknown>): string {
  const media = desc.media;
  if (!Array.isArray(media) || media.length === 0) return "";
  const first = media[0];
  if (typeof first !== "object" || first === null) return "";
  const m = first as Record<string, unknown>;
  // 常见封面字段：thumbUrl / url（视频主 URL）
  for (const key of ["thumbUrl", "thumb", "coverUrl", "url"]) {
    const v = m[key];
    if (typeof v === "string" && v.trim()) return v;
  }
  return "";
}

function parseOverview(body: Record<string, unknown>): OverviewStat | null {
  const raw =
    extractNested(body, ["data", "overview"]) ??
    extractNested(body, ["data", "total"]) ??
    extractNested(body, ["overview"]) ??
    extractNested(body, ["data"]);

  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;

  return {
    totalViews: numOf(r.totalViews ?? r.readCount ?? r.views ?? 0),
    totalLikes: numOf(r.totalLikes ?? r.likeCount ?? r.likes ?? 0),
    totalShares: numOf(r.totalShares ?? r.shareCount ?? r.shares ?? 0),
    totalFollowers: numOf(r.totalFollowers ?? r.followCount ?? r.fans ?? 0),
    ...r,
  };
}

function processResponse(
  url: string,
  body: unknown,
  stats: ChannelStats
): void {
  if (typeof body !== "object" || body === null) return;
  const data = body as Record<string, unknown>;

  // 提取帖子列表
  const feeds = extractArray(
    data,
    ["data", "feeds"],
    ["data", "list"],
    ["data", "items"],
    ["feeds"],
    ["list"],
    ["items"]
  );

  if (feeds) {
    for (const item of feeds) {
      const post = parseFeedItem(item);
      if (post && !stats.posts.find((p) => p.feedId === post.feedId)) {
        stats.posts.push(post);
      }
    }
  }

  // 提取概览数据
  const overview = parseOverview(data);
  if (overview) {
    Object.assign(stats.overview, overview);
  }
}

// ── 浏览器自动化 ──────────────────────────────────────────────────

async function autoScroll(page: Page, maxMs = 8000): Promise<void> {
  await page.evaluate(
    (maxMs: number) =>
      new Promise<void>((resolve) => {
        const deadline = Date.now() + maxMs;
        const step = 400;
        const timer = setInterval(() => {
          window.scrollBy(0, step);
          const atBottom =
            window.scrollY + window.innerHeight >= document.body.scrollHeight - 50;
          if (atBottom || Date.now() > deadline) {
            clearInterval(timer);
            resolve();
          }
        }, 200);
      }),
    maxMs
  );
}

/**
 * 直接从已登录的页面 context 里 fetch() 调 post_list API。比依赖页面
 * 自己的 XHR 触发（可能要滚动/切 tab/选日期才触发）稳得多。
 */
async function callPostListApi(page: Page): Promise<{list: unknown[]; totalCount?: number} | null> {
  // 读出 finder_id（WeChat 统计接口的必需参数，存在 localStorage）
  const finderId = await page.evaluate(() => localStorage.getItem("finder_username"))
    .catch(() => null);
  if (!finderId) {
    console.log("    ⚠️ localStorage.finder_username 为空 —— 页面还没完全初始化或未登录");
    return null;
  }
  console.log(`    finder_id=${finderId.slice(0, 20)}...`);

  const encoded = encodeURIComponent(`${CHANNELS_URL}/micro/statistic/post`);
  const apiUrl = `${CHANNELS_URL}/micro/statistic/cgi-bin/mmfinderassistant-bin/statistic/post_list?_rid=${Date.now().toString(36)}&_pageUrl=${encoded}`;

  // WeChat 统计 API 要求的最小 body（从 scrape-detail-deep 复用）
  // 另外带上分页 + 时间范围（过去 90 天覆盖所有帖子）
  const endTs = Math.floor(Date.now() / 1000);
  const startTs = endTs - 90 * 24 * 3600;
  const body = {
    pageIndex: 0,
    pageSize: 50,
    startTs: String(startTs),
    endTs: String(endTs),
    timestamp: String(Date.now()),
    _log_finder_uin: null,
    _log_finder_id: finderId,
    rawKeyBuff: null,
    pluginSessionId: null,
    scene: 7,
    reqScene: 7,
  };

  try {
    const result = await page.evaluate(async (input: { url: string; body: Record<string, unknown> }) => {
      try {
        const r = await fetch(input.url, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json", Accept: "*/*" },
          body: JSON.stringify(input.body),
        });
        const text = await r.text();
        let parsed = null;
        try { parsed = JSON.parse(text); } catch {}
        return { status: r.status, bodyText: text.slice(0, 400), body: parsed };
      } catch (err) {
        return { status: 0, body: null, bodyText: "", error: String(err) };
      }
    }, { url: apiUrl, body });

    console.log(`    → status=${result?.status} head="${(result?.bodyText || "").slice(0, 150)}"`);
    // WeChat 对 POST 常返 201，接受 2xx 全范围
    if (!result || result.status < 200 || result.status >= 300) return null;
    const resp = result.body as { errCode?: number; data?: { list?: unknown[]; totalCount?: number } } | null;
    if (!resp) return null;
    if (resp.errCode !== 0) {
      console.log(`    → errCode=${resp.errCode} (非 0，调用失败)`);
      return null;
    }
    if (!resp.data || !Array.isArray(resp.data.list)) return null;
    return resp.data as { list: unknown[]; totalCount?: number };
  } catch (err) {
    console.log(`    → 异常: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

// ── 逐视频深度抓取（留存曲线 + 流量来源）────────────────────────

/** 在页面 context 里发起一次带 cookie 的 POST，返回解析后的 body。
 *  与 scrape-detail-deep.ts 的实现等价，但复用当前已登录 page。 */
async function callStatsApi<T>(
  page: Page,
  url: string,
  body: Record<string, unknown>
): Promise<{ok: boolean; status: number; body: T | null; error?: string}> {
  const serialized = JSON.stringify({url, body});
  try {
    return (await page.evaluate(async (raw: string) => {
      try {
        const input = JSON.parse(raw) as {url: string; body: Record<string, unknown>};
        const r = await fetch(input.url, {
          method: "POST",
          credentials: "include",
          cache: "no-cache",
          headers: {"Content-Type": "application/json", Accept: "*/*"},
          body: JSON.stringify(input.body),
        });
        const respBody = (await r.json().catch(() => null)) as unknown;
        return {ok: r.ok, status: r.status, body: respBody};
      } catch (err) {
        return {
          ok: false,
          status: 0,
          body: null,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }, serialized)) as {ok: boolean; status: number; body: T | null; error?: string};
  } catch (err) {
    return {
      ok: false,
      status: 0,
      body: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function sumTabData(data: TabData): Record<keyof TabData, number> {
  const out: Record<string, number> = {};
  for (const key of Object.keys(data) as Array<keyof TabData>) {
    const arr = data[key] ?? [];
    out[key] = arr.reduce((acc, v) => acc + (Number(v) || 0), 0);
  }
  return out as Record<keyof TabData, number>;
}

/**
 * 从留存曲线推导性能指标：
 *   - avgWatchSec:    梯形积分 ∑ (r_i + r_{i+1})/2 × (s_{i+1} - s_i)
 *   - completionRate: avgWatchSec / videoLen × 100（时间加权完播率）
 *   - skipRate:       (1 - items[1].rate) × 100（首桶流失率）
 *
 * 历史上这三个字段来自 stats-*.json 里一个单独的 `performance` 对象，
 * 但新版 post_list API 不再直接返回。所以我们从 get_feed_lost_rate 的
 * retention items 反推，数据更精准也更稳定（直接反映用户观看行为，
 * 不依赖 WeChat 的汇总口径）。
 *
 * 如果 retention 为空（新发布/无数据），三项都返回 0 —— 下游 cliff-
 * detector 会把这类视频跳过。
 */
function derivePerformance(
  items: LostRateItem[] | undefined,
  videoLen: number
): {avgWatchSec: number; completionRate: number; skipRate: number} {
  if (!items || items.length < 2 || videoLen <= 0) {
    return {avgWatchSec: 0, completionRate: 0, skipRate: 0};
  }
  let avgWatchSec = 0;
  for (let i = 0; i < items.length - 1; i++) {
    const a = items[i];
    const b = items[i + 1];
    avgWatchSec += ((a.rate + b.rate) / 2) * (b.sec - a.sec);
  }
  const completionRate = (avgWatchSec / videoLen) * 100;
  // items[0] 始终是 {sec:0, rate:1}，items[1] 是第 1 个 quintile（20% 时长点）
  const skipRate = Math.max(0, (1 - items[1].rate) * 100);
  return {
    avgWatchSec: Math.round(avgWatchSec * 100) / 100,
    completionRate: Math.round(completionRate * 100) / 100,
    skipRate: Math.round(skipRate * 100) / 100,
  };
}

/** 抓一条视频的 (retention, bySource) 深度数据。WeChat API 偶尔返回
 *  errCode!=0（比如视频太新还没数据），这类软失败记到 errors 里，仍然
 *  返回一个占位记录让 merged.json 保持完整 —— diagnose 会跳过 retention
 *  为 null 的视频，但 feedId 仍然出现在总盘里。 */
async function fetchFeedDeep(
  page: Page,
  post: PostStat,
  finderId: string,
  startTs: number,
  endTs: number
): Promise<DeepDetail> {
  const errors: string[] = [];

  // 1) 留存曲线
  const lostRate = await callStatsApi<LostRateResponse>(
    page,
    `${STATS_API_BASE}/get_feed_lost_rate`,
    {
      feedId: post.feedId,
      timestamp: String(Date.now()),
      _log_finder_uin: null,
      _log_finder_id: finderId,
      rawKeyBuff: null,
      pluginSessionId: null,
      scene: 7,
      reqScene: 7,
    }
  );
  const lr = lostRate.body;
  if (!lr || lr.errCode !== 0) {
    errors.push(`get_feed_lost_rate: errCode=${lr?.errCode ?? "net"} ${lostRate.error ?? ""}`);
  }

  // 2) 按 tab 的流量来源分布（过去 7 天）
  const aggr = await callStatsApi<AggregateResponse>(
    page,
    `${STATS_API_BASE}/feed_aggreagate_data_by_tab_type`,
    {
      startTs: String(startTs),
      endTs: String(endTs),
      interval: 3,
      feedId: post.feedId,
      timestamp: String(Date.now()),
      _log_finder_uin: null,
      _log_finder_id: finderId,
      rawKeyBuff: null,
      pluginSessionId: null,
      scene: 7,
      reqScene: 7,
    }
  );
  const ar = aggr.body;
  if (!ar || ar.errCode !== 0) {
    errors.push(`feed_aggreagate: errCode=${ar?.errCode ?? "net"} ${aggr.error ?? ""}`);
  }

  const tabTypes = ar?.data?.feedData?.[0]?.dataByTabtype?.map((t) => ({
    tabType: t.tabType,
    tabTypeName: t.tabTypeName,
    totals: sumTabData(t.data),
    daily: t.data,
  })) ?? null;

  // publishTime 可能是秒级 unix 字符串，转 ISO；否则原样传递
  const publishedAt = /^\d{10}$/.test(post.publishTime)
    ? new Date(Number(post.publishTime) * 1000).toISOString()
    : post.publishTime;

  // WeChat 的 videoLen 比客户端的 duration 更准（精确到秒，且反映视频真实长度）
  const videoLen = lr?.data?.videoLen ?? post.duration ?? 0;
  const perf = derivePerformance(lr?.data?.items, videoLen);

  return {
    feedId: post.feedId,
    title: post.title,
    publishedAt,
    durationSec: videoLen || post.duration || 0,
    capturedAt: new Date().toISOString(),
    baseline: {
      views: post.stats.views,
      likes: post.stats.likes,
      shares: post.stats.shares,
      comments: post.stats.comments,
      bookmarks: post.stats.bookmarks,
      ...(post.stats.followers !== undefined ? {followers: post.stats.followers} : {}),
      // 从留存曲线推导出来的性能指标 —— cliff-detector.ts 会读这三个字段
      avgWatchSec: perf.avgWatchSec,
      completionRate: perf.completionRate,
      skipRate: perf.skipRate,
    },
    retention:
      lr?.data && Array.isArray(lr.data.items)
        ? {
            items: lr.data.items,
            videoLen,
            maxLostRateSec: lr.data.maxLostRateSec ?? -1,
          }
        : null,
    bySource: tabTypes ? {startTs, endTs, tabTypes} : null,
    errors,
  };
}

/** 批量深抓 + 落地 per-feed/<id>.json + merged.json。返回每条的
 *  成功/失败状态供主流程打点。 */
async function fetchAndWriteDeep(
  page: Page,
  posts: PostStat[],
  finderId: string
): Promise<{total: number; successful: number; outputFile: string}> {
  fs.mkdirSync(DEEP_OUTPUT_DIR, {recursive: true});

  // 7 天窗口，和 scrape-detail-deep.ts 保持一致
  const now = new Date();
  const todayUtcStart = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate()
  );
  const endTs = Math.floor(todayUtcStart / 1000);
  const startTs = endTs - 7 * 86400;

  console.log(`\n========== 逐条深抓（留存 + 流量来源）==========`);
  console.log(
    `时间窗口: ${new Date(startTs * 1000).toISOString().slice(0, 10)} ~ ${new Date(endTs * 1000).toISOString().slice(0, 10)}`
  );

  const results: DeepDetail[] = [];
  for (let i = 0; i < posts.length; i++) {
    const p = posts[i];
    const label = `[${String(i + 1).padStart(2)}/${posts.length}] ${p.feedId.slice(-10)} ${p.title.slice(0, 24)}`;
    try {
      const r = await fetchFeedDeep(page, p, finderId, startTs, endTs);
      results.push(r);
      fs.writeFileSync(
        path.join(DEEP_OUTPUT_DIR, `${p.feedId}.json`),
        JSON.stringify(r, null, 2)
      );
      const retPts = r.retention?.items?.length ?? 0;
      const srcN = r.bySource?.tabTypes?.length ?? 0;
      const status = r.errors.length === 0 ? "✓" : "✗";
      console.log(`${label}  ${status} retention=${retPts}pts sources=${srcN}${r.errors.length ? " ⚠️ " + r.errors.join("; ").slice(0, 120) : ""}`);
    } catch (err) {
      console.log(`${label}  ✗ 异常: ${err instanceof Error ? err.message : String(err)}`);
      results.push({
        feedId: p.feedId,
        title: p.title,
        publishedAt: p.publishTime,
        durationSec: p.duration ?? 0,
        capturedAt: new Date().toISOString(),
        baseline: {
          views: p.stats.views,
          shares: p.stats.shares,
        },
        retention: null,
        bySource: null,
        errors: [err instanceof Error ? err.message : String(err)],
      });
    }
    await new Promise((r) => setTimeout(r, DEEP_THROTTLE_MS));
  }

  const mergedPath = path.join(DEEP_OUTPUT_DIR, "merged.json");
  fs.writeFileSync(mergedPath, JSON.stringify({results}, null, 2));

  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const summaryPath = path.join(DEEP_OUTPUT_DIR, `_summary-${ts}.json`);
  fs.writeFileSync(
    summaryPath,
    JSON.stringify(
      {
        capturedAt: new Date().toISOString(),
        total: results.length,
        successful: results.filter((r) => r.errors.length === 0).length,
        results: results.map((r) => ({
          feedId: r.feedId,
          title: r.title,
          publishedAt: r.publishedAt,
          durationSec: r.durationSec,
          retentionPoints: r.retention?.items?.length ?? 0,
          maxLostRateSec: r.retention?.maxLostRateSec ?? null,
          sourceTabCount: r.bySource?.tabTypes?.length ?? 0,
          errors: r.errors,
        })),
      },
      null,
      2
    )
  );

  const successful = results.filter((r) => r.errors.length === 0).length;
  console.log(`\n✓ 深度数据: ${mergedPath} (${successful}/${results.length} 成功)`);
  console.log(`✓ 深度汇总: ${summaryPath}`);

  return {total: results.length, successful, outputFile: mergedPath};
}

async function waitForLogin(page: Page): Promise<void> {
  console.log("\n========================================");
  console.log("  请在弹出的浏览器窗口中扫码登录视频号");
  console.log("  登录成功后脚本将自动继续...");
  console.log("  等待超时: 5 分钟");
  console.log("========================================\n");

  await page.waitForFunction(
    () =>
      window.location.href.includes("/platform/") &&
      !window.location.href.includes("/login"),
    { timeout: LOGIN_TIMEOUT_MS, polling: 2000 }
  );

  console.log("✓ 检测到登录成功！\n");
}

async function captureStatsPage(
  page: Page,
  url: string,
  label: string,
  stats: ChannelStats
): Promise<void> {
  console.log(`正在加载 ${label}...`);

  // 监听当前页面的响应
  const handler = async (response: HTTPResponse) => {
    const resUrl = response.url();
    if (
      !resUrl.includes("weixin.qq.com") &&
      !resUrl.includes("channels.weixin.qq.com")
    )
      return;

    const ct = response.headers()["content-type"] ?? "";
    if (!ct.includes("json") && !resUrl.includes("/cgi-bin/")) return;

    try {
      const body = await response.json() as unknown;
      stats.rawResponses.push({
        url: resUrl,
        timestamp: new Date().toISOString(),
        status: response.status(),
        data: body,
      });
      processResponse(resUrl, body, stats);
      console.log(`  ↳ API: ${resUrl.replace(/^https?:\/\/[^/]+/, "").substring(0, 70)}`);
    } catch {
      // 非 JSON 或响应体已消费，忽略
    }
  };

  page.on("response", handler);

  try {
    await page.goto(url, { waitUntil: "networkidle2", timeout: 30_000 });
    await new Promise((r) => setTimeout(r, 2000));
    await autoScroll(page);
    await new Promise((r) => setTimeout(r, 2000));

    // 尝试点击"加载更多"按钮（常见中文文案）
    const moreSelectors = [
      "button::-p-text(加载更多)",
      "span::-p-text(加载更多)",
      "a::-p-text(加载更多)",
      ".load-more",
      ".loadMore",
    ];
    for (const sel of moreSelectors) {
      try {
        const btn = await page.$(sel);
        if (btn) {
          await btn.click();
          await new Promise((r) => setTimeout(r, 2000));
        }
      } catch {
        // 选择器不匹配，跳过
      }
    }

    await new Promise((r) => setTimeout(r, 1500));
  } finally {
    page.off("response", handler);
  }
}

// ── 报告生成 ─────────────────────────────────────────────────────

function generateReport(stats: ChannelStats, dir: string): void {
  const lines: string[] = ["# 微信视频号数据分析报告", ""];
  lines.push(`**采集时间**: ${stats.fetchedAt}`);
  lines.push(`**API 响应数**: ${stats.rawResponses.length}`);
  lines.push(`**帖子数量**: ${stats.posts.length}`);
  lines.push("");

  // 概览
  const ov = stats.overview;
  if (Object.keys(ov).length > 0) {
    lines.push("## 账号概览");
    if (ov.totalFollowers) lines.push(`- 粉丝数: **${ov.totalFollowers}**`);
    if (ov.totalViews) lines.push(`- 累计播放: **${ov.totalViews}**`);
    if (ov.totalLikes) lines.push(`- 累计点赞: **${ov.totalLikes}**`);
    if (ov.totalShares) lines.push(`- 累计分享: **${ov.totalShares}**`);
    lines.push("");
  }

  if (stats.posts.length > 0) {
    // 按播放量排序
    const byViews = [...stats.posts].sort((a, b) => b.stats.views - a.stats.views);

    lines.push("## 帖子表现排名（按播放量）");
    lines.push("");
    lines.push("| # | 标题 | 播放 | 点赞 | 分享 | 收藏 | 评论 | 发布时间 |");
    lines.push("|---|------|:----:|:----:|:----:|:----:|:----:|---------|");

    for (const [i, p] of byViews.slice(0, 30).entries()) {
      const title = p.title.substring(0, 25) || `(无标题 ${p.feedId.substring(0, 8)})`;
      const ts = p.publishTime
        ? new Date(Number(p.publishTime) * 1000 || p.publishTime).toLocaleDateString("zh-CN")
        : "-";
      lines.push(
        `| ${i + 1} | ${title} | ${p.stats.views} | ${p.stats.likes} | ` +
          `${p.stats.shares} | ${p.stats.bookmarks} | ${p.stats.comments} | ${ts} |`
      );
    }

    lines.push("");

    // 互动率分析
    lines.push("## 互动率分析（点赞率 = 点赞/播放）");
    lines.push("");
    const withEngagement = stats.posts
      .filter((p) => p.stats.views > 100)
      .map((p) => ({
        ...p,
        likeRate: p.stats.views > 0 ? p.stats.likes / p.stats.views : 0,
        shareRate: p.stats.views > 0 ? p.stats.shares / p.stats.views : 0,
      }))
      .sort((a, b) => b.likeRate - a.likeRate);

    lines.push("| 标题 | 播放 | 点赞率 | 分享率 |");
    lines.push("|------|:----:|:------:|:------:|");
    for (const p of withEngagement.slice(0, 15)) {
      const title = p.title.substring(0, 25) || `(无标题)`;
      lines.push(
        `| ${title} | ${p.stats.views} | ${(p.likeRate * 100).toFixed(2)}% | ${(p.shareRate * 100).toFixed(2)}% |`
      );
    }
    lines.push("");

    // 分类统计建议
    lines.push("## 数据洞察建议");
    lines.push("");
    if (byViews.length > 0) {
      const top = byViews[0];
      lines.push(`- **播放量最高**: 《${top.title.substring(0, 30)}》— ${top.stats.views} 次播放`);
    }
    if (withEngagement.length > 0) {
      const topLike = withEngagement[0];
      lines.push(
        `- **点赞率最高**: 《${topLike.title.substring(0, 30)}》— ${(topLike.likeRate * 100).toFixed(2)}%`
      );
    }
    const avgViews =
      stats.posts.reduce((s, p) => s + p.stats.views, 0) / stats.posts.length;
    lines.push(`- **平均播放量**: ${Math.round(avgViews)}`);
  }

  const reportPath = path.join(dir, "report.md");
  fs.writeFileSync(reportPath, lines.join("\n"), "utf-8");
  console.log(`✓ 分析报告: ${reportPath}`);
}

// ── 主流程 ────────────────────────────────────────────────────────

async function main(): Promise<void> {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const executablePath = findChrome();
  console.log(`使用 Chrome: ${executablePath}`);

  // 共享与 login-relay / upload-driver 相同的 `.auth/wechat/` 目录 —— Chrome
  // profile 结构是 puppeteer-core 和 playwright 通用的（两者都落在 Default/
  // 下，cookie 文件是 sqlite），这样 QR 扫码一次，抓取、发布都不用再登。
  const userDataDir = path.resolve(
    process.env.WECHAT_USER_DATA_DIR ?? ".auth/wechat"
  );
  fs.mkdirSync(userDataDir, { recursive: true });

  const browser: Browser = await puppeteer.launch({
    headless: false,
    executablePath,
    userDataDir,
    defaultViewport: null,
    args: [
      "--window-size=1280,900",
      "--disable-blink-features=AutomationControlled",
    ],
  });

  const stats: ChannelStats = {
    fetchedAt: new Date().toISOString(),
    overview: {},
    posts: [],
    rawResponses: [],
  };

  try {
    const page = await browser.newPage();

    // 隐藏 webdriver 标志，避免被检测为机器人
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, "webdriver", { get: () => false });
    });

    // 直接跳到 stats 页，让服务端决定是否重定向到登录。
    // 这比"先打开首页→猜测登录态"更可靠 —— 已登录就直接加载数据，
    // 未登录会被重定向到 login / passport 域名，我们再等扫码。
    console.log("正在打开微信视频号统计页 (/micro/statistic/post) ...");
    try {
      await page.goto(STATS_POST_MICRO_URL, { waitUntil: "networkidle2", timeout: 30_000 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.log(`⚠️ 初次加载超时，继续流程：${msg.slice(0, 120)}`);
    }

    const afterNav = page.url();
    console.log(`  → 实际落地 URL: ${afterNav}`);

    const onAuthPage =
      /\/(statistic|platform|micro|finder)\b/.test(afterNav) &&
      !/\/login|passport\.weixin|\/auth\b/.test(afterNav);

    if (!onAuthPage) {
      const domProbe = await page
        .evaluate(() =>
          !!document.querySelector('.weui-desktop-account, [class*="post-btn"], a[href*="/platform/post"]')
        )
        .catch(() => false);
      if (!domProbe) {
        console.log(`  ⚠️ 看起来未登录（URL=${afterNav}），等待扫码...`);
        await waitForLogin(page);
        await page.goto(STATS_POST_MICRO_URL, { waitUntil: "networkidle2", timeout: 30_000 }).catch(() => undefined);
      } else {
        console.log("✓ DOM 检测通过，已登录");
      }
    } else {
      console.log("✓ 已登录（直达统计页）");
    }

    // 先访问 /micro/ 变体让页面环境初始化（_aid 等存入 localStorage）
    await captureStatsPage(page, STATS_POST_MICRO_URL, "帖子统计 /micro", stats);

    // 如果页面自己的 XHR 没触发 post_list，就从页面 context 里直接调 API
    if (stats.posts.length === 0) {
      console.log("正在从页面 context 直接调用 post_list API...");
      const direct = await callPostListApi(page);
      if (direct && Array.isArray(direct.list)) {
        console.log(`  ↳ 直调返回 ${direct.list.length} 条`);
        stats.rawResponses.push({
          url: `${CHANNELS_URL}/micro/statistic/cgi-bin/mmfinderassistant-bin/statistic/post_list?direct=true`,
          timestamp: new Date().toISOString(),
          status: 200,
          data: { errCode: 0, errMsg: "direct api call", data: direct },
        });
        for (const item of direct.list) {
          const post = parseFeedItem(item);
          if (post && !stats.posts.find((p) => p.feedId === post.feedId)) {
            stats.posts.push(post);
          }
        }
      }
    }

    // 再访问 /platform/ 变体，补充聚合数据
    await captureStatsPage(page, STATS_POST_URL, "帖子统计 /platform", stats);

    // 采集概览统计
    await captureStatsPage(page, STATS_OVERVIEW_URL, "概览统计", stats);

    // ── 内联深抓（原 scrape-detail-deep.ts 的工作）──────────────────
    // 之前：fetch-stats 只写列表；scrape-detail-deep 用 CDP 连外部 Chrome
    // 二次抓。结果就是"15 抓到但只分析 11"——新视频在 merged.json 缺席。
    // 现在：同一会话一次走完列表 + 逐条深抓，保证下游 merged.json 完整。
    if (stats.posts.length > 0) {
      try {
        // finder_id 已在 callPostListApi 里校验过存在；这里再读一次
        const finderId = await page
          .evaluate(() => localStorage.getItem("finder_username"))
          .catch(() => null);
        if (finderId) {
          await fetchAndWriteDeep(page, stats.posts, finderId);
        } else {
          console.log("\n⚠️ 跳过深抓：localStorage.finder_username 为空");
        }
      } catch (err) {
        console.log(`\n⚠️ 深抓整体失败：${err instanceof Error ? err.message : String(err)}`);
      }
    } else {
      console.log("\n⚠️ 跳过深抓：列表为空");
    }

  } finally {
    // 保存原始数据
    const ts = new Date().toISOString().replace(/[:.]/g, "-").replace("T", "_").substring(0, 19);
    const rawPath = path.join(OUTPUT_DIR, `raw-${ts}.json`);
    fs.writeFileSync(rawPath, JSON.stringify(stats, null, 2), "utf-8");

    console.log(`\n========== 采集完成 ==========`);
    console.log(`✓ 原始数据: ${rawPath}`);
    console.log(`  - API 响应: ${stats.rawResponses.length} 条`);
    console.log(`  - 帖子数量: ${stats.posts.length} 条`);

    generateReport(stats, OUTPUT_DIR);

    await browser.close();
  }
}

main().catch((err: unknown) => {
  if (err instanceof Error) {
    console.error("\n脚本执行失败:", err.message);
  } else {
    console.error("\n脚本执行失败:", err);
  }
  process.exit(1);
});
