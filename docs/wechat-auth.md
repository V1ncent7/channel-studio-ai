# 视频号助手登录态持久化 (Task 5)

Phase A+D 混合方案：Playwright `launchPersistentContext` 管理 Cookies / localStorage，
登录态自然持久；Phase D 自动填写发布表单，默认**停在"发布"按钮前**等人工确认。

## 初次设置

```bash
# 1. 安装 Playwright Chromium（首次运行时已在 npm install 时完成）
npx playwright install chromium

# 2. 扫码登录（打开真实 Chromium 窗口）
npm run wechat:login
```

窗口打开后：
- 用手机微信扫码
- 登录成功后脚本自动验证持久化成功
- 之后 `.auth/wechat/` 目录包含该账号的完整登录态

## 日常使用

### 验证会话是否还有效

```bash
npm run wechat:check
# 退出 0 = OK，退出 1 = 过期/缺失
```

### 让 schedule:run 自动填表

```bash
# 默认 Phase A (手动上传)
npm run schedule:run

# Phase B (自动填表 + 停在发布按钮前)
WECHAT_AUTO_UPLOAD=true npm run schedule:run

# Phase B + 自动点发布（风险自负，默认关闭）
WECHAT_AUTO_UPLOAD=true WECHAT_AUTO_SUBMIT=true npm run schedule:run
```

## 过期处理

视频号 cookies 通常 24–72 小时后失效。失效表现：
- `wechat:check` 返回 `expired`
- `schedule:run` 上传时报 "会话已失效"

恢复：重新运行 `npm run wechat:login` 扫码即可。不需要清除 `.auth/wechat/`。

## 安全与合规注意

- `.auth/wechat/` 已被 `.gitignore`，**绝不能提交到仓库**
- 仅限自用账号。跨机器迁移会触发微信风控
- 保持发布节奏人类化（不要 1 分钟连发多条）
- WeChat UI 改版时 `upload-driver.ts` 顶部的 `SELECTORS` 需要更新

## 架构决策

### 为什么不用纯 Cookie 注入？

- 设备指纹变化 → 触发风控
- Cookie 过期仍需人工登录，没省事

### 为什么不逆向 API？

- 微信有动态签名验证
- 易被判定恶意，可能封号
- 维护成本高，签名逻辑经常变

### 为什么默认不自动点"发布"？

- 5 秒/条的人工确认把风险降到零
- 避免生成的内容失控批量发布
- 需要时 `WECHAT_AUTO_SUBMIT=true` 显式打开

## 选择器维护

WeChat 后台 UI 改版时，只需更新 `src/lib/wechat/upload-driver.ts` 的 `SELECTORS` 常量块。
每个选择器都支持 Playwright 的 `.or()` 链式回退，尽量留 2–3 层 fallback。

## 故障排查

| 症状 | 可能原因 | 修复 |
|------|---------|------|
| `launchPersistentContext` 挂起 | 上一个浏览器实例没关 | `ps aux | grep chromium` → kill |
| 扫码后仍在登录页 | 微信限制 cookies 写入 | 等 30 秒再 check |
| `wechat:check --headed` 看到 QR 码 | 会话已过期 | 重新 `wechat:login` |
| 上传表单字段填空 | 选择器失效 | 更新 `SELECTORS` 常量块 |
