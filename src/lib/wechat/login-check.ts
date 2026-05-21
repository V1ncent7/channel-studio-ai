/**
 * Session health check — verify the persisted cookies still pass WeChat's
 * login gate. We probe the assistant homepage: if the final URL still
 * contains `/platform/login` or the page renders the QR code element,
 * the session has expired.
 */
import type {BrowserContext, Page} from "playwright";
import {
  WECHAT_ASSISTANT_URL,
  getOrCreatePage,
  hasExistingContext,
  launchAuthContext,
} from "./auth-context";

export type LoginStatus = "ok" | "expired" | "no-context" | "unknown";

export interface LoginCheckResult {
  status: LoginStatus;
  finalUrl: string;
  reason: string;
  /** capture screenshot path when status !== "ok" (for debug) */
  screenshotPath?: string;
}

const LOGIN_URL_MARKERS = ["/platform/login", "/login", "passport.weixin"];
const POST_LOGIN_MARKERS = ["/platform/post", "/platform/home", "/platform/statistics"];

const isLoggedIn = async (page: Page): Promise<{ok: boolean; reason: string}> => {
  const finalUrl = page.url();

  // Heuristic 1: URL pattern
  if (LOGIN_URL_MARKERS.some((m) => finalUrl.includes(m))) {
    return {ok: false, reason: `redirected to login page: ${finalUrl}`};
  }

  if (POST_LOGIN_MARKERS.some((m) => finalUrl.includes(m))) {
    return {ok: true, reason: `on authenticated page: ${finalUrl}`};
  }

  // Heuristic 2: DOM probe — look for typical QR-code login container.
  const hasQrCode = await page
    .locator('[class*="qrcode"], [class*="login-qrcode"], iframe[src*="login"]')
    .first()
    .isVisible({timeout: 2000})
    .catch(() => false);
  if (hasQrCode) {
    return {ok: false, reason: "QR code visible on page → session expired"};
  }

  // Heuristic 3: check for authenticated nav element
  const hasNavMenu = await page
    .locator('.weui-desktop-account, [class*="post-btn"], a[href*="/platform/post"]')
    .first()
    .isVisible({timeout: 2000})
    .catch(() => false);
  if (hasNavMenu) return {ok: true, reason: "authenticated nav element visible"};

  return {ok: false, reason: `unknown page state at ${finalUrl}`};
};

export const checkLoginStatus = async (
  options: {userDataDir?: string; headless?: boolean; screenshotOnFail?: string} = {}
): Promise<LoginCheckResult> => {
  if (!hasExistingContext(options.userDataDir)) {
    return {
      status: "no-context",
      finalUrl: "",
      reason: "No persisted context found. Run `npm run wechat:login` first.",
    };
  }

  // Headless is OK for the health check — no user interaction needed.
  const context = await launchAuthContext({
    userDataDir: options.userDataDir,
    headless: options.headless ?? true,
  });

  try {
    const page = await getOrCreatePage(context);
    await page.goto(WECHAT_ASSISTANT_URL, {waitUntil: "domcontentloaded", timeout: 20000});
    // Let client-side auth checks run.
    await page.waitForLoadState("networkidle", {timeout: 8000}).catch(() => undefined);

    const verdict = await isLoggedIn(page);
    const finalUrl = page.url();

    let screenshotPath: string | undefined;
    if (!verdict.ok && options.screenshotOnFail) {
      screenshotPath = options.screenshotOnFail;
      await page.screenshot({path: screenshotPath, fullPage: false}).catch(() => undefined);
    }

    return {
      status: verdict.ok ? "ok" : "expired",
      finalUrl,
      reason: verdict.reason,
      screenshotPath,
    };
  } catch (err) {
    return {
      status: "unknown",
      finalUrl: "",
      reason: err instanceof Error ? err.message : String(err),
    };
  } finally {
    await context.close();
  }
};
