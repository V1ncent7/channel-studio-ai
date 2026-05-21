# Channel Studio UI 重构 · 首席架构师交叉整合裁决

> 版本：v1.0
> 作者：Chief Architect（跨文档整合视角）
> 读者：PM / UI-UX / architect / planner / ml-pipeline-engineer / tdd-guide / code-reviewer / e2e-runner
> 输入证据：PRODUCT-SPEC v0.2.x · UIUX-SPEC v0.2.x · ARCH-ui-rebuild v0.2.x · SPRINT-PLAN v0.2.x · ML-PIPELINE-UI-contract v1.0 · TEST-MATRIX v0.1
> 状态：**本文是六份规格的交叉裁决终稿**。下游冲突点以本文为准；本文要求修订的具体行号 / 段落由对应文档 owner 在 Stage 6 启动前完成。

---

## 1. TL;DR

**六份文档总体一致性评分：7.5 / 10**。PM / UI-UX / SPRINT-PLAN 三者高度同步（PM 立的 5 条硬约束在 UI-UX 都被点名复刻、在 SPRINT-PLAN 的每条 sprint 验收里都能找到 acceptance row）。但 ARCH 与 ML-PIPELINE 在"AI 五步骨架数据来源"上存在路线冲突；TEST-MATRIX 与 ARCH 在性能预算 / NFR 单位上口径不齐；UI-UX 与 ML-PIPELINE 在合规 diff 类型与组件命名上存在 data shape vs. 视图命名错位。这些冲突没有破坏可实施性，但若不在 Stage 6 启动前裁决，会在 S3 / S5 沦为 PR-time 撕扯。

**最终判定：GO-WITH-FIXES**。允许进入 Stage 6（实施），但下列三条强约束必须在 S1 kickoff 前书面确认（详见 §6）：(a) 冲突 #1 按"协商方案 A"裁决并落实文档差分；(b) UI-UX 与 ML-PIPELINE 的 `ComplianceDelta` / `ComplianceLine` 命名空间分层；(c) SPRINT-PLAN 工期按 TEST-MATRIX 的 197 测试体量补 3 个工作日缓冲。完成这三条后整体一致性可拉到 9 / 10。

---

## 2. 冲突 #1 最终裁决 · AI 骨架数据来源

**裁决：协商方案 A**（S3 前置 spike：仅补 `compliance.applied` / `compliance.blocked` 两条 SSE；其余 6 条埋点放下迭代，由 `useJobProgress` 在 S5 期间用现有 `job.log` 文本派生）。

**理由**：

1. **UI-UX §5.3 是不可降级要求**——审核抽屉头部"AI 已自动修复 N 项"是 PM 痛点 #4 的直接答复。这个数字必须精确，不能从 `job.log` 文本启发式数。`compliance.applied.payload.softenCount + driftCount + paletteRepairedCount` 是它的唯一权威数据源。这意味着 ML-PIPELINE 列出的 8 条埋点中，**E1 / E2 是合规 diff 的硬依赖**，不能延期。
2. **其余 6 条（E3-E8）是"锦上添花"**——`agent.hook-variant` / `cta-banned` / `bridge-missing` / `iteration` / `assets.image.scene` / `palette.repaired` 影响的是骨架右侧 `lastEventLabel` 的精度，不影响"步骤是否真的推进"。ARCH §6 的 `useJobProgress` 完全可以从 `job.log` 中文文本（如"第 N 轮评估：得分 85/100"）派生 80% 的 label，剩下 20% 用 `…` 占位是审稿运营者可接受的。
3. **完全采纳 ml-pipeline 的代价**：8 条埋点要改 `iterative-plan-agent.ts` / `assets.ts` / `openai.ts` / `producer.ts` 4 个核心后端文件，把 `TraceWriter` 改造为同时 emit `bus`，外加新增 `BusEvent` 类型 `job.trace`、前端 `SseBus` 解析路径。这是后端 5–8 工作日的工作，会把 SPRINT-PLAN 的 22 天打成 30 天。**不接受**。
4. **完全采纳 ARCH 的代价**：合规 diff 永远不知道"几条 soften、几条 drift、几条 palette 修复"，只能从 `draft.complianceDeltas` 数组长度反推，但这个字段当前在 `prepareVideoDraft` 完成后才一次性写入 snapshot，前端拿到时 compliance 节点已 done，丢失"实时"语义。**不接受**。

**实施改动**：

- **SPRINT-PLAN 修订**：S3 启动前 1 天的 "ComplianceDelta 后端聚合 spike" 任务扩容为 1.5 天，新增交付物：(a) `bus.emit({type:"job.compliance", ...})` 在 `producer.ts` `prepareVideoDraft()` 完成 `validatePlan()` 后触发；(b) 前端 `SseBus` 增加 `job.compliance` 事件路由到 `$jobCompliance` store。
- **ARCH 修订**：§6 SSE 封装小节追加一行 `job.compliance` BusEvent 类型；§9 风险登记表新增 R-6"compliance.applied 事件埋点延期则审核抽屉数字降级展示为 '约 N 项'"。
- **ML-PIPELINE 修订**：§5 埋点清单顶部加一段"实施优先级"，把 E1 / E2 标 P0（S3 必交付），E3-E8 标 P2（M3 后迭代）；E7 `assets.image.scene` 单独标 P1（如果 S5 压测显示 assets 阶段进度条卡住超过 8 秒，则补做）。
- **TEST-MATRIX 修订**：U02 `job-progress-mapper` 测试用例从 9 条扩到 11 条，新增 2 条断言"收到 `compliance.applied` 后 compliance 节点立即 done"和"未收到该事件时 fallback 路径走 `script→succeeded` 推断"。

---

## 3. 挖出的其他冲突

### 冲突 #2 · 路由层：SPA 单壳 vs. "/publish 301"

**问题**：SPRINT-PLAN S4 / S7 多次提到 "老路由 `/publish` 301 跳转到 `/app/schedule#drawer=...`"，但 ARCH §4 已选择 SPA 单壳——后端只服务 `/` + `/files/*`，所有 pathname 都返回同一个 shell HTML。SPA 内部根本没有"301"概念（HTTP 301 是后端响应行为）。
**涉及文档**：ARCH §4 / §7、SPRINT-PLAN S4 / S7。
**裁决**：**ARCH 的立场为准**。"301" 是 SPRINT-PLAN 的术语滑误，正确说法是：(a) 后端 `ui-server.ts` 对 `/publish` pathname 返回 302（不是 301，避免浏览器永久缓存）跳到 `/schedule#drawer=entry/<id>&tab=publish`；(b) SPA 内部 `router.ts` 在 `popstate` 时识别旧 `entry` 参数也走 `$drawer.set`，平滑兼容书签。
**修订**：SPRINT-PLAN S4 / S7 的"301"全部改"302 + SPA hash 同步"，由 planner 修订。

### 冲突 #3 · 性能预算口径不一致

**问题**：ARCH NFR-4 写"主 chunk gzip < 80KB；含 analytics lazy chunk gzip < 120KB"，但 TEST-MATRIX §6 写"Lighthouse perf ≥ 85 / TTI < 3.0s / Speed Index < 4.0s"。两者**没有冲突，但没有桥接**——80KB gzip 主 chunk 在本地 dev-server 跑 Lighthouse 不需要任何努力就能拿 95+。这意味着 TEST-MATRIX 的阈值定得太松，给真实体感留了空间。
**涉及文档**：ARCH §8 / TEST-MATRIX §6。
**裁决**：把 NFR-1 "首屏 TTI < 1s"（ARCH 自己写的）写进 TEST-MATRIX 的 Lighthouse 阈值，作为**额外的硬阈值**而不是替换 perf ≥ 85。TTI < 1s 是 ARCH 的承诺，TEST-MATRIX 必须能拦住它的回归。
**修订**：TEST-MATRIX §6 Lighthouse 表加一行"TTI（local dev-server）< 1.5s"（给 50% 缓冲），由 tdd-guide 修订。

### 冲突 #4 · ComplianceDelta 类型 vs. ComplianceLine 组件命名

**问题**：ML-PIPELINE §3 定义后端聚合数据结构叫 `ComplianceDelta`（`severity / before / after / rule / reason / source`），UI-UX §3 定义组件叫 `ComplianceLine`（`variant / rule / before / after`）。两者**字段名相近但 severity vs. variant 不一致**——前端组件接收 `variant: 'block'|'soften'|'warn'|'drift'`，后端类型字段叫 `severity: ComplianceDeltaSeverity`。
**涉及文档**：UI-UX §3 / §5.3、ML-PIPELINE §3。
**裁决**：**数据层与视图层名词分层**——后端 / store 用 `severity`（ML-PIPELINE 真源），组件 props 用 `variant`（UI-UX 真源）。中间在 `web/src/lib/compliance-diff-builder.ts`（已在 TEST-MATRIX U12 列出）做映射 `severity → variant`（两者枚举值完全等价，是纯重命名）。
**修订**：UI-UX §3 `ComplianceLine` 组件 props 一栏加注"接受 severity 字段；变量名 variant 是组件内部别名"；TEST-MATRIX U12 测试场景新增一条断言"传入 severity='block' 渲染等价于 variant='block'"，由 UI-UX 与 tdd-guide 共同修订。

### 冲突 #5 · oklch 回退方案的落实位置

**问题**：ARCH §9 R-4 风险条写"oklch 在 Safari <15.4 用 hex 回退"，但 UI-UX §1.1 的颜色表两栏 OKLCH + HEX 都列了，§1.5 的 `tokens.css` 雏形**只写 HEX**没写 oklch。这意味着 R-4 实际上自动失效——产物里就是 HEX，根本没 oklch。但 UI-UX 文案又说"OKLCH 为权威值"，矛盾。
**涉及文档**：UI-UX §1.1 / §1.5、ARCH §9 R-4。
**裁决**：**UI-UX §1.5 的 tokens.css 雏形是误简**。Stage 6 实际落盘的 `tokens.css` 必须按 ARCH §9 的方案写双轨：每个色 token 内部用 `@supports (color: oklch(0% 0 0))` 包裹 oklch 定义，外层 fallback 走 HEX。这件事的实施 owner 是 UI-UX（写正式 tokens.css），由 architect 在 S1 PR review 把关。
**修订**：UI-UX §1.5 的 tokens.css 骨架改成"完整版含 @supports 双轨"或加一行注释"此为简版示意，实施时按 ARCH §9 R-4 改双轨"，由 UI-UX 修订。

---

## 4. 隐藏风险盘点

| # | 风险 | 概率 | 影响 | 缓解 |
|---|---|---|---|---|
| RISK-1 | **新旧 SPA / dashboard 并行期 SSE EventSource 双连接**——ARCH §7 过渡期方案是 `/app/` 新壳与 `/` 旧 dashboard 并行 14 天。两者都会调 `/api/events` 建立 EventSource。同一浏览器同一 tab 切换页面时，旧的 ES 不一定及时关闭（旧 dashboard.js 没有 `pagehide` 监听），导致后端 `attachSSEClient` 出现 N+1 客户端连接，事件 fan-out 翻倍。 | 中 | 中 | (a) 在 `web/legacy/` 切目录前给旧 dashboard.js 补一行 `addEventListener('pagehide', () => es.close())`；(b) 后端 `attachSSEClient` 加同 IP 同 user-agent 上限 4 连接的 keep-newest 策略；(c) S2 验收加"同浏览器开 / 与 /app/ 两 tab，30 秒后后端 client count 应 ≤ 2"e2e。 |
| RISK-2 | **nanostores keyed subscription 在 3000 entries 下批处理卡顿**（ARCH 自己列了 R-5，但缓解只写"压测验证"，没说阈值）——nanostores `setKey` 对单个 key 的订阅者只触发一次，但 50ms 批处理窗口内若 200 个 key 都被改（SSE 风暴），200 个 KanCard 实例并行 render 仍会主线程阻塞 80–120ms。 | 中 | 高 | (a) S5 压测脚本必须用 fixture 注入 200 jobs 并发推送，rAF 采样 ≥ 50fps；(b) 失败 fallback：把 KanCard 的 `update()` 拆成"props 写入"和"render"两阶段，render 改用 `requestIdleCallback` 错峰；(c) 极端兜底：上虚拟列表（`@tanstack/virtual-core`，5KB），ARCH §7 文件树已留 `column-logic.ts` 作为接入点。 |
| RISK-3 | **M2 默认翻转后 publish_at 字段写入路径分叉**——SPRINT-PLAN M2 把 `/` 指向 /app/ 新壳，但 PRODUCT-SPEC §4 的数据库 schema（schedule_entries.publish_at 等）共用 SQLite。若新 UI 在 schedule 抽屉的发布 tab 写 `publish_at`、旧 UI（M3 才删）若仍能被某条用户书签访问也写 `publish_at`，会出现"同一 entry 两个 publish_at 跃迁路径"的状态机紊乱。 | 中 | 高 | (a) M2 翻转当天后端 `ui-server.ts` 加白名单：旧 publish.js 的 mutation 路由（`POST /api/publish/*`）返回 410 Gone，文案"已迁入新工作台"；(b) `schedule_state_log` 增加 `client_origin` 字段（`legacy` / `app`），异常时可定位污染来源；(c) M3 删 legacy 前先 grep `client_origin='legacy'` 的最近 7 天事件数，应为 0 才允许删。 |
| RISK-4 | **TEST-MATRIX 197 测试 + 8 E2E + Lighthouse + axe 工期被 SPRINT-PLAN 低估**——SPRINT-PLAN 假设单人 17–22 天串完 S1–S7，TEST-MATRIX 在 §6 又要求每个 sprint DoD 包含完整覆盖率达标 + E2E 无新红 + Lighthouse 无 critical 回归。单人 4 天写完 S3 SplitDrawer 并同时通过 12 组件测试 / 53 组件场景 / 2 条 E2E（drawer.spec + 审核流）/ 契约测试 C2 同步——**算下来 S3 的实际人天 ≥ 6 天**。 | 高 | 中 | (a) TEST-MATRIX 与 SPRINT-PLAN 联合修订工期，单人版改为 25–28 工作日（约 5.5 周）；(b) 重新启用 SPRINT-PLAN §6 提到的"测试 / QA"角色，E2E 与 Lighthouse 由 QA 代写而不是 FE 兼顾；(c) 若不补人，把 E1 / E3 / E5 三条核心 E2E 设为 P0 必过，E2 / E4 / E6 / E7 / E8 设为 P1 可推迟到 M3 收尾。 |
| RISK-5 | **测试环境选型未决：jsdom vs. happy-dom**——TEST-MATRIX §1 中层选了 `vitest + jsdom + @testing-library/dom`，但 ARCH §2 的组件模型是"`<template>` + 直接 innerHTML + addEventListener"。jsdom 对 `Element.attachShadow` 之外的 `<template>` cloneNode 行为有几个已知 bug（`content.firstElementChild` 在某些版本返回 null）；happy-dom 速度快 2-3x 且对 template 支持更完整，但与后端共享 `web/src/types/` 时类型对齐有差异。 | 低 | 中 | (a) S1 第一天做 30 分钟 spike：在 jsdom 与 happy-dom 各跑一个 `KanCard.test.ts`，对比通过率与运行耗时；(b) 默认推荐 jsdom（项目已有 vitest，无需新增依赖）；(c) 若 spike 显示 jsdom 跑 KanCard / SplitDrawer 失败率 > 5%，切 happy-dom，TEST-MATRIX §1 修订。 |
| RISK-6 | **`useJobProgress` 派生精度不足时的降级体验未定义**——冲突 #1 裁决让 6 条埋点延期，前端从 `job.log` 中文文本派生骨架。但若 LLM 输出的进度文本格式飘移（例如 producer.ts 改了 `appendLog` 的中文模板），前端正则会哑巴。当前 PRODUCT-SPEC §7 与 ML-PIPELINE §2.4 都没规定"派生失败时该显示什么"。 | 中 | 低 | (a) `classifyLogMessage` 的 default 分支必须保证 `node = 当前 activeNode`，永不退步；(b) S5 加"未匹配事件计数器"埋点（前端本地 `console.warn`），M2 上线一周观察未匹配率 ≤ 5%；(c) PRODUCT-SPEC 与 ML-PIPELINE 联合补一条 SLA："若骨架 30 秒无任何 active 节点更新，UI 显示「生成中…（细节不可见）」灰字提示，不假装有进度"。 |

---

## 5. 必须修订的文档清单（统一指挥）

下表是 Stage 6 启动前必须完成的文档差分。**每条只指定一个 owner**，避免多份并行修订引发新冲突。修订完毕后由 Chief Architect 二次 review 一次合并 commit。

| # | 文档 | 修订点 | Owner | 截止 |
|---|---|---|---|---|
| D-1 | ARCH-ui-rebuild §6 / §9 | 追加 `job.compliance` BusEvent 类型；R-6 风险条新增 | architect | S1 kickoff -1 day |
| D-2 | ARCH-ui-rebuild §9 R-4 | oklch 回退方案落实段落，明确 tokens.css 走 `@supports` 双轨 | architect | S1 kickoff -1 day |
| D-3 | UIUX-SPEC §1.5 | tokens.css 雏形改"双轨示意"或加注释引用 ARCH §9 R-4 | UI/UX | S1 kickoff -1 day |
| D-4 | UIUX-SPEC §3 | `ComplianceLine` props 加注 severity 接收说明（冲突 #4） | UI/UX | S1 kickoff -1 day |
| D-5 | ML-PIPELINE §5 | 8 条埋点清单顶部加"实施优先级"段（P0 / P1 / P2） | ml-pipeline | S3 kickoff -2 day |
| D-6 | ML-PIPELINE §3.3 | `aggregateComplianceDeltas` 在 producer 调用时同时 emit `compliance.applied` 事件，签名补充 | ml-pipeline | S3 kickoff -2 day |
| D-7 | SPRINT-PLAN §2 S4 / S7 | "301" 改"302 + SPA hash 同步"（冲突 #2） | planner | S1 kickoff -1 day |
| D-8 | SPRINT-PLAN §2 S3 | spike 任务扩容到 1.5 天，新增 `compliance.applied` 埋点交付物 | planner | S1 kickoff -1 day |
| D-9 | SPRINT-PLAN §1 / §6 | 总工期由 22 天调整到 25–28 天，或明确启用 QA 第二人（RISK-4） | planner | S1 kickoff -1 day |
| D-10 | TEST-MATRIX §2 U02 | 测试用例从 9 条扩到 11 条，覆盖 `compliance.applied` 双路径 | tdd-guide | S3 kickoff -2 day |
| D-11 | TEST-MATRIX §6 | Lighthouse 阈值新增"TTI < 1.5s（local dev-server）"（冲突 #3） | tdd-guide | S1 kickoff -1 day |
| D-12 | TEST-MATRIX §1 中层 | 加一段"jsdom / happy-dom spike"流程（RISK-5） | tdd-guide | S1 day-1 |

---

## 6. 进入 Stage 6 的前提条件

进入 Stage 6（实施）前必须**全部满足**以下 4 条强约束。任何一条未达成，Stage 6 推迟一天。

1. **C-1 · 文档差分 D-1 至 D-9 完成 commit**——这 9 条是 S1–S3 阶段的硬依赖，必须在 S1 kickoff 前一天合入主干。D-10 / D-11 / D-12 可并入 S1 第一天。
2. **C-2 · 后端埋点 PR 与时间表已签字**——`compliance.applied` / `compliance.blocked` 两条 SSE 事件的实现 PR 在 S3 启动前 1 天必须可 review（即使不合入），由 ml-pipeline 工程师确认能在 S3 期间 1 天内完成合入。否则前端必须按 RISK-6 的降级路径走（数字显示"约 N 项"），UI-UX 需补一份降级稿。
3. **C-3 · 工期与人力已对账**——SPRINT-PLAN 修订后工期（25–28 天）与团队实际可用人天对齐；若坚持 22 天，必须把 RISK-4 的 P1 E2E（E2/E4/E6/E7/E8）明确推迟至 M3 后迭代，并由 PM 签字接受 "M2 上线时键盘 / 只读 / SSE 断连场景未经过自动化回归"。
4. **C-4 · 测试环境 spike 已跑过**——RISK-5 的 30 分钟 jsdom / happy-dom 对比 spike 在 S1 第一天完成，结果写入 TEST-MATRIX 修订版；如果选 happy-dom，相应 npm 依赖与 vitest config 在 S1 day-1 落盘。

满足以上 4 条后，**整体一致性可拉到 9 / 10**，Stage 6 可启动 S1。S2 / S3 推进过程中若发现新冲突，由 Chief Architect 召开 30 分钟 sync 当场裁决，禁止 PR-time 起新讨论。

---

（文档完）
