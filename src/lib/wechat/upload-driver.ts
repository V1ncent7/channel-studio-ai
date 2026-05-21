/**
 * WeChat Upload Driver (Phase D) — auto-fill the 视频号助手 publish form
 * with bundle artifacts. By default STOPS before clicking the final
 * "发布" button so the operator can eyeball + click (risk ≈ zero).
 *
 * Set WECHAT_AUTO_SUBMIT=true (or pass autoSubmit: true) to let the
 * driver click the final button itself.
 *
 * DOM selectors target the desktop web version as of 2026-04. WeChat
 * iterates the UI a few times per year — selectors are centralized in
 * `SELECTORS` so they're easy to re-target when the page changes.
 */
import path from "node:path";
import {existsSync, mkdirSync, writeFileSync} from "node:fs";
import {spawn} from "node:child_process";
import type {BrowserContext, Frame, Page} from "playwright";
import {WECHAT_UPLOAD_URL, getOrCreatePage, launchAuthContext} from "./auth-context";

/**
 * 2026-04-20 根因: WeChat 视频号助手使用 wujie 微前端
 * (https://wujie-micro.github.io/)。发布表单整个渲染在一个
 * `<iframe name="content" data-wujie-flag>` 的子 document 里。
 *
 * Playwright 的 `page.locator(...)` 会自动穿 iframe（所以 title/
 * description 填写能成功）；但 `page.evaluate`、`page.$$`、
 * `page.content()` 只看主文档 —— 主文档里连 `<input>` 标签都没有,
 * 所以 snapshot-diff 封面 / 定时文本爬虫 全部拿到空集然后挂掉。
 *
 * 这个 helper 返回 wujie 子 frame（如果已 mount）,否则返回 page 本身
 * 作为降级。所有需要 evaluate / querySelectorAll / content 的代码
 * 都必须走这个 ctx,不要再直接用 page。
 */
const getContentCtx = async (page: Page): Promise<Page | Frame> => {
  // wujie 默认把 iframe 命名为 "content",url 可能停在 empty.html
  // 但 document 已被 wujie 注入成子 app 的 DOM。所以判断方式:
  // 找 name='content' 的 frame,并 evaluate 看里面有没有实际 form 元素。
  for (const frame of page.frames()) {
    if (frame === page.mainFrame()) continue;
    try {
      const hasForm = await frame.evaluate(
        () => document.querySelectorAll('input, [contenteditable="true"], button').length > 0
      ).catch(() => false);
      if (hasForm) return frame;
    } catch {
      /* detached or cross-origin — skip */
    }
  }
  return page;
};

/**
 * Open a folder in the OS file manager (macOS Finder / Windows Explorer).
 * Best-effort — silent on failure. Used to put cover.png one drag away when
 * automated cover upload fails.
 */
const openInFileManager = (dir: string): void => {
  try {
    const cmd = process.platform === "darwin" ? "open"
              : process.platform === "win32" ? "explorer"
              : "xdg-open";
    spawn(cmd, [dir], {stdio: "ignore", detached: true}).unref();
  } catch {
    /* non-fatal */
  }
};

export interface UploadBundle {
  videoPath: string;
  coverPath: string;
  displayTitle: string;
  fullTitle: string;
  description: string;
  hashtags: string[];
  /** ISO-8601. When set the driver tries to switch to 定时发布 and fill the
   *  datetime input. Best-effort — silently skipped if WeChat's schedule UI
   *  can't be found. */
  scheduledAt?: string;
}

export interface UploadDriverOptions {
  userDataDir?: string;
  headless?: boolean;
  autoSubmit?: boolean;
  /** timeout for individual step waits (ms) */
  timeoutMs?: number;
  /**
   * If set, screenshots + page HTML are saved here when a selector times out.
   * Makes it possible to post-mortem "WeChat changed their DOM again" without
   * re-running the whole generate pipeline. Typical: the entry.bundleDir.
   */
  debugDumpDir?: string;
}

export interface UploadDriverResult {
  success: boolean;
  submitted: boolean;
  /** WeChat feedId if extractable post-submit, else null */
  feedId: string | null;
  /** human-readable log of steps performed */
  log: string[];
  error?: string;
}

// ── DOM selectors — centralized, single source of truth ─────────────
//
// If WeChat updates their UI, edit ONLY this block. Every selector has
// a fallback chain — Playwright's .or() lets us be resilient.
//
// TRAP DOCUMENTED 2026-04-20: The 视频号助手 page contains a HIDDEN input
// with placeholder "有趣的合集标题更容易吸引粉丝" (the 合集/album title
// field, shown only when creating a series). A naive `input[placeholder*="标题"]`
// selector matches it, `.first()` locks onto the hidden element, and
// `waitFor({state:"visible"})` never resolves → 30s timeout.
// Every selector below now EXCLUDES 合集/集锦 variants AND uses Playwright's
// `:visible` pseudo to ignore hidden matches entirely.
const SELECTORS = {
  /** The video upload input — `<input type="file" accept="video/*">` */
  videoFileInput: 'input[type="file"][accept*="video"]',
  /** Title field — broadened placeholder patterns + excludes 合集/集锦 traps.
   *  ORDER MATTERS: most-specific first so .first() picks the right one. */
  titleInput: [
    'input[placeholder*="填写标题"]:visible',
    'input[placeholder*="视频标题"]:visible',
    'input[placeholder*="输入标题"]:visible',
    'input[placeholder*="添加标题"]:visible',
    'input[placeholder*="请输入"][placeholder*="标题"]:not([placeholder*="合集"]):not([placeholder*="集锦"]):visible',
    'input[placeholder*="标题"]:not([placeholder*="合集"]):not([placeholder*="集锦"]):not([placeholder*="话题"]):visible',
    // Last-resort: first visible text input inside a post-form container
    '[class*="post"] input[type="text"]:visible',
    '[class*="form"] input[type="text"][maxlength]:visible',
  ].join(", "),
  /** Description textarea — contentEditable div in current UI */
  descriptionEditor: [
    '.input-editor:visible',
    'div[contenteditable="true"][data-placeholder]:visible',
    'div[contenteditable="true"][placeholder]:visible',
    '[class*="description"] div[contenteditable]:visible',
    '[class*="editor"] div[contenteditable="true"]:visible',
  ].join(", "),
  /** Hashtag trigger — "添加话题" button */
  hashtagTrigger: 'button:has-text("添加话题"):visible, .post-topic-btn:visible, [class*="topic-add"]:visible',
  /** Cover image upload trigger */
  coverTrigger: '.post-cover-wrap:visible, [class*="upload-cover"]:visible, [class*="cover-upload"]:visible',
  coverFileInput: 'input[type="file"][accept*="image"]',
  /** Final publish button — disabled until video uploaded + title filled */
  publishButton: 'button:has-text("发表"):visible, button:has-text("发布"):visible, .weui-desktop-btn_primary:visible',
} as const;

const pushLog = (log: string[], msg: string): void => {
  log.push(`${new Date().toISOString().slice(11, 19)} ${msg}`);
  console.log(`[upload-driver] ${msg}`);
};

/**
 * 在 WeChat 页面右上角注入一个 fixed 悬浮横幅，列出 driver 已完成的步骤
 * 和需要操作者手工补齐的 TODO。比 terminal log 直观 100 倍 —— 你不用切
 * 窗口就知道要做什么。banner 会随 driver 进度实时刷新。
 */
const renderOverlay = async (
  page: Page,
  status: {
    title: boolean;
    description: boolean;
    cover: boolean;
    schedule: boolean | null;  // null = not requested
    coverPath: string;
    scheduledDisplay: string | null;
    bundleDir: string;
  }
): Promise<void> => {
  const payload = {
    title: status.title,
    description: status.description,
    cover: status.cover,
    schedule: status.schedule,
    coverName: path.basename(status.coverPath),
    scheduledDisplay: status.scheduledDisplay,
    bundleDir: status.bundleDir
  };
  await page.evaluate((s) => {
    const id = "__assist_overlay__";
    document.getElementById(id)?.remove();
    const box = document.createElement("div");
    box.id = id;
    Object.assign(box.style, {
      position: "fixed", top: "16px", right: "16px", zIndex: "2147483647",
      width: "340px", padding: "16px 18px", borderRadius: "10px",
      background: "rgba(20, 22, 28, 0.96)", color: "#fff",
      fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif", fontSize: "13px",
      lineHeight: "1.55", boxShadow: "0 8px 32px rgba(0,0,0,0.45)",
      border: "1px solid rgba(255,255,255,0.12)"
    });
    const row = (ok: boolean | null, label: string, detail: string): string => {
      const mark = ok === true ? "✅" : ok === null ? "—" : "⚠️";
      const color = ok === true ? "#4ebb7a" : ok === null ? "#888" : "#fa9d3b";
      return `<div style="margin-bottom:8px;">
        <div style="color:${color};font-weight:600;">${mark} ${label}</div>
        <div style="color:#ccc;font-size:12px;margin-left:20px;">${detail}</div>
      </div>`;
    };
    const pending = [!s.title, !s.description, !s.cover, s.schedule === false].filter(Boolean).length;
    const allOk = pending === 0;
    box.innerHTML = `
      <div style="font-weight:700;font-size:14px;margin-bottom:10px;color:${allOk ? "#4ebb7a" : "#fa9d3b"};">
        ${allOk ? "✅ 全部就绪，可以点发布" : `🤖 发布助手 · 还剩 ${pending} 步手动`}
      </div>
      ${row(s.title, "标题", "已填入 bundle.fullTitle")}
      ${row(s.description, "简介", "已填入 description + #话题")}
      ${row(s.cover, "封面", s.cover
        ? "已自动设置"
        : `请点封面区 → "本地上传" → 拖入 ${s.coverName}（Finder 已打开）`)}
      ${row(s.schedule, "定时发表", s.schedule === null
        ? "本条未设排期（走立即发布）"
        : s.schedule
          ? `已切换到定时发表 · ${s.scheduledDisplay}`
          : `请选"定时发表" → 填 ${s.scheduledDisplay}`)}
      <div style="margin-top:10px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.1);color:#888;font-size:11px;">
        完成后点 WeChat 的"发表"按钮 → 回总览点"标记已发布"
      </div>
    `;
    document.body.appendChild(box);
  }, payload).catch(() => undefined);
};

/**
 * WeChat 视频号助手 会在页面加载时弹一些阻塞 modal：
 *   - 「暂时无法使用该功能」（触发条件不明，可能账号限制 / 平台抖动）
 *   - 「切换视频号」（多账号选择器，未选即弹）
 *   - 「协议更新 / 公告 / 活动通知」
 * 这些 dialog 不点掉，后面的表单根本不会渲染 —— 我们的 title input
 * selector 永远 timeout。每次 goto 后都扫一遍，点掉所有"我知道了/
 * 关闭/稍后处理/确定"类通用关闭按钮。
 */
const dismissBlockingDialogs = async (page: Page, log: string[]): Promise<number> => {
  const dismissSelectors = [
    'button:has-text("我知道了"):visible',
    'button:has-text("知道了"):visible',
    'button:has-text("稍后"):visible',
    'button:has-text("稍后处理"):visible',
    'button:has-text("确定"):visible:not(:has-text("发布")):not(:has-text("发表"))',
    '[class*="dialog__close-btn"]:visible',
    '[class*="icon-btn"][class*="close"]:visible'
  ];
  let dismissed = 0;
  // Loop up to 3 rounds — dismissing one modal sometimes reveals another.
  for (let round = 0; round < 3; round++) {
    let thisRound = 0;
    for (const sel of dismissSelectors) {
      const count = await page.locator(sel).count().catch(() => 0);
      if (count === 0) continue;
      try {
        await page.locator(sel).first().click({timeout: 1500});
        thisRound += 1;
        dismissed += 1;
        pushLog(log, `已关闭阻塞 modal: ${sel.replace(":visible", "")}`);
        await page.waitForTimeout(600);
      } catch {
        /* locator may have vanished between count and click — fine */
      }
    }
    if (thisRound === 0) break;
  }
  return dismissed;
};

/**
 * Save a screenshot + HTML snippet of the current page so a selector-timeout
 * post-mortem doesn't require re-running the whole pipeline. Writes to
 * `<debugDumpDir>/wechat-debug-<ISO>.png` / `.html`. Best-effort — never throws.
 */
const dumpPageState = async (page: Page, debugDumpDir: string | undefined, tag: string, log: string[]): Promise<void> => {
  if (!debugDumpDir) return;
  try {
    if (!existsSync(debugDumpDir)) mkdirSync(debugDumpDir, {recursive: true});
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const pngPath = path.join(debugDumpDir, `wechat-debug-${tag}-${stamp}.png`);
    await page.screenshot({path: pngPath, fullPage: true}).catch(() => undefined);

    // 主文档的 HTML 几乎是空的(wujie iframe 外壳而已),必须同时抓 wujie 子 frame
    // 的 DOM 否则 dump 毫无诊断价值(我们 2026-04-20 就是踩在这个坑上)。
    const hostHtml = await page.content().catch(() => "");
    if (hostHtml) {
      writeFileSync(path.join(debugDumpDir, `wechat-debug-${tag}-${stamp}.host.html`), hostHtml, "utf8");
    }
    const ctx = await getContentCtx(page);
    if (ctx !== page) {
      const frameHtml = await (ctx as Frame).evaluate(() => document.documentElement.outerHTML).catch(() => "");
      if (frameHtml) {
        writeFileSync(path.join(debugDumpDir, `wechat-debug-${tag}-${stamp}.wujie.html`), frameHtml, "utf8");
      }
    } else {
      pushLog(log, `debug dump: wujie frame 未找到,只抓到主文档`);
    }
    pushLog(log, `debug dump saved → wechat-debug-${tag}-${stamp}.{png,host.html,wujie.html}`);
  } catch (err) {
    pushLog(log, `debug dump failed: ${err instanceof Error ? err.message : String(err)}`);
  }
};

/**
 * Wait for the video to finish uploading. WeChat gates the metadata form
 * (title / description / cover) on upload completion — if we try to fill
 * title while the file is still streaming, the form inputs simply don't
 * exist yet and our selector chain times out.
 *
 * Strategy: poll for ANY title-ish input to appear in DOM (visible),
 * up to `maxWaitMs`. This is much more tolerant than a fixed
 * waitForTimeout(3000), and matches real upload times (5-60s depending
 * on video size + network).
 */
const waitForUploadReady = async (
  page: Page,
  maxWaitMs: number,
  log: string[]
): Promise<boolean> => {
  const startedAt = Date.now();
  const pollMs = 1000;
  let lastReportAt = 0;

  while (Date.now() - startedAt < maxWaitMs) {
    const count = await page.locator(SELECTORS.titleInput).count().catch(() => 0);
    if (count > 0) {
      const elapsed = Math.round((Date.now() - startedAt) / 1000);
      pushLog(log, `视频上传就绪 (${elapsed}s) — 检测到标题输入框`);
      return true;
    }
    // Progress heartbeat every 10s
    const elapsed = Math.round((Date.now() - startedAt) / 1000);
    if (elapsed - lastReportAt >= 10) {
      pushLog(log, `等待视频上传 ${elapsed}s ...`);
      lastReportAt = elapsed;
    }
    await page.waitForTimeout(pollMs);
  }
  return false;
};

const fillTitleField = async (
  page: Page,
  title: string,
  log: string[],
  timeout: number,
  debugDumpDir?: string
): Promise<void> => {
  const titleEl = page.locator(SELECTORS.titleInput).first();
  try {
    await titleEl.waitFor({state: "visible", timeout});
  } catch (err) {
    await dumpPageState(page, debugDumpDir, "title-not-found", log);
    // Attach selector list to the error so the failure log tells the operator
    // which placeholder variants were tried — helps pattern-match WeChat DOM
    // drift without opening the debug dump.
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `找不到可见的标题输入框 (${timeout}ms 超时)。已尝试：${SELECTORS.titleInput}\n` +
        `原始错误：${msg}\n` +
        `调试文件已保存到 ${debugDumpDir ?? "(未提供 debugDumpDir)"}.`
    );
  }
  await titleEl.click({clickCount: 3}); // select existing text
  await titleEl.fill(title);
  pushLog(log, `填写标题: ${title}`);
};

const fillDescriptionField = async (
  page: Page,
  description: string,
  hashtags: string[],
  log: string[],
  timeout: number
): Promise<void> => {
  const desc = page.locator(SELECTORS.descriptionEditor).first();
  const available = await desc.isVisible({timeout}).catch(() => false);
  if (!available) {
    pushLog(log, "未找到简介编辑器 — 跳过简介 + hashtags");
    return;
  }
  const fullText = [description, ...hashtags].filter(Boolean).join(" ");
  await desc.click();
  await page.keyboard.insertText(fullText);
  pushLog(log, `填写简介 (${fullText.length} 字, ${hashtags.length} 个话题)`);
};

const uploadCoverImage = async (
  page: Page,
  coverPath: string,
  log: string[],
  timeout: number,
  debugDumpDir?: string
): Promise<boolean> => {
  if (!existsSync(coverPath)) {
    pushLog(log, `封面文件不存在: ${coverPath} — 跳过`);
    return false;
  }
  const resolvedPath = path.resolve(coverPath);

  // WeChat 视频号 的封面上传真实流程：
  //   1. 点 "设置封面"/封面区 → 弹 dialog（tabs：视频帧 / 上传封面）
  //   2. dialog 里的 input[type=file][accept=image] 才是正确的封面 input
  //   3. 直接全页 setInputFiles 会撞到第一个 image input —— 那常常是头像/
  //      预览/缩略图的 input（用户上次报告"小图对大图不对"就是这个原因）
  //
  // 新策略：
  //   a. 先 snapshot 打开 dialog 前的全部 image inputs
  //   b. 点 cover trigger
  //   c. 等 ≥1 个新 image input 出现（= dialog 内的 input）
  //   d. 对 NEW input setInputFiles（保证不撞到预先存在的非封面 input）
  //   e. 点确认按钮
  //   f. 任何一步失败 → 返回 false，overlay banner 会提示手动补

  try {
    // 关键前置: 等视频上传完成才渲染封面编辑区域。以"封面入口按钮可见"
    // 作为完成信号 —— 视频还在 uploading 时该按钮要么不存在,要么是
    // disabled overlay。最多等 60s(用户 23:45 那次踩到的坑就是 2s 就冲过来了)。
    pushLog(log, "等待视频上传完成 + 封面入口出现(最多 60s)...");
    const coverReady = await page.locator(SELECTORS.coverTrigger)
      .first()
      .waitFor({state: "visible", timeout: 60_000})
      .then(() => true).catch(() => false);
    if (!coverReady) {
      pushLog(log, `60s 内未找到封面入口,可能视频还在上传 — 跳过封面,由横幅提示手动`);
      await dumpPageState(page, debugDumpDir, "cover-trigger-never-visible", log);
      return false;
    }

    // WeChat 把表单渲染在 wujie iframe 里,page.$$ 拿的是主文档(空),
    // 必须在 wujie frame 里跑 snapshot-diff。
    const ctx = await getContentCtx(page);
    const ctxLabel = ctx === page ? "main-doc" : "wujie-frame";
    pushLog(log, `内容 context: ${ctxLabel}`);

    // a. 记录 dialog 打开前的 image input snapshot
    const preInputs = await (ctx as Page | Frame).$$eval(
      'input[type="file"][accept*="image"]',
      (nodes) => nodes.map((n) => (n as HTMLElement).outerHTML.slice(0, 200))
    ).catch(() => [] as string[]);
    pushLog(log, `预扫 image inputs: ${preInputs.length} 个(打开 dialog 前)`);

    // b. 点封面入口
    await page.locator(SELECTORS.coverTrigger).first().click({timeout}).catch(() => undefined);
    await page.waitForTimeout(1500);  // dialog 渲染

    // 找 "本地/上传封面" tab（有的 UI 默认就在这个 tab）
    const localTab = page.locator(
      'text=/本地上传|本地封面|上传封面|自定义封面/:visible'
    ).first();
    if (await localTab.count() > 0) {
      await localTab.click().catch(() => undefined);
      await page.waitForTimeout(600);
    }

    // c. 找 dialog 里新出现的 image input（diff 掉 preInputs） —— 也在 wujie frame
    const allInputs = await (ctx as Page | Frame).$$('input[type="file"][accept*="image"]');
    let newInputIdx = -1;
    for (let i = 0; i < allInputs.length; i++) {
      const html = await allInputs[i].evaluate((n) => (n as HTMLElement).outerHTML.slice(0, 200)).catch(() => "");
      if (!preInputs.includes(html)) {
        newInputIdx = i;
        break;
      }
    }
    pushLog(log, `dialog 后总 image inputs: ${allInputs.length} 个,NEW idx=${newInputIdx}`);

    // d. 优先用新 input（= dialog 内部），兜底用最后一个（可见位置最深的，通常就是 modal 内）
    const targetIdx = newInputIdx >= 0 ? newInputIdx : allInputs.length - 1;
    if (targetIdx < 0) {
      pushLog(log, "dialog 打开后仍找不到 image input — 跳过封面");
      await dumpPageState(page, debugDumpDir, "cover-dialog-no-input", log);
      return false;
    }

    await allInputs[targetIdx].setInputFiles(resolvedPath);
    pushLog(log, `封面(${ctxLabel} 内 input #${targetIdx}${newInputIdx >= 0 ? "=NEW" : "=LAST"}): ${path.basename(coverPath)}`);
    await page.waitForTimeout(2500);

    // e. 点确认按钮
    const confirmBtn = page.locator(
      'button:has-text("确定"):visible:not(:has-text("发")), button:has-text("完成"):visible, button:has-text("保存"):visible'
    ).first();
    if (await confirmBtn.count() > 0) {
      await confirmBtn.click().catch(() => undefined);
      pushLog(log, `封面 dialog 已确认`);
      await page.waitForTimeout(800);
    }
    return true;
  } catch (err) {
    pushLog(log, `封面上传异常: ${err instanceof Error ? err.message : err}`);
    await dumpPageState(page, debugDumpDir, "cover-exception", log);
    return false;
  }
};

/**
 * 切到「定时发布」并填入排期时间。整个步骤是 best-effort —— WeChat 的
 * 日期选择器是自定义组件，不同版本交互差异大（native datetime-local / 自
 * 定义 popup / 多段 select），任何一步失败都 log 提示后跳过，让操作者在
 * 浏览器里手工把时间填了。
 */
const selectScheduledPublish = async (
  page: Page,
  scheduledAt: string,
  log: string[],
  debugDumpDir?: string
): Promise<boolean> => {
  const when = new Date(scheduledAt);
  if (Number.isNaN(when.getTime())) {
    pushLog(log, `排期时间格式无效，跳过: ${scheduledAt}`);
    return false;
  }

  const pad = (n: number): string => String(n).padStart(2, "0");
  const isoLocal = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}T${pad(when.getHours())}:${pad(when.getMinutes())}`;
  const displayDate = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}`;
  const displayTime = `${pad(when.getHours())}:${pad(when.getMinutes())}`;

  try {
    // 关键: evaluate 必须在 wujie iframe 的 frame 里跑,主文档根本没有"定时"文本。
    const ctx = await getContentCtx(page);
    const ctxLabel = ctx === page ? "main-doc" : "wujie-frame";
    pushLog(log, `排期 context: ${ctxLabel}`);

    // 排期 section 通常在视频上传完成后才渲染,等它出现再动手
    // (最多 30s;超时则主文档里可能压根没这个功能 — 返回让 overlay 提示手动)
    const scheduleSectionReady = await (async () => {
      const startedAt = Date.now();
      while (Date.now() - startedAt < 30_000) {
        const hit = await (ctx as Page | Frame).evaluate(() => {
          const body = document.body;
          if (!body) return false;
          return body.innerText.includes("定时发表") || body.innerText.includes("定时发布");
        }).catch(() => false);
        if (hit) return true;
        await page.waitForTimeout(1000);
      }
      return false;
    })();

    if (!scheduleSectionReady) {
      pushLog(log, `30s 内 DOM 里未出现 "定时发表/定时发布" 文本 — 视频还没处理完或 UI 改版`);
      await dumpPageState(page, debugDumpDir, "schedule-section-not-rendered", log);
      return false;
    }

    // 动态在 wujie document 里搜"定时"关联的可点击元素 —— 比硬编码选择器更鲁棒
    const clickResult = await (ctx as Page | Frame).evaluate(() => {
      const patterns = ["定时发表", "定时发布"];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let bestHit: {el: Element; via: string} | null = null;
      let node: Node | null;
      while ((node = walker.nextNode())) {
        const txt = (node.textContent || "").trim();
        if (!patterns.some((p) => txt === p || txt.includes(p))) continue;
        // 找最近的可点击祖先
        let el: Element | null = node.parentElement;
        for (let i = 0; i < 6 && el; i++) {
          const tag = el.tagName.toLowerCase();
          const role = el.getAttribute("role");
          const hasClick = (el as HTMLElement).onclick != null;
          const isInteractive =
            tag === "label" || tag === "button" || tag === "input" ||
            role === "radio" || role === "button" ||
            hasClick ||
            (el.className || "").toString().match(/radio|btn|label|option|tab/i);
          if (isInteractive) {
            bestHit = {el, via: `${tag}${el.className ? "." + (el.className as string).slice(0, 40) : ""}`};
            break;
          }
          el = el.parentElement;
        }
        if (bestHit) break;
      }
      if (!bestHit) return {clicked: false, via: ""};
      // 直接调 HTMLElement.click() —— 最低的 Playwright click 拒绝率
      (bestHit.el as HTMLElement).click();
      return {clicked: true, via: bestHit.via};
    });

    if (!clickResult.clicked) {
      pushLog(log, `未找到「定时发表」可点击元素 — 跳过（overlay 会提示手动）`);
      await dumpPageState(page, debugDumpDir, "schedule-radio-missing", log);
      return false;
    }
    pushLog(log, `已点"定时发表"入口 via ${clickResult.via}`);
    await page.waitForTimeout(800);

    // 原生 datetime-local 优先
    const nativeDt = page.locator('input[type="datetime-local"]:visible').first();
    if (await nativeDt.count() > 0) {
      await nativeDt.fill(isoLocal);
      pushLog(log, `已填排期: ${isoLocal}（datetime-local）`);
      return true;
    }

    // 自定义 picker：同样要在 wujie document 里找 input
    const dateFilled = await (ctx as Page | Frame).evaluate(({ date, time }) => {
      const inputs = Array.from(document.querySelectorAll<HTMLInputElement>(
        'input[placeholder*="日期"], input[placeholder*="选择日期"], input[placeholder*="年"], [class*="date-picker"] input, [class*="DatePicker"] input'
      )).filter((i) => i.offsetParent !== null);
      const timeInputs = Array.from(document.querySelectorAll<HTMLInputElement>(
        'input[placeholder*="时间"], input[placeholder*="选择时间"], [class*="time-picker"] input, [class*="TimePicker"] input'
      )).filter((i) => i.offsetParent !== null);
      let dateOk = false, timeOk = false;
      if (inputs.length > 0) {
        inputs[0].focus();
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(inputs[0], date);
        inputs[0].dispatchEvent(new Event("input", {bubbles: true}));
        inputs[0].dispatchEvent(new Event("change", {bubbles: true}));
        dateOk = true;
      }
      if (timeInputs.length > 0) {
        timeInputs[0].focus();
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(timeInputs[0], time);
        timeInputs[0].dispatchEvent(new Event("input", {bubbles: true}));
        timeInputs[0].dispatchEvent(new Event("change", {bubbles: true}));
        timeOk = true;
      }
      return {dateOk, timeOk, dateCount: inputs.length, timeCount: timeInputs.length};
    }, {date: displayDate, time: displayTime});

    pushLog(log, `日期/时间填写: date=${dateFilled.dateOk ? "✓" : "✗"}(${dateFilled.dateCount} candidates), time=${dateFilled.timeOk ? "✓" : "✗"}(${dateFilled.timeCount} candidates)`);

    if (dateFilled.dateOk || dateFilled.timeOk) {
      // 触发一次 body 点击关掉 popup
      await page.locator("body").click({position: {x: 10, y: 10}}).catch(() => undefined);
      return true;
    }

    // 两步都失败：radio 点了但 picker 找不到 → 部分成功（用户只需手填时间）
    pushLog(log, `定时 radio 已切 但 picker 未找到 — overlay 会提示手填时间`);
    await dumpPageState(page, debugDumpDir, "schedule-picker-missing", log);
    return false;
  } catch (err) {
    pushLog(log, `排期填写异常: ${err instanceof Error ? err.message : err}`);
    await dumpPageState(page, debugDumpDir, "schedule-exception", log);
    return false;
  }
};

const uploadVideoFile = async (page: Page, videoPath: string, log: string[]): Promise<void> => {
  if (!existsSync(videoPath)) {
    throw new Error(`Video file not found: ${videoPath}`);
  }
  const fileInput = page.locator(SELECTORS.videoFileInput).first();
  await fileInput.setInputFiles(path.resolve(videoPath));
  pushLog(log, `已选择视频: ${path.basename(videoPath)}`);
};

const extractFeedIdAfterSubmit = async (page: Page): Promise<string | null> => {
  // After publish, WeChat usually redirects to /platform/post/list or
  // /platform/post/<feedId>. Best-effort extraction.
  await page.waitForLoadState("networkidle", {timeout: 20_000}).catch(() => undefined);
  const url = page.url();
  const match = url.match(/\/post\/(\d{15,})/) ?? url.match(/feedId=(\d{15,})/);
  return match?.[1] ?? null;
};

export const driveUpload = async (
  bundle: UploadBundle,
  options: UploadDriverOptions = {}
): Promise<UploadDriverResult> => {
  const log: string[] = [];
  const timeout = options.timeoutMs ?? 30_000;
  const autoSubmit = options.autoSubmit ?? process.env.WECHAT_AUTO_SUBMIT === "true";

  let context: BrowserContext | null = null;
  try {
    context = await launchAuthContext({
      userDataDir: options.userDataDir,
      headless: options.headless ?? false,
    });
    const page = await getOrCreatePage(context);

    pushLog(log, `打开发布页: ${WECHAT_UPLOAD_URL}`);
    await page.goto(WECHAT_UPLOAD_URL, {waitUntil: "domcontentloaded", timeout});

    // If we land on login, bail early — caller should re-run wechat:login.
    if (page.url().includes("/login")) {
      return {
        success: false,
        submitted: false,
        feedId: null,
        log,
        error: "会话已失效，请重新运行 `npm run wechat:login` 扫码登录",
      };
    }

    // Dismiss any blocking modals (e.g. 「暂时无法使用该功能」，「切换视频号」，
    // 协议更新公告等). These otherwise prevent the entire post form from rendering,
    // making every downstream selector look like a DOM-drift bug.
    await page.waitForTimeout(1500);
    await dismissBlockingDialogs(page, log);

    await uploadVideoFile(page, bundle.videoPath, log);

    // Poll for upload completion instead of fixed waitForTimeout —
    // WeChat only renders the metadata form (title / description / cover)
    // AFTER the video finishes uploading. 3s was a race; real uploads take
    // 5-60s depending on size + network. Cap at 2 min.
    const uploadMaxMs = Math.max(120_000, timeout * 4);
    const ready = await waitForUploadReady(page, uploadMaxMs, log);
    if (!ready) {
      await dumpPageState(page, options.debugDumpDir, "upload-never-ready", log);
      throw new Error(
        `视频上传超过 ${Math.round(uploadMaxMs / 1000)}s 仍未出现标题输入框 —— ` +
          `可能是网络过慢、视频文件过大，或 WeChat 改了 DOM。调试截图已保存。`
      );
    }

    const titleOk = await fillTitleField(page, bundle.fullTitle, log, timeout, options.debugDumpDir)
      .then(() => true).catch((err) => { pushLog(log, `标题填写失败: ${err instanceof Error ? err.message : err}`); return false; });
    let descOk = true;
    try {
      await fillDescriptionField(page, bundle.description, bundle.hashtags, log, timeout);
    } catch (err) {
      descOk = false;
      pushLog(log, `简介填写异常: ${err instanceof Error ? err.message : err}`);
    }

    // 强制 dump：表单出来后的快照。无论后续成败都留证据。
    await dumpPageState(page, options.debugDumpDir, "form-ready-preop", log);

    const coverOk = await uploadCoverImage(page, bundle.coverPath, log, timeout, options.debugDumpDir);

    // 定时发布：时间点必须 >= 当前 + 10 分钟（WeChat 硬规则）
    let scheduleOk: boolean | null = null;  // null = 未请求排期
    let scheduledDisplay: string | null = null;
    if (bundle.scheduledAt) {
      const when = new Date(bundle.scheduledAt);
      const pad = (n: number): string => String(n).padStart(2, "0");
      scheduledDisplay = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())} ${pad(when.getHours())}:${pad(when.getMinutes())}`;
      const minFuture = Date.now() + 10 * 60 * 1000;
      if (when.getTime() <= minFuture) {
        pushLog(log, `排期时间 ${bundle.scheduledAt} 距当前不足 10 分钟，WeChat 会拒绝 — 跳过`);
        scheduleOk = false;
      } else {
        scheduleOk = await selectScheduledPublish(page, bundle.scheduledAt, log, options.debugDumpDir);
      }
    }

    // 注入页面悬浮横幅，把状态 + 手动 TODO 直接摆在 WeChat 页面右上角
    await renderOverlay(page, {
      title: titleOk,
      description: descOk,
      cover: coverOk,
      schedule: scheduleOk,
      coverPath: bundle.coverPath,
      scheduledDisplay,
      bundleDir: path.dirname(bundle.coverPath)
    });

    // 只要封面失败了就打开 Finder —— 用户可以直接从文件夹拖 cover.png 进 WeChat
    if (!coverOk) {
      openInFileManager(path.dirname(bundle.coverPath));
      pushLog(log, `已打开 Finder 到 bundleDir —— cover.png 可直接拖入 WeChat 页面`);
    }

    if (!autoSubmit) {
      pushLog(log, `表单填写完毕（标题=${titleOk ? "✓" : "✗"} 简介=${descOk ? "✓" : "✗"} 封面=${coverOk ? "✓" : "✗"} 排期=${scheduleOk === null ? "—" : scheduleOk ? "✓" : "✗"}）— 详见页面右上角横幅`);
      // Leave the window open; caller decides when to close context.
      return {
        success: true,
        submitted: false,
        feedId: null,
        log,
      };
    }

    pushLog(log, "--auto-submit 已启用，点击发布");
    await page.locator(SELECTORS.publishButton).first().click({timeout});
    const feedId = await extractFeedIdAfterSubmit(page);
    pushLog(log, feedId ? `已发布, feedId=${feedId}` : "已发布（未提取到 feedId）");

    return {success: true, submitted: true, feedId, log};
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    pushLog(log, `错误: ${msg}`);
    return {success: false, submitted: false, feedId: null, log, error: msg};
  } finally {
    // Only close the context when auto-submit succeeded. In manual mode
    // we keep the window open so the operator can review + click.
    if (context && (options.autoSubmit ?? process.env.WECHAT_AUTO_SUBMIT === "true")) {
      await context.close();
    }
  }
};
