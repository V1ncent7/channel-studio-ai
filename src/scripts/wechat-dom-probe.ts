/**
 * WeChat DOM probe — 读取 + 保存封面/排期相关的真实 HTML。
 *
 * Run: npm run wechat:probe
 *
 * 1. 用 .auth/wechat 登录态打开发布页
 * 2. 上传一段已有视频（bundle 里的，不会产生新 draft）
 * 3. 等标题输入框出现（= 表单渲染完毕）
 * 4. Dump:
 *    a. 整页 HTML + 截图
 *    b. 封面区域的父容器 outerHTML
 *    c. 排期/发表时间的父容器 outerHTML
 *    d. 所有 radio/button 的 text + class + placeholder
 *
 * 结果写入 out/wechat-dom-probe/<timestamp>/
 * 浏览器保持打开 —— 用户看完关掉即可（不会提交）。
 */
import path from "node:path";
import {existsSync, mkdirSync, writeFileSync} from "node:fs";
import {launchAuthContext, getOrCreatePage, WECHAT_UPLOAD_URL} from "../lib/wechat/auth-context";

const BUNDLE_DIR = path.resolve("out/publish/ui-job-1776693695543-icsgv7");
const PROBE_DIR = path.resolve("out/wechat-dom-probe", new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19));

const dump = (name: string, content: string): void => {
  if (!existsSync(PROBE_DIR)) mkdirSync(PROBE_DIR, {recursive: true});
  writeFileSync(path.join(PROBE_DIR, name), content, "utf8");
  console.log(`  → saved ${name} (${content.length} bytes)`);
};

const main = async (): Promise<void> => {
  const videoPath = path.join(BUNDLE_DIR, "video.mp4");
  if (!existsSync(videoPath)) {
    console.error(`video not found: ${videoPath}`);
    process.exit(1);
  }

  const ctx = await launchAuthContext({headless: false});
  const page = await getOrCreatePage(ctx);

  console.log(`→ 打开 ${WECHAT_UPLOAD_URL}`);
  await page.goto(WECHAT_UPLOAD_URL, {waitUntil: "domcontentloaded", timeout: 30_000});
  if (page.url().includes("/login")) {
    console.error("会话失效，先跑 npm run wechat:login");
    process.exit(1);
  }

  // Dismiss blocking modals — "暂时无法使用该功能"、"切换视频号"、协议通知等
  // 不点掉表单永远不渲染。最多 3 轮（关掉一个可能又冒出另一个）。
  console.log("→ 扫 + 点掉阻塞 modal（我知道了/稍后/关闭）...");
  await page.waitForTimeout(1500);
  const dismissSelectors = [
    'button:has-text("我知道了"):visible',
    'button:has-text("知道了"):visible',
    'button:has-text("稍后"):visible',
    'button:has-text("确定"):visible:not(:has-text("发布")):not(:has-text("发表"))',
    '[class*="dialog__close-btn"]:visible'
  ];
  for (let round = 0; round < 3; round++) {
    let any = false;
    for (const s of dismissSelectors) {
      const c = await page.locator(s).count().catch(() => 0);
      if (c === 0) continue;
      try {
        await page.locator(s).first().click({timeout: 1500});
        console.log(`  dismissed: ${s.replace(":visible", "")}`);
        any = true;
        await page.waitForTimeout(600);
      } catch { /* gone */ }
    }
    if (!any) break;
  }

  console.log(`→ 上传视频: ${path.basename(videoPath)}`);
  const fileInput = page.locator('input[type="file"][accept*="video"]').first();
  await fileInput.setInputFiles(videoPath);

  console.log("→ 等表单渲染（最多 120s）...");
  const started = Date.now();
  while (Date.now() - started < 120_000) {
    const c = await page.locator(
      'input[placeholder*="标题"]:visible, input[placeholder*="填写标题"]:visible'
    ).count().catch(() => 0);
    if (c > 0) break;
    await page.waitForTimeout(1000);
  }
  console.log(`  表单就绪（耗时 ${Math.round((Date.now() - started) / 1000)}s）`);
  // 多等 3s 给后续渲染
  await page.waitForTimeout(3000);

  console.log("→ dumping full page...");
  dump("00-full-page.html", await page.content());
  await page.screenshot({path: path.join(PROBE_DIR, "00-full-page.png"), fullPage: true});

  // 封面区域：找所有包含「封面」文字的元素的父容器
  console.log("→ dumping cover region...");
  const coverRegions = await page.evaluate(() => {
    const results: Array<{tag: string; className: string; text: string; html: string}> = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set<Element>();
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const text = node.textContent?.trim() ?? "";
      if (!text.includes("封面") && !text.includes("上传图片") && !text.includes("设置封面")) continue;
      // Climb up to a "container" that has some structural sibling (likely the form section)
      let parent = node.parentElement;
      for (let i = 0; i < 4 && parent; i++) parent = parent.parentElement;
      if (!parent || seen.has(parent)) continue;
      seen.add(parent);
      results.push({
        tag: parent.tagName,
        className: parent.className,
        text: text.slice(0, 60),
        html: parent.outerHTML.slice(0, 3000)
      });
    }
    return results;
  });
  dump("01-cover-region.json", JSON.stringify(coverRegions, null, 2));

  // 排期区域：找所有包含「定时发表」、「定时发布」、「发表时间」的元素
  console.log("→ dumping schedule region...");
  const scheduleRegions = await page.evaluate(() => {
    const results: Array<{tag: string; className: string; text: string; html: string}> = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set<Element>();
    const patterns = ["定时发表", "定时发布", "发表时间", "发布时间", "立即发表", "立即发布", "定时"];
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const text = node.textContent?.trim() ?? "";
      if (!patterns.some((p) => text.includes(p))) continue;
      let parent = node.parentElement;
      for (let i = 0; i < 4 && parent; i++) parent = parent.parentElement;
      if (!parent || seen.has(parent)) continue;
      seen.add(parent);
      results.push({
        tag: parent.tagName,
        className: parent.className,
        text: text.slice(0, 60),
        html: parent.outerHTML.slice(0, 3000)
      });
    }
    return results;
  });
  dump("02-schedule-region.json", JSON.stringify(scheduleRegions, null, 2));

  // 所有 visible file inputs
  console.log("→ dumping file inputs...");
  const fileInputs = await page.evaluate(() => {
    const inputs = Array.from(document.querySelectorAll('input[type="file"]')) as HTMLInputElement[];
    return inputs.map((i) => ({
      accept: i.accept,
      className: i.className,
      id: i.id,
      name: i.name,
      visible: !!(i.offsetWidth || i.offsetHeight),
      ancestorClasses: (() => {
        const chain: string[] = [];
        let p = i.parentElement;
        for (let k = 0; k < 5 && p; k++) {
          chain.push(p.tagName + "." + p.className.slice(0, 50));
          p = p.parentElement;
        }
        return chain;
      })()
    }));
  });
  dump("03-file-inputs.json", JSON.stringify(fileInputs, null, 2));

  // 所有 visible radio + button (text + class)
  console.log("→ dumping clickables...");
  const clickables = await page.evaluate(() => {
    const buttons = Array.from(document.querySelectorAll("button, [role='button']"));
    const radios = Array.from(document.querySelectorAll("input[type='radio'], label"));
    return [...buttons, ...radios]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .slice(0, 200)
      .map((el) => ({
        tag: el.tagName,
        className: (el as HTMLElement).className?.slice(0, 100),
        text: (el.textContent ?? "").trim().slice(0, 80),
        type: (el as HTMLInputElement).type
      }))
      .filter((x) => x.text || x.type === "radio");
  });
  dump("04-clickables.json", JSON.stringify(clickables, null, 2));

  console.log(`\n✅ 探针完成，文件在 ${PROBE_DIR}`);
  console.log("浏览器保留打开，不会自动发布。检查完手动关掉窗口即可。");
  console.log("\n请把 01-cover-region.json 和 02-schedule-region.json 的内容发我。");
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
