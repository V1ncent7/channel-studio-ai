/**
 * A5 WeChat login relay — lets the operator log in from any browser,
 * not just the machine physically running the server.
 *
 * Flow:
 *   1. POST /api/wechat/login/qr     → launch persistent context (headless),
 *                                      navigate to assistant, screenshot the
 *                                      QR area, return base64 PNG.
 *   2. GET  /api/wechat/login/status → caller polls (~2s). Server watches the
 *                                      page URL; when it redirects past the
 *                                      login marker, session → "success" and
 *                                      cookies are already persisted to
 *                                      `.auth/wechat/Default/` by Playwright.
 *   3. POST /api/wechat/login/cancel → operator-initiated abort.
 *
 * Only one session is allowed at a time (single operator, single-machine
 * deployment per CLAUDE.md). Starting a second request while one is active
 * returns the existing session rather than launching duplicate browsers.
 */
import type {BrowserContext, Page} from "playwright";
import {
  WECHAT_ASSISTANT_URL,
  getOrCreatePage,
  launchAuthContext,
} from "./auth-context";

export type LoginRelayStatus =
  | "idle"
  | "starting"
  | "awaiting-scan"
  | "success"
  | "failed"
  | "timeout"
  | "cancelled";

export interface LoginRelaySession {
  id: string;
  status: LoginRelayStatus;
  qrDataUrl: string | null;
  finalUrl: string | null;
  reason: string | null;
  startedAt: string;
  updatedAt: string;
}

const SESSION_TIMEOUT_MS = 180_000; // 3 minutes — covers QR refresh + scan delay
const POLL_INTERVAL_MS = 2_000;
const POST_LOGIN_URL_MARKERS = ["/platform/post", "/platform/home", "/platform/statistics"];

// Selectors WeChat uses for the login QR. We try them in order of specificity.
const QR_SELECTORS = [
  "iframe[src*='open.weixin.qq.com']",
  ".login__qrcode",
  "[class*='login-qrcode']",
  "[class*='qrcode']",
  "img[src*='qr']",
];

interface InternalSession {
  meta: LoginRelaySession;
  context: BrowserContext | null;
  watcher: Promise<void> | null;
  cancelSignal: {cancelled: boolean};
}

let active: InternalSession | null = null;

const newId = (): string =>
  `wx-login-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const nowIso = (): string => new Date().toISOString();

const setStatus = (status: LoginRelayStatus, reason?: string): void => {
  if (!active) return;
  active.meta = {
    ...active.meta,
    status,
    reason: reason ?? active.meta.reason,
    updatedAt: nowIso(),
  };
};

const captureQr = async (page: Page): Promise<string | null> => {
  for (const sel of QR_SELECTORS) {
    const loc = page.locator(sel).first();
    const visible = await loc.isVisible({timeout: 4000}).catch(() => false);
    if (!visible) continue;
    try {
      const buf = await loc.screenshot({type: "png"});
      return `data:image/png;base64,${buf.toString("base64")}`;
    } catch {
      // fall through to next selector
    }
  }
  // Fallback: full-page screenshot so the operator can still see what WeChat
  // is showing (useful when the QR has been replaced by a captcha, etc.).
  try {
    const buf = await page.screenshot({type: "png", fullPage: false});
    return `data:image/png;base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
};

// WeChat drops these cookies once the QR scan completes. `sessionid` is the
// strongest signal — it only appears after the operator taps "allow" on their
// phone. We ALSO check URL markers + DOM markers so we can notice the
// transition even if Playwright's cookie cache lags one tick behind.
const AUTH_COOKIE_NAMES = ["sessionid", "wxuin", "data_bizuin", "data_ticket"];

const hasAuthCookie = async (context: BrowserContext): Promise<boolean> => {
  const cookies = await context.cookies().catch(() => []);
  return cookies.some((c) => AUTH_COOKIE_NAMES.includes(c.name) && c.value && c.value.length > 3);
};

const pageLooksLoggedIn = async (page: Page): Promise<boolean> => {
  const url = page.url();
  if (POST_LOGIN_URL_MARKERS.some((m) => url.includes(m))) return true;
  // DOM marker: authenticated nav menu that only renders when a valid session
  // has already resolved. Short timeout — we poll frequently anyway.
  return page
    .locator('.weui-desktop-account, [class*="post-btn"], a[href*="/platform/post"]')
    .first()
    .isVisible({timeout: 500})
    .catch(() => false);
};

const pollLoginComplete = async (
  context: BrowserContext,
  cancelSignal: {cancelled: boolean}
): Promise<{ok: boolean; finalUrl: string; reason: string}> => {
  const deadline = Date.now() + SESSION_TIMEOUT_MS;
  let forcedNav = false;
  while (Date.now() < deadline) {
    if (cancelSignal.cancelled) {
      return {ok: false, finalUrl: "", reason: "cancelled by user"};
    }

    const cookieAuth = await hasAuthCookie(context);
    const pages = context.pages();

    for (const page of pages) {
      if (await pageLooksLoggedIn(page)) {
        return {ok: true, finalUrl: page.url(), reason: "login detected (url/dom)"};
      }
    }

    // Cookie arrived but URL hasn't moved yet → WeChat often needs one nudge.
    // Force a navigation to the post page; if the session is valid we land
    // on it, else we get bounced back to login and the loop continues.
    if (cookieAuth && !forcedNav) {
      forcedNav = true;
      const page = pages[0];
      if (page) {
        try {
          await page.goto("https://channels.weixin.qq.com/platform/post/list", {
            waitUntil: "domcontentloaded",
            timeout: 10000,
          });
          await page.waitForLoadState("networkidle", {timeout: 5000}).catch(() => undefined);
          if (await pageLooksLoggedIn(page)) {
            return {ok: true, finalUrl: page.url(), reason: "login detected (cookie + nav)"};
          }
        } catch {
          // ignore — fall through to next poll
        }
      }
    }

    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
  return {ok: false, finalUrl: "", reason: "timeout waiting for scan"};
};

export const getActiveSession = (): LoginRelaySession | null =>
  active ? active.meta : null;

export const startLoginSession = async (
  opts: {userDataDir?: string} = {}
): Promise<LoginRelaySession> => {
  if (active && (active.meta.status === "awaiting-scan" || active.meta.status === "starting")) {
    return active.meta;
  }
  // Clear any prior terminal session before starting a new one.
  if (active) {
    await stopLoginSession().catch(() => undefined);
  }

  const session: InternalSession = {
    meta: {
      id: newId(),
      status: "starting",
      qrDataUrl: null,
      finalUrl: null,
      reason: null,
      startedAt: nowIso(),
      updatedAt: nowIso(),
    },
    context: null,
    watcher: null,
    cancelSignal: {cancelled: false},
  };
  active = session;

  try {
    const context = await launchAuthContext({
      userDataDir: opts.userDataDir,
      headless: true,
    });
    session.context = context;

    const page = await getOrCreatePage(context);
    await page.goto(WECHAT_ASSISTANT_URL, {waitUntil: "domcontentloaded", timeout: 20000});
    // Give WeChat's client-side scripts a moment to render the QR.
    await page.waitForLoadState("networkidle", {timeout: 6000}).catch(() => undefined);

    // If the saved context is still valid we skip straight to success.
    const currentUrl = page.url();
    if (POST_LOGIN_URL_MARKERS.some((m) => currentUrl.includes(m))) {
      session.meta = {
        ...session.meta,
        status: "success",
        finalUrl: currentUrl,
        reason: "existing session still valid — no QR needed",
        updatedAt: nowIso(),
      };
      await context.close().catch(() => undefined);
      session.context = null;
      return session.meta;
    }

    const qr = await captureQr(page);
    session.meta = {
      ...session.meta,
      status: qr ? "awaiting-scan" : "failed",
      qrDataUrl: qr,
      reason: qr ? "QR ready — scan with WeChat" : "could not capture QR image",
      updatedAt: nowIso(),
    };
    if (!qr) {
      await context.close().catch(() => undefined);
      session.context = null;
      return session.meta;
    }

    // Launch the watcher in the background so the HTTP handler returns fast.
    session.watcher = (async () => {
      const result = await pollLoginComplete(context, session.cancelSignal);
      if (result.ok) {
        setStatus("success", result.reason);
        if (active) active.meta.finalUrl = result.finalUrl;
      } else if (session.cancelSignal.cancelled) {
        setStatus("cancelled", "user cancelled");
      } else {
        setStatus("timeout", result.reason);
      }
      // Always close the context so cookies flush to disk.
      await context.close().catch(() => undefined);
      if (active === session) {
        session.context = null;
      }
    })();

    return session.meta;
  } catch (err) {
    setStatus("failed", err instanceof Error ? err.message : String(err));
    if (session.context) {
      await session.context.close().catch(() => undefined);
      session.context = null;
    }
    return session.meta;
  }
};

export const stopLoginSession = async (): Promise<void> => {
  if (!active) return;
  active.cancelSignal.cancelled = true;
  const ctx = active.context;
  active.context = null;
  if (ctx) await ctx.close().catch(() => undefined);
  // Don't null out `active` — leave the terminal session visible for one more
  // poll so the UI can render the outcome before the user navigates away.
  setStatus(active.meta.status === "success" ? "success" : "cancelled", "closed");
};
