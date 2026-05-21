/**
 * One-time scan-to-login script for 视频号助手.
 *
 * Opens a Chromium window pointing at https://channels.weixin.qq.com,
 * waits for the user to scan the QR code with their phone, then confirms
 * the session persists to `.auth/wechat/`.
 *
 * Usage: npm run wechat:login
 *
 * The window stays open until login is confirmed. Press Ctrl+C to abort.
 */
import "../lib/env";
import {launchAuthContext, WECHAT_ASSISTANT_URL, getOrCreatePage} from "../lib/wechat/auth-context";
import {checkLoginStatus} from "../lib/wechat/login-check";

const POLL_INTERVAL_MS = 3000;
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;

const main = async (): Promise<void> => {
  console.log("🔐 正在打开 Chromium 窗口以扫码登录视频号助手...");
  console.log("   ↳ 登录成功后会话将持久化到 .auth/wechat/");
  console.log("   ↳ 如果看不到窗口，可能被其他桌面遮挡\n");

  const context = await launchAuthContext({headless: false});
  const page = await getOrCreatePage(context);

  await page.goto(WECHAT_ASSISTANT_URL, {waitUntil: "domcontentloaded"});
  console.log("📱 请用微信扫码登录 (5 分钟超时)...");

  const deadline = Date.now() + LOGIN_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    const url = page.url();
    const reached = url.includes("/platform/post") || url.includes("/platform/home") || url.includes("/platform/statistics");
    if (reached) {
      console.log(`✅ 登录成功! 当前页: ${url}`);
      break;
    }
    process.stdout.write(".");
  }

  // Give WeChat a moment to persist cookies to disk.
  await page.waitForTimeout(2000);
  await context.close();

  console.log("\n🔎 验证持久化会话...");
  const result = await checkLoginStatus({headless: true});
  if (result.status === "ok") {
    console.log(`✅ 会话已持久化到 .auth/wechat/ (reason: ${result.reason})`);
    console.log("\n后续即可直接运行 `npm run wechat:check` 或 `npm run schedule:run` (WECHAT_AUTO_UPLOAD=true)");
  } else {
    console.error(`❌ 持久化失败: ${result.status} / ${result.reason}`);
    process.exit(1);
  }
};

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
