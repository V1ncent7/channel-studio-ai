# Channel Studio 验收报告
**Date**: 2026-04-21
**Verifier**: Acceptance agent
**Server**: http://localhost:3210

## 结论

**PASS** — Channel Studio 多垂类改造端到端成立，可进入真实多垂类生成运行阶段。类型检查通过、206/206 单元与集成测试通过、`/api/domains` 返回全部 5 个垂类、每个垂类的选题池与合规剖面均按域隔离、`domainId` 从 HTTP → job → producer → createAgentContext → iterative-plan-agent → openai 构建器链路完整落地、合规闸门已在 `producer.ts` 正式接线并会写 `domainCompliance` / `domainId` 到 `VideoDraft`、UI 顶栏与下拉选择器和 `localStorage` 持久化均已就位、CLI `--domain` 校验 & 默认横幅表现正确。未发现阻塞问题，仅发现若干可选的后续打磨点。

## 验收明细

### 1. Build health

| 检查 | 结果 | 证据 |
|---|---|---|
| `npx tsc --noEmit` | ✅ | 输出为空，退出码 `EXIT=0` |
| `npx vitest run` | ✅ | `Test Files 20 passed (20)` / `Tests 206 passed (206)` / Duration 536ms |

### 2. Registry (/api/domains)

HTTP `GET /api/domains` 返回的 5 个条目：

| id | label | englishLabel | topicTemplateCount | complianceRuleCount | hashtagExamples len | defaultTopicTemplateId |
|---|---|---|---|---|---|---|
| senior-life | 银龄生活 | Senior Life | 16 | 22 | 5 | seasonal_health |
| family-cooking | 家常菜 · 买菜厨房 | Family Cooking | 6 | 10 | 5 | home_dish_step |
| retirement-life | 退休生活 · 代际温情 | Retirement Life | 6 | 6 | 5 | retire_first_morning |
| mobile-tutor | 手机教学 · 教爸妈用 | Mobile Tutor | 6 | 7 | 5 | wechat_video_call |
| anti-scam | 反诈防骗 | Anti Scam | 6 | 6 | 5 | qr_scam_breakdown |

- ✅ 每条都带有 `id` / `label` / `englishLabel` / `description` / `topicTemplateCount ≥ 5` / `complianceRuleCount ≥ 3` / `hashtagExamples.length > 0` / `defaultTopicTemplateId`。
- ✅ `src/domains/<id>/` 目录下全部 5 个域都包含：`index.ts`, `audience-signal.ts`, `hook-dictionary.ts`, `content-presets.ts`, `topic-templates.ts`, `cta-palette.ts`, `compliance-profile.ts`, `asset-style.ts`（通过 `ls` 逐一核对）。

### 3. Topic pool per-domain

对每个域 `POST /api/topics/suggest-ai {"limit":3,"mode":"rule","domainId":"<id>"}`，响应均有正确的 `domainId` 回显与 `count === 3`：

| 域 | 返回 idea（节选） | 判定 |
|---|---|---|
| senior-life | 1) 重做选题：春天花粉季总鼻痒打喷嚏太遭罪？这 — 重新开头强化身体部位+数字承诺<br>2) 中老年人肾不好？3个日常习惯帮你稳稳养回来<br>3) 中老年人肝不好？5件日常习惯帮你稳稳养回来 | ✅ "中老年" + "身体部位×数字" 老模板保留 |
| family-cooking | 1) 谷雨，家常菜做法：番茄炒蛋<br>2) 谷雨，买菜挑选：买菜<br>3) 谷雨，应季菜单清单：应季 | ✅ 全部为家常菜/买菜语料，无养生 |
| retirement-life | 1) 谷雨，退休第一天早上<br>2) 谷雨，退休老两口<br>3) 谷雨，爷奶带孙辈 | ✅ 全部退休生活语料 |
| mobile-tutor | 1) 谷雨，微信视频通话<br>2) 谷雨，超市扫码付款<br>3) 谷雨，微信字体放大 | ✅ 全部教手机语料 |
| anti-scam | 1) 谷雨，扫码送礼骗局拆解<br>2) 谷雨，假冒公安电话<br>3) 谷雨，免费养生讲座套路 | ✅ 全部反诈语料 |

Redo-from-data 域控：

| 请求 | 响应 | 判定 |
|---|---|---|
| `POST /api/topics/redo-from-data {"domainId":"family-cooking"}` | `{"created":[],"count":0,"domainId":"family-cooking","skippedReason":"redo-from-data only runs under senior-life (this account's analytics base). Current domain: family-cooking."}` | ✅ 按设计跳过并给出原因 |
| `POST /api/topics/redo-from-data {"domainId":"senior-life"}` | `count:3`，无 `skippedReason` 字段 | ✅ 未触发跳过 |

### 4. Compliance engine

- ✅ `validatePlan(` 在 `src/lib/producer.ts:822` 被调用（此前孤立的引擎已接线）。其它引用点仅位于测试：`src/lib/compliance/__tests__/engine.test.ts` 与 `src/domains/__tests__/cross-domain.test.ts`。
- ✅ 接线条件正确（`src/lib/producer.ts:820-838`）：
  - `if (ctx.domain)` 仅在垂类激活时执行（遗留 senior-life 未激活 domain 时跳过）；
  - 通过 `applyRewrites()` 将软化改写 `Object.assign(plan, rewritten)` 写回；
  - 同时把 `result.draft.domainCompliance = report`（`:828`）和 `result.draft.domainId = ctx.domain.id`（`:829`）挂回草稿；
  - 额外写 `trace.log("compliance.domain.validated", ...)` 便于审计追溯。
- ✅ `src/types.ts:188-190` 新增 `domainCompliance?: ComplianceReport` 与 `domainId?: string` 可选字段。
- ✅ `npx vitest run src/lib/compliance` —— `Test Files 1 passed (1)` / `Tests 9 passed (9)`。

### 5. Code trace: domainId → generated plan

| 链路节点 | 文件:行 | 证据 |
|---|---|---|
| `CreateJobPayload.domainId` | `src/scripts/ui-server.ts:93` | `domainId?: string;` |
| `JobRecord.request.domainId` | `src/scripts/ui-server.ts:129` | `Required<Omit<CreateJobPayload, ...>> & {...; domainId: string}` |
| `createJobRecord()` 默认回落 | `src/scripts/ui-server.ts:793` | `domainId: payload.domainId && payload.domainId.length > 0 ? payload.domainId : "senior-life"` |
| `runJob()` 透传 | `src/scripts/ui-server.ts:833` | `domainId: job.request.domainId,` 传进 `prepareVideoDraft` |
| `prepareVideoDraft` 透传 | `src/lib/producer.ts:748` | `domainId: options.domainId,` 进入 `createAgentContext` |
| `createAgentContext` 解析 | `src/lib/agent-framework/context.ts:55-66` | 动态 import `../../domains/bootstrap` + `resolveDomainProfile(options.domainId)` 得到 `DomainProfile \| undefined`，并赋给 `ctx.domain` |
| iterative-plan.adapter 透传 | `src/lib/agent-framework/adapters/iterative-plan.adapter.ts:31` | `domain: ctx.domain,` 进入 `runIterativePlanAgent` |
| iterative-plan-agent 使用 domain | `src/lib/iterative-plan-agent.ts:294, 347-365, 393, 543` | 传给 `createCreativeBrief` 与 `createVideoPlan`；`pickHookVariantForDomain` / `pickCtaStrategyForDomain` 按域选择钩子与 CTA |
| openai 构建器按域组装提示词 | `src/lib/openai.ts:674-882` | `buildContentBriefForDomain`、`buildTopicBriefForDomain`、`buildAudienceClause` 在 `createCreativeBrief` (`:741,747,749`) 与 `createVideoPlan` (`:795,802,804`) 中被调用 |
| compliance 闸门 | `src/lib/producer.ts:820-838` | `if (ctx.domain)` 时执行 `validatePlan` + `applyRewrites`，写回 `draft.domainCompliance` / `draft.domainId` |

链路完整、未发现断点。

### 6. UI plumbing

| 检查 | 结果 | 证据 |
|---|---|---|
| `web/domain-selector.js` 存在 | ✅ | `ls` 命中，`STORAGE_KEY = "channel-studio.active-domain"` (`:11`) |
| `localStorage` 持久化 | ✅ | `getActiveDomain()` / `setActiveDomain(id)` (`:14-30`)，并派发 `cs:domain-change` CustomEvent |
| `handleGenerate()` 带 domainId | ✅ | `web/dashboard.js:866,874,878` — `activeDomainId()` → body `{ idea, domainId }` |
| `handlePromote()` 带 domainId | ✅ | `web/dashboard.js:889-893` — 优先 `topic.metadata.domainId`，回落 `activeDomainId()`，body `{ idea, domainId, consumeTopicId }` |
| index.html 标题 + 品牌 + 选择器 | ✅ | `web/index.html:6` `<title>Channel Studio · 指挥中心</title>`；`:86` `rail__brand` 为 `CS`；`:140` `<select id="domain-selector" ...>`；`:312` 加载 `/domain-selector.js` |
| schedule.html 标题 + 品牌 | ✅ | `web/schedule.html:6` `Channel Studio · 排期与发布`；`:134` `rail__brand` `CS`（无自身域选择器——可接受，属于打磨项） |
| analytics.html 标题 + 品牌 | ✅ | `web/analytics.html:6` `Channel Studio · 数据与分析`；`:71` `rail__brand` `CS`（同上无域选择器） |
| `GET /` 返回 index | ✅ | `curl -s http://localhost:3210/` 返回 HTTP 200 并含 `Channel Studio · 指挥中心` 标题 + `domain-selector` 节点 |

### 7. CLI plumbing

| 场景 | 首行横幅/错误 | 退出 |
|---|---|---|
| `npx tsx src/scripts/produce.ts --domain bogus-domain "foo"` | `[channel-studio] Unknown domain "bogus-domain". Available: senior-life, family-cooking, retirement-life, mobile-tutor, anti-scam` | 以非零码退出（进程自行结束） |
| `npx tsx src/scripts/produce.ts "foo"`（无 --domain） | `[channel-studio] domain=senior-life (银龄生活)` | ✅ 默认值生效 |
| `npx tsx src/scripts/produce.ts --domain family-cooking "家常菜"` | `[channel-studio] domain=family-cooking (家常菜 · 买菜厨房)` | ✅ 2 秒内看到横幅后被外部 KILL，未触发真实 LLM 调用 |

### 8. Cross-domain smoke tests

`npx vitest run src/domains/__tests__/cross-domain.test.ts` —— `Test Files 1 passed (1)` / `Tests 13 passed (13)` / Duration 236ms。

### 9. Backward compatibility

| 请求 | 响应 | 判定 |
|---|---|---|
| `POST /api/topics/suggest-ai {"limit":3,"mode":"rule"}`（无 domainId） | 返回 3 条 senior-life 常规建议（含"中老年人肾/肝不好"家族模板），且顶层 `"domainId":"senior-life"` 回显 | ✅ 默认回落生效，未破坏既有调用方 |
| `GET /api/config` | 原有结构完整（`defaults.format=portrait`、`qualityMode=pro`、`contentPresetId=health_habit_explainer`、providers 状态机等字段齐备） | ✅ 未破坏 |

## 发现的问题

无阻塞问题（无 🔴/🟠）。仅记录两项可选打磨点（🟡）：

1. 🟡 `web/schedule.html` 与 `web/analytics.html` 没有自身的 `<select id="domain-selector">`（`web/schedule.html:134` / `web/analytics.html:71` 仅有 rail 品牌更新）。验收要求里已明确"可接受"。建议后续为这两页也插入同一个选择器组件，让切换域可在任何页生效而不必跳回指挥中心。
2. 🟡 `/api/topics/redo-from-data` 的"仅 senior-life 生效"是硬编码（`src/scripts/ui-server.ts:1220`；`src/lib/schedule/topic-queue.ts:151`）。当未来其他垂类也接入数据快照（视频号分析）时，这个条件应改为通过 DomainProfile 的能力标记（如 `supportsDataRedo`）驱动，而非固定字符串。

## 推荐后续动作

- 在 `schedule.html` 与 `analytics.html` 的顶栏也挂一份 `<select id="domain-selector">` + 同一个 `/domain-selector.js` 模块，保证三大页签域切换等价。
- 考虑在 `DomainProfile` 上新增 `capabilities?: { supportsDataRedo?: boolean }` 字段，把 senior-life 的数据回写逻辑从字符串判定改为能力驱动。
- `CreateJobPayload` 层面可为 `domainId` 加服务端白名单校验（当前是"无效值静默回落为 senior-life"），显式拒绝未知域能在 UI 端更早暴露配置问题。
- 为"domainId 在任务卡详情/发布列表中的可视化"补一个小徽标（`web/publish.js` 与详情抽屉目前未看到域徽标展示）。
