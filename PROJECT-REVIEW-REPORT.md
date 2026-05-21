# 银龄短视频工作台 — 项目审查与优化报告

## 一、项目概述

本项目是一个 **自动化短视频生成系统**，面向 **中老年用户**，目标平台为 **腾讯视频号（微信视频号）**。系统覆盖选题、脚本生成、素材生成、视频合成、人工复核全流程，技术栈包括 TypeScript + Remotion + Volcengine（火山引擎）生态。

代码总量约 4,700 行 TypeScript + 2,400 行 JavaScript（前端），架构清晰、模块化程度较高。

---

## 二、代码审查 — 已修复的问题

以下问题已在本次审查中直接修复：

### 2.1 严重 Bug：Volcengine TTS 鉴权头格式错误（已修复）

**文件：** `src/lib/volcengine.ts` 第 133 行

原代码使用分号而非空格分隔 Bearer Token，导致所有 TTS 请求鉴权失败：
```typescript
// 修复前（错误）
Authorization: `Bearer;${accessToken}`

// 修复后（正确）
Authorization: `Bearer ${accessToken}`
```

### 2.2 TraceWriter 并发写入竞争条件（已修复）

**文件：** `src/lib/trace.ts`

原代码在高频日志写入时可能丢失条目。修复后在入队时即生成 JSON 快照，并添加错误吞没以避免日志写入失败阻断主流程。

### 2.3 ffprobe 返回值缺少 NaN 校验（已修复）

**文件：** `src/lib/media.ts`

原代码在 ffprobe 返回非法输出时静默返回 0，导致下游时长计算和帧数计算错误。修复后增加了 NaN 和负数校验并抛出明确错误。

### 2.4 HTTP 请求缺少超时设置（已修复）

**文件：** `src/lib/volcengine.ts`、`src/lib/seedance.ts`

以下请求原本无超时限制，可能导致任务无限挂起：
- Volcengine TTS 请求 → 已加 60 秒超时
- Seedance 任务创建 → 已加 60 秒超时
- Seedance 状态轮询 → 已加 30 秒超时
- Seedance 视频下载 → 已加 120 秒超时

### 2.5 UI 界面英文文本完整汉化（已修复）

**涉及文件：** `web/index.html`、`web/app.js`、`src/scripts/ui-server.ts`

已将所有面向用户的英文文本翻译为简体中文，包括：
- 页面标题 "Commercial Video Console" → "商业化视频控制台"
- 表单标签 "视频主题 / Prompt" → "视频主题 / 提示词"
- 场景卡片 "Scene" → "场景"
- "查看 Trace" → "查看执行日志"
- 所有 HTTP 错误消息（"Job not found" → "任务未找到"、"Forbidden" → "禁止访问" 等）
- 控制台启动信息 → "视频 UI 已就绪"

---

## 三、代码审查 — 待进一步优化的问题

### 3.1 高优先级

| # | 问题 | 文件 | 建议 |
|---|------|------|------|
| 1 | `render.ts` 使用 `spawnSync` 同步渲染，阻塞 Node.js 事件循环 | `src/lib/render.ts` | 改用 `spawn` 异步子进程 |
| 2 | UI Server 的 `void runJob(job)` 未捕获异步异常 | `src/scripts/ui-server.ts:489` | 添加 `.catch()` 错误处理 |
| 3 | `consistency.ts` 中 `subtitleSegments` 缺少结构校验 | `src/lib/consistency.ts` | 添加 segment.text 存在性检查 |
| 4 | Job Map 无清理策略，长期运行会内存泄漏 | `src/scripts/ui-server.ts:71` | 增加 TTL 或 LRU 清理 |

### 3.2 中优先级

| # | 问题 | 文件 | 建议 |
|---|------|------|------|
| 5 | `toStringArray` 和 `dedupe` 在 `openai.ts` 与 `planning-harness.ts` 中重复 | 两个文件 | 提取到共享 utils 模块 |
| 6 | 四套 preset 使用完全相同的 resolve 模式 | `elder-content.ts` 等 | 抽象为泛型 `resolvePreset<T>()` |
| 7 | Scene 时长校验逻辑分散在 schema/harness/consistency 三处 | 多文件 | 统一为单一校验管道 |
| 8 | `captions.ts` 中 `buildSubtitleCuesFromSegments` 未校验 startMs < endMs | `src/lib/captions.ts` | 添加段校验 |
| 9 | `wechat-video-channel.ts` 中 `draft.plan` 缺少空值保护 | `src/lib/wechat-video-channel.ts` | 添加 null guard |
| 10 | `generate-presenters.ts` 中 FFmpeg colorkey 参数硬编码 | `src/scripts/generate-presenters.ts` | 改为配置项 |

### 3.3 低优先级

| # | 问题 | 建议 |
|---|------|------|
| 11 | 大量 magic number（如 0.2、1.2、4.2、7.4、12分钟超时等） | 提取为命名常量 |
| 12 | `media.ts` 中 `getVideoDurationInSeconds` 为多余的包装函数 | 已标记 `@deprecated`，后续可移除 |
| 13 | 参数命名不一致（`outputPathArg` vs `outputArg` vs `outputPath`） | 统一命名规范 |
| 14 | 前端 `app.js` 无 TypeScript/JSDoc 类型注解 | 迁移为 TypeScript 或添加 JSDoc |
| 15 | 异步错误处理模式不统一（throw / 回调 / void promise） | 统一为一种错误传播模式 |

---

## 四、架构优化与工具推荐

### 4.1 当前技术栈评估

| 组件 | 当前方案 | 评价 |
|------|---------|------|
| 脚本生成 LLM | Volcengine Ark (Doubao) | ✅ 优秀，中文市场最优解之一 |
| 文生图 | Volcengine Seedream | ✅ 成本效益好，质量稳定 |
| 图生视频 | Volcengine Seedance 1.5 | ✅ 可用，但 Kling 2.6 质量更高 |
| 语音合成 | Volcengine TTS | ⚠️ 可用，但 Qwen3-TTS 更自然 |
| 视频合成 | Remotion | ✅ 最优选择，React 驱动，Lambda 可扩展 |
| 视频号发布 | 无 | ❌ 关键缺失 |

### 4.2 推荐升级方案

**语音合成升级 → Qwen3-TTS（阿里通义）**

2026年1月发布，在中文场景表现优于 MiniMax 和 GPT-4o Audio Preview。特别适合中老年受众需要的温暖、稳重、清晰语调。建议作为备选 TTS 引擎集成。

**视频生成升级 → Kling 2.6（快手）**

比 Runway 便宜 40%，支持 1080p 最长 2 分钟视频，物理模拟出色。建议作为 Seedance 的备选引擎，特别是需要高质量人物动作时。

**数字人 → HeyGen 或腾讯元器**

当前项目使用静态图片叠加作为"数字讲解员"。升级为 HeyGen 或腾讯元器的数字人 API 可以实现唇形同步、表情动画，大幅提升中老年用户的信任感和亲切感。

**视频号发布 → 自动化方案**

腾讯目前 **未开放** 视频号的公开发布 API。可行方案：
1. **Headless 浏览器自动化**（Puppeteer/Selenium）模拟上传
2. **微信公众号 API**（已开放）作为过渡方案
3. **腾讯元器平台** 最近支持了公众号发布功能
4. 关注腾讯开放平台动态，等待正式 API

### 4.3 推荐管道架构

```
阶段1：选题与脚本         阶段2：素材生成（并行）      阶段3：视频合成
┌──────────────┐    ┌──────────────────────┐    ┌──────────────┐
│ Doubao LLM   │───▶│ 图片: Seedream       │───▶│ Remotion     │
│ 多阶段推理   │    │ 视频: Seedance/Kling │    │ React 组件   │
│ 选题模板     │    │ 语音: Volcengine TTS │    │ 大字幕排版   │
│ 内容预设     │    │ 数字人: HeyGen (可选)│    │ 暖色调渲染   │
└──────────────┘    └──────────────────────┘    └──────────────┘
                                                       │
阶段5：发布分发          阶段4：质量审核                │
┌──────────────┐    ┌──────────────────────┐           │
│ 视频号上传   │◀───│ 自动放行 + 人工复核  │◀──────────┘
│ 公众号推送   │    │ 一致性评分           │
│ 定时发布     │    │ 视频号适配度评估     │
└──────────────┘    └──────────────────────┘
```

### 4.4 中老年受众最佳实践

基于调研结果，以下是面向中老年用户的视频制作规范：

**视觉设计：**
- 字体最小 16pt，推荐 18-20pt
- 高对比度（WCAG AA 以上），避免浅色文字配浅色背景
- 暖色调为主，避免闪烁和快速切换
- 字幕避免与画面底部按钮区重叠

**节奏控制：**
- 语速 120-140 字/分钟（低于常规短视频的 160+）
- 场景间留 2-3 秒过渡
- 视频总长 30-90 秒最优
- 渐变转场优于硬切

**内容偏好排名：**
1. 健康养生（最强驱动力）
2. 家庭亲情
3. 实用生活技巧（手机使用、防骗等）
4. 怀旧情感
5. 轻松娱乐

**平台优化：**
- 竖版 9:16 优先（手机端）
- 最佳发布时间：早 7-9 点、晚 7-9 点
- 鼓励"收藏"和"转发"而非"点赞"
- 标题直接点明受益（如"学会这3招，血压更稳"）

### 4.5 成本估算（每月 100 条视频）

| 组件 | 单价 | 月费估算 |
|------|------|---------|
| LLM 脚本 (Doubao) | ¥0.007/千 tokens | ¥15-35 |
| 文生图 (Seedream) | ¥0.07-0.35/张 | ¥70-140 |
| 图生视频 (Seedance) | ¥1.0/秒 | ¥1,000-1,400 |
| 语音合成 (TTS) | ¥0.007/千字 | ¥15-35 |
| 视频渲染 (Remotion) | ¥0.7/条 | ¥70 |
| 基础设施 | | ¥350-700 |
| **合计** | | **¥1,520-2,380/月** |

---

## 五、完整改动清单

| 文件 | 改动类型 | 说明 |
|------|---------|------|
| `src/lib/volcengine.ts` | Bug 修复 | Bearer 鉴权头格式 + 添加 60s 超时 |
| `src/lib/trace.ts` | Bug 修复 | 并发写入竞争条件 + 错误吞没 |
| `src/lib/media.ts` | Bug 修复 | ffprobe 返回值 NaN 校验 + 标记废弃函数 |
| `src/lib/seedance.ts` | Bug 修复 | 三处请求添加超时（60s/30s/120s） |
| `src/scripts/ui-server.ts` | 汉化 | 15 处英文错误/状态消息翻译为中文 |
| `web/index.html` | 汉化 | 页头标签 + 表单标签翻译 |
| `web/app.js` | 汉化 | 场景卡片标题 + 执行日志标签翻译 |

---

## 六、总结

本项目架构合理、代码质量较高，是一个完成度很高的原型系统。本次审查：

1. **修复了 4 个关键 Bug**（鉴权错误、竞争条件、超时缺失、校验缺失）
2. **完成了 UI 全面汉化**（15+ 处英文文本翻译为简体中文）
3. **识别了 15 个待优化项**（按优先级分类）
4. **提供了完整的工具/架构升级建议**（TTS、视频生成、数字人、发布方案）
5. **给出了中老年受众内容制作最佳实践**

最关键的下一步是：解决 **视频号自动发布** 能力（Headless 浏览器方案）和 **TTS 引擎升级**（Qwen3-TTS），这两项将显著提升系统的商业化就绪度。
