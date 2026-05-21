/**
 * 视频号详情数据全自动抓取（API 直调版）
 *
 * 通过分析 HAR 定位两个核心接口：
 *   1. POST /statistic/get_feed_lost_rate  → 留存曲线 (items: {sec, rate}[])
 *   2. POST /statistic/feed_aggreagate_data_by_tab_type → 按来源分 tab 的 7 天明细
 *
 * 基准指标（完播率/均看秒/跳过率/播放/分享/收藏等）已在 out/channel-stats/stats-*.json
 * 里，无需重抓。本脚本只补这两项缺失信号。
 *
 * 策略：复用 Chrome CDP 的已登录会话，在页面上下文里 fetch() 调 API（自动带 cookie）。
 *
 * 前置：Chrome 带 --remote-debugging-port=9222 启动，已登录视频号后台，
 *       至少有一个 channels.weixin.qq.com 标签页打开。
 *
 * 用法：npm run scrape-detail-deep
 * 输出：data_analysis/detail-deep/<feedId>.json + _summary-<ts>.json + merged.json
 */
import "../lib/env.js";
import puppeteer, { type Page } from "puppeteer-core";
import fs from "node:fs";
import path from "node:path";

const CDP_URL = "http://localhost:9222";
const OUT_DIR = "data_analysis/detail-deep";
const STATS_GLOB_DIR = "out/channel-stats";
const API_BASE =
  "https://channels.weixin.qq.com/micro/statistic/cgi-bin/mmfinderassistant-bin/statistic";

// ── Types ──────────────────────────────────────────────────────────

interface StatsPost {
  id: string;
  title: string;
  publishedAt: string;
  publishTs: number;
  durationSec: number;
  stats: Record<string, number>;
  performance: Record<string, number>;
}

interface LostRateItem {
  sec: number;
  rate: number;
}

interface LostRateResponse {
  errCode: number;
  errMsg?: string;
  data?: {
    items?: LostRateItem[];
    videoLen?: number;
    maxLostRateSec?: number;
    mediaType?: number;
  };
}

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

interface DeepDetail {
  feedId: string;
  title: string;
  publishedAt: string;
  durationSec: number;
  capturedAt: string;
  baseline: Record<string, number>;
  retention: { items: LostRateItem[]; videoLen: number; maxLostRateSec: number } | null;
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

// ── Utils ──────────────────────────────────────────────────────────

function pickStatsFile(): string {
  // Prefer the newest file whose posts carry a numeric `id` (feedId). Older
  // exporter schema has this; a newer one uses objectId/objectNonce which do
  // not match the API's feedId parameter.
  const files = fs
    .readdirSync(STATS_GLOB_DIR)
    .filter((f) => f.startsWith("stats-") && f.endsWith(".json"))
    .sort()
    .reverse();
  for (const f of files) {
    const full = path.join(STATS_GLOB_DIR, f);
    try {
      const d = JSON.parse(fs.readFileSync(full, "utf8")) as { posts?: Array<Record<string, unknown>> };
      const first = d.posts?.[0];
      if (first && typeof first.id === "string" && /^\d{15,}$/.test(first.id)) {
        return full;
      }
    } catch { /* skip */ }
  }
  throw new Error(
    `${STATS_GLOB_DIR}/stats-*.json 中找不到含数字 id 的版本。请重跑 npm run fetch-stats 生成正确 schema。`
  );
}

function extractPosts(file: string): StatsPost[] {
  const d = JSON.parse(fs.readFileSync(file, "utf8")) as { posts?: StatsPost[] };
  if (!Array.isArray(d.posts)) throw new Error(`${file} 缺少 posts 数组`);
  return d.posts;
}

function sumTabData(data: TabData): Record<keyof TabData, number> {
  const out: Record<string, number> = {};
  for (const key of Object.keys(data) as Array<keyof TabData>) {
    const arr = data[key] ?? [];
    out[key] = arr.reduce((acc, v) => acc + (Number(v) || 0), 0);
  }
  return out as Record<keyof TabData, number>;
}

// ── API calls executed inside the page ─────────────────────────────

interface ApiCallInput {
  url: string;
  body: Record<string, unknown>;
}

interface ApiCallOutput {
  ok: boolean;
  status: number;
  body: unknown;
  error?: string;
}

async function callApi(page: Page, input: ApiCallInput): Promise<ApiCallOutput> {
  const serialized = JSON.stringify(input);
  return (await page.evaluate(async (rawInput) => {
    const { url, body } = JSON.parse(rawInput) as ApiCallInput;
    try {
      const r = await fetch(url, {
        method: "POST",
        credentials: "include",
        cache: "no-cache",
        headers: {
          "Content-Type": "application/json",
          Accept: "*/*",
        },
        body: JSON.stringify(body),
      });
      const respBody = (await r.json().catch(() => null)) as unknown;
      return { ok: r.ok, status: r.status, body: respBody };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        body: null,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }, serialized)) as ApiCallOutput;
}

async function getFinderId(page: Page): Promise<string> {
  const id = (await page.evaluate(() => localStorage.getItem("finder_username"))) as
    | string
    | null;
  if (!id) {
    throw new Error(
      "localStorage['finder_username'] 为空。请确认你在视频号后台已登录并至少访问过一次首页。"
    );
  }
  return id;
}

// ── Main per-feed fetch ─────────────────────────────────────────────

async function fetchFeedDeep(
  page: Page,
  post: StatsPost,
  finderId: string,
  startTs: number,
  endTs: number
): Promise<DeepDetail> {
  const errors: string[] = [];

  // 1. Retention curve
  const lostRateCall = await callApi(page, {
    url: `${API_BASE}/get_feed_lost_rate`,
    body: {
      feedId: post.id,
      timestamp: String(Date.now()),
      _log_finder_uin: null,
      _log_finder_id: finderId,
      rawKeyBuff: null,
      pluginSessionId: null,
      scene: 7,
      reqScene: 7,
    },
  });
  const lostRate = lostRateCall.body as LostRateResponse | null;
  if (!lostRate || lostRate.errCode !== 0) {
    errors.push(`get_feed_lost_rate: errCode=${lostRate?.errCode ?? "net"} ${lostRateCall.error ?? ""}`);
  }

  // 2. Aggregate by tab type (traffic source breakdown)
  const aggrCall = await callApi(page, {
    url: `${API_BASE}/feed_aggreagate_data_by_tab_type`,
    body: {
      startTs: String(startTs),
      endTs: String(endTs),
      interval: 3,
      feedId: post.id,
      timestamp: String(Date.now()),
      _log_finder_uin: null,
      _log_finder_id: finderId,
      rawKeyBuff: null,
      pluginSessionId: null,
      scene: 7,
      reqScene: 7,
    },
  });
  const aggr = aggrCall.body as AggregateResponse | null;
  if (!aggr || aggr.errCode !== 0) {
    errors.push(
      `feed_aggreagate: errCode=${aggr?.errCode ?? "net"} ${aggrCall.error ?? ""}`
    );
  }

  const tabTypes =
    aggr?.data?.feedData?.[0]?.dataByTabtype?.map((t) => ({
      tabType: t.tabType,
      tabTypeName: t.tabTypeName,
      totals: sumTabData(t.data),
      daily: t.data,
    })) ?? null;

  return {
    feedId: post.id,
    title: post.title,
    publishedAt: post.publishedAt,
    durationSec: post.durationSec,
    capturedAt: new Date().toISOString(),
    baseline: { ...post.stats, ...post.performance },
    retention:
      lostRate?.data && Array.isArray(lostRate.data.items)
        ? {
            items: lostRate.data.items,
            videoLen: lostRate.data.videoLen ?? post.durationSec,
            maxLostRateSec: lostRate.data.maxLostRateSec ?? -1,
          }
        : null,
    bySource: tabTypes
      ? { startTs, endTs, tabTypes }
      : null,
    errors,
  };
}

// ── Main ────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const statsFile = pickStatsFile();
  const posts = extractPosts(statsFile);
  console.log(`加载 ${posts.length} 条视频（来源: ${statsFile}）`);

  console.log(`连接 Chrome CDP: ${CDP_URL}`);
  const browser = await puppeteer.connect({ browserURL: CDP_URL });
  const pages = await browser.pages();
  const page = pages.find((p) => p.url().includes("channels.weixin.qq.com"));
  if (!page) {
    throw new Error("未找到 channels.weixin.qq.com 标签页。请在 Chrome 中先打开视频号后台并登录。");
  }
  console.log(`复用会话: ${page.url().slice(0, 80)}`);

  const finderId = await getFinderId(page);
  console.log(`finderId: ${finderId.slice(0, 48)}...`);

  // 7-day window ending today 00:00 local
  const now = new Date();
  const todayUtcStart = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate()
  );
  const endTs = Math.floor(todayUtcStart / 1000);
  const startTs = endTs - 7 * 86400;
  console.log(
    `时间窗口: ${new Date(startTs * 1000).toISOString().slice(0, 10)} ~ ${new Date(
      endTs * 1000
    )
      .toISOString()
      .slice(0, 10)}\n`
  );

  const results: DeepDetail[] = [];
  for (let i = 0; i < posts.length; i++) {
    const p = posts[i];
    process.stdout.write(
      `[${i + 1}/${posts.length}] ${p.id}  ${p.title.slice(0, 24)}  ... `
    );
    const r = await fetchFeedDeep(page, p, finderId, startTs, endTs);
    results.push(r);
    fs.writeFileSync(
      path.join(OUT_DIR, `${p.id}.json`),
      JSON.stringify(r, null, 2)
    );
    const ok = r.errors.length === 0;
    const retPts = r.retention?.items?.length ?? 0;
    const srcN = r.bySource?.tabTypes?.length ?? 0;
    console.log(`${ok ? "✓" : "✗"} retention=${retPts}pts sources=${srcN}${ok ? "" : " ⚠️ " + r.errors.join("; ")}`);
    await new Promise((r) => setTimeout(r, 200)); // polite throttle
  }

  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const summaryPath = path.join(OUT_DIR, `_summary-${ts}.json`);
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
          topSources:
            r.bySource?.tabTypes
              ?.map((t) => ({ name: t.tabTypeName, browse: t.totals.browse }))
              ?.sort((a, b) => b.browse - a.browse)
              ?.slice(0, 5) ?? [],
          errors: r.errors,
        })),
      },
      null,
      2
    )
  );
  console.log(`\n汇总: ${summaryPath}`);

  // Also write a merged single file for downstream analysis
  const mergedPath = path.join(OUT_DIR, "merged.json");
  fs.writeFileSync(mergedPath, JSON.stringify({ results }, null, 2));
  console.log(`合并: ${mergedPath}`);

  await browser.disconnect();
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
