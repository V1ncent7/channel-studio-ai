/**
 * Check whether the persisted WeChat session is still valid.
 *
 * Exits 0 when OK, 1 when expired / missing. Suitable for cron wrappers.
 *
 * Usage:
 *   npm run wechat:check
 *   npm run wechat:check -- --headed   # open visible window for debug
 */
import "../lib/env";
import {checkLoginStatus} from "../lib/wechat/login-check";

const args = process.argv.slice(2);
const headed = args.includes("--headed");

const main = async (): Promise<void> => {
  console.log(`🩺 检查视频号助手会话 (headed=${headed})...`);
  const result = await checkLoginStatus({
    headless: !headed,
    screenshotOnFail: ".auth/last-check-fail.png",
  });

  console.log(`  status: ${result.status}`);
  console.log(`  reason: ${result.reason}`);
  if (result.finalUrl) console.log(`  url:    ${result.finalUrl}`);
  if (result.screenshotPath) console.log(`  screenshot: ${result.screenshotPath}`);

  if (result.status === "ok") {
    console.log("✅ 会话有效");
    process.exit(0);
  }

  if (result.status === "no-context") {
    console.log("⚠️  从未登录过 — 请先运行 `npm run wechat:login`");
  } else if (result.status === "expired") {
    console.log("⚠️  会话已过期 — 请重新运行 `npm run wechat:login` 扫码");
  } else {
    console.log("⚠️  无法判定会话状态，请查看截图");
  }
  process.exit(1);
};

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
