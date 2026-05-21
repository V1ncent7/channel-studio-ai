/**
 * WeChat persistent auth context — Playwright `launchPersistentContext`
 * wrapper that stores cookies / localStorage in `.auth/wechat/`.
 *
 * First-time flow:
 *   1. user runs `npm run wechat:login`
 *   2. Chromium opens 视频号助手 → user scans QR on their phone
 *   3. On successful login, context persists to disk automatically
 *
 * All subsequent uploader runs reuse the saved context — no re-login
 * needed until WeChat expires the cookies (~24–72 hours).
 */
import path from "node:path";
import {mkdirSync, existsSync} from "node:fs";
import {chromium, type BrowserContext, type Page} from "playwright";

export const DEFAULT_USER_DATA_DIR = ".auth/wechat";
export const WECHAT_ASSISTANT_URL = "https://channels.weixin.qq.com";
export const WECHAT_UPLOAD_URL = "https://channels.weixin.qq.com/platform/post/create";

export interface AuthContextOptions {
  userDataDir?: string;
  headless?: boolean;
  /** Screen the launched Chromium window onto an offscreen position. */
  windowPosition?: {x: number; y: number};
}

const resolveUserDataDir = (override?: string): string =>
  path.resolve(override ?? process.env.WECHAT_USER_DATA_DIR ?? DEFAULT_USER_DATA_DIR);

export const ensureUserDataDir = (override?: string): string => {
  const dir = resolveUserDataDir(override);
  if (!existsSync(dir)) mkdirSync(dir, {recursive: true});
  return dir;
};

export const hasExistingContext = (override?: string): boolean => {
  const dir = resolveUserDataDir(override);
  // Playwright persists a "Default" profile directory after first-run login.
  return existsSync(path.join(dir, "Default"));
};

/**
 * Launch a persistent Chromium context. Headful by default because
 * WeChat scan-code login requires a visible QR code.
 */
export const launchAuthContext = async (
  opts: AuthContextOptions = {}
): Promise<BrowserContext> => {
  const dir = ensureUserDataDir(opts.userDataDir);
  const headless = opts.headless ?? false;

  const args: string[] = [];
  if (opts.windowPosition) {
    args.push(`--window-position=${opts.windowPosition.x},${opts.windowPosition.y}`);
  }

  const context = await chromium.launchPersistentContext(dir, {
    headless,
    viewport: {width: 1440, height: 900},
    // Keep a stable UA — matches a mainstream macOS Chrome so the WeChat
    // backend sees a consistent device fingerprint across sessions.
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    args,
    ignoreDefaultArgs: ["--enable-automation"],
  });

  return context;
};

/**
 * Convenience: returns a fresh or recycled page inside the context.
 * Playwright's persistent context always creates one blank page; reuse it.
 */
export const getOrCreatePage = async (context: BrowserContext): Promise<Page> => {
  const pages = context.pages();
  if (pages.length > 0) return pages[0];
  return context.newPage();
};
