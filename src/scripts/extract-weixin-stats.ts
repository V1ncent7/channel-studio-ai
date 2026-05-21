import puppeteer from "puppeteer-core";
import fs from "fs";
import path from "path";

const OUTPUT_DIR = "out/channel-stats";
fs.mkdirSync(OUTPUT_DIR, { recursive: true });

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

const results: {
  capturedAt: string;
  overview: Record<string, unknown>;
  posts: Array<{
    feedId: string; title: string; cover: string; publishTime: string;
    duration: number; stats: Record<string, number>;
  }>;
  rawCalls: Array<{ url: string; ts: number; data: unknown }>;
} = { capturedAt: new Date().toISOString(), overview: {}, posts: [], rawCalls: [] };

console.log("Connecting to Chrome via CDP at http://localhost:9222...");
const browser = await puppeteer.connect({ browserURL: "http://localhost:9222" });
const pages = await browser.pages();
console.log(`Found ${pages.length} open page(s)`);

const page = pages[0] ?? (await browser.newPage());
await page.setViewport({ width: 1280, height: 900 });

page.on("response", async (response) => {
  const url = response.url();
  if (!url.includes("weixin.qq.com") && !url.includes("/cgi-bin/")) return;
  const ct = response.headers()["content-type"] ?? "";
  if (!ct.includes("json") && !url.includes("/cgi-bin/")) return;
  try {
    const body = await response.json() as unknown;
    results.rawCalls.push({ url: url.split("?")[0], ts: Date.now(), data: body });
    process.stdout.write(`  ↳ ${url.replace(/^https?:\/\/[^/]+/, "").substring(0, 72)}\n`);
  } catch { /* not json */ }
});

console.log("\nNavigating to WeChat Channels stats...");
await page.goto("https://channels.weixin.qq.com/platform/statistic/post", {
  waitUntil: "networkidle2", timeout: 30000,
});
await sleep(2500);

const loggedIn = await page.evaluate(() =>
  window.location.href.includes("/platform/") && !window.location.href.includes("/login")
);
if (!loggedIn) {
  console.log("⚠️  Not logged in. Waiting up to 90s for you to log in...");
  await page.waitForFunction(
    () => window.location.href.includes("/platform/"),
    { timeout: 90000, polling: 2000 }
  ).catch(() => console.log("Login timeout."));
}

const clickByText = (text: string) => page.evaluate((t: string) => {
  const el = [...document.querySelectorAll("span,div,button,label,a,li")]
    .find((e): e is HTMLElement =>
      e.children.length === 0 && e.textContent?.trim() === t &&
      (e as HTMLElement).offsetParent !== null
    );
  if (el) { el.click(); return true; }
  return false;
}, text);

// ── Switch to 近30天 ──
console.log("→ 近30天");
await clickByText("近30天"); await sleep(2500);

// ── Switch to 单篇视频 ──
console.log("→ 单篇视频");
await clickByText("单篇视频"); await sleep(3000);

// Scroll + paginate
for (let pg = 0; pg < 5; pg++) {
  for (let i = 0; i < 6; i++) { await page.evaluate(() => window.scrollBy(0, 600)); await sleep(350); }
  await sleep(1200);
  const more = await page.evaluate(() => {
    const btn = [...document.querySelectorAll("li.ant-pagination-next,button")]
      .find((el): el is HTMLElement =>
        !(el as HTMLElement).className.includes("disabled") &&
        (el.textContent?.trim() === "下一页" || (el as HTMLElement).className.includes("pagination-next")) &&
        (el as HTMLElement).offsetParent !== null
      );
    if (btn) { btn.click(); return true; }
    return false;
  });
  if (!more) break;
  await sleep(2500);
}

// ── Back to 全部视频 ──
console.log("→ 全部视频");
await clickByText("全部视频"); await sleep(2500);

// ── Parse ──
for (const call of results.rawCalls) {
  const d = call.data as Record<string, unknown>;
  if (!d || typeof d !== "object") continue;
  const feeds = (d?.data as Record<string,unknown>)?.feeds
    ?? (d?.data as Record<string,unknown>)?.list
    ?? (d?.data as Record<string,unknown>)?.items
    ?? d?.feeds ?? d?.list ?? [];
  for (const f of (Array.isArray(feeds) ? feeds : []) as Record<string, unknown>[]) {
    const feedId = String(f.feedId ?? f.id ?? f.objectId ?? "");
    if (!feedId || results.posts.find(p => p.feedId === feedId)) continue;
    const stat = (typeof f.stat === "object" && f.stat ? f.stat : f) as Record<string, unknown>;
    results.posts.push({
      feedId,
      title: String(f.title ?? f.desc ?? f.description ?? ""),
      cover: String(f.cover ?? f.thumbUrl ?? ""),
      publishTime: String(f.createTime ?? f.publishTime ?? f.ctime ?? ""),
      duration: Number(f.duration ?? 0),
      stats: {
        views:     Number(stat.readCount ?? stat.viewCount ?? stat.playCount ?? stat.views ?? 0),
        likes:     Number(stat.likeCount ?? stat.likes ?? 0),
        shares:    Number(stat.shareCount ?? stat.shares ?? 0),
        comments:  Number(stat.commentCount ?? stat.comments ?? 0),
        bookmarks: Number(stat.collectionCount ?? stat.bookmarks ?? 0),
        followers: Number(stat.followCount ?? stat.newFollowers ?? 0),
      },
    });
  }
  const ov = (d?.data as Record<string,unknown>)?.overview ?? d?.overview;
  if (ov && typeof ov === "object") Object.assign(results.overview, ov);
}

// ── Save ──
const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const rawPath = path.join(OUTPUT_DIR, `raw-${ts}.json`);
fs.writeFileSync(rawPath, JSON.stringify(results, null, 2));
console.log(`\n✓ Saved: ${rawPath}`);
console.log(`  API calls:  ${results.rawCalls.length}`);
console.log(`  Posts:      ${results.posts.length}`);

if (results.posts.length > 0) {
  const sorted = [...results.posts].sort((a, b) => b.stats.views - a.stats.views);
  const lines = [
    "# 微信视频号数据分析报告",
    `\n**采集时间**: ${results.capturedAt}  **帖子总数**: ${results.posts.length}`,
    "\n## 播放量排行\n",
    "| # | 标题 | 播放 | 点赞 | 分享 | 收藏 | 评论 |",
    "|---|------|:---:|:---:|:---:|:---:|:---:|",
    ...sorted.slice(0, 30).map((p, i) =>
      `| ${i+1} | ${p.title.slice(0, 28) || "(无标题)"} | ${p.stats.views} | ${p.stats.likes} | ${p.stats.shares} | ${p.stats.bookmarks} | ${p.stats.comments} |`
    ),
    "\n## 互动率（播放>100）\n",
    "| 标题 | 播放 | 点赞率 | 分享率 |",
    "|------|:---:|:---:|:---:|",
    ...sorted
      .filter(p => p.stats.views > 100)
      .map(p => ({ ...p, lr: p.stats.views > 0 ? p.stats.likes / p.stats.views : 0, sr: p.stats.views > 0 ? p.stats.shares / p.stats.views : 0 }))
      .sort((a, b) => b.lr - a.lr).slice(0, 15)
      .map(p => `| ${p.title.slice(0, 28) || "(无标题)"} | ${p.stats.views} | ${(p.lr*100).toFixed(2)}% | ${(p.sr*100).toFixed(2)}% |`),
  ];
  const rptPath = path.join(OUTPUT_DIR, "report.md");
  fs.writeFileSync(rptPath, lines.join("\n"));
  console.log(`✓ Report:   ${rptPath}`);
}

await browser.disconnect();
console.log("Done.");
