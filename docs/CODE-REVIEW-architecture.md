# Channel Studio UI 重构 · 架构级预防性代码审查

> 审查者：Senior Code Reviewer
> 审查日期：2026-04-25
> 审查范围：六份规格文档（PRODUCT-SPEC / UIUX-SPEC / ARCH / SPRINT-PLAN / ML-PIPELINE / TEST-MATRIX）
> 审查立场：把所有文档当作"即将合入的 PR 描述"，把 ARCH 里的代码 sketch 当作"即将写出的代码"来读。

---

## TL;DR

六份文档的整体思路清晰，架构决策有理有据，状态模型和 SSE 封装设计合理。但在**落地编码**层面存在多个会在实施时必然撞墙的问题：XSS 注入点在 ARCH 代码 sketch 里就已可见、`ComplianceDelta.before` 字段语义和后端实际数据之间存在结构性错配、`classifyLogMessage` 用中文字符串 hardcode 匹配一定会随代码迭代腐烂、URL hash 中的 `<id>` 没有任何格式验证且存在 hash-injection 风险、SSE 批处理 `setTimeout` 在后台 tab 下会节流到 1000ms 导致 NFR-3 失效、以及整体覆盖率目标（75%）与 DoD 里"新代码 ≥80%"之间的自我矛盾。

**代码层准备度评分：6/10。判定：GO-WITH-FIXES**。CRITICAL/HIGH 问题必须在 Stage 6 启动前修订计划，否则实施者在 S3/S5 sprint 内必然遭遇不可绕过的 blocker。

---

## 1. 安全风险

| # | 风险点 | 严重度 | 涉及文档+位置 | 建议修复 | 修复后由谁验证 |
|---|---|---|---|---|---|
| S1 | **KanCard `innerHTML` 拼接未定义 `escapeHtml` 的来源与范围** ARCH §2 的 KanCard.render() sketch 里写了 `${escapeHtml(entry.idea)}`，但其他字段——`state`、`domain`、`tier`、`dueAt`——均以裸变量内插进 `data-state`/`style`/class 属性字符串。其中 `state` 和 `domain` 来自后端 SSE，若后端日后返回意外值（如 `" onmouseover=..."`）就构成 DOM-attribute 注入。现有 `web/ui.js` 的 `escapeHtml` 不会自动迁移到新 TS 模块，ARCH 里也没说它放在哪个 `lib/*.ts`。 | HIGH | ARCH §2 第 85-96 行 | (1) 在 `web/src/lib/escape.ts` 正式定义并导出 `escapeHtml`；(2) 在 `Component.render()` 体内所有 `innerHTML` 赋值点的**所有内插变量**都必须过 `escapeHtml` 或改用 `textContent` + `setAttribute`；(3) 状态/域值限定到枚举白名单后再写入 `data-*` 属性。 | 架构师 PR review + 契约测试 C2 补 XSS fixture |
| S2 | **URL hash `<id>` 无格式校验，存在 hash-injection 风险** UIUX-SPEC §2.3 定义 `#drawer=entry/<id>&tab=*`，ARCH §4 直接把 hash 解码结果写入 `$drawer` store，再由 KanCard/SplitDrawer 用 `entry.id` 去 `$entries.get(id)` 查数据。攻击者构造 `/#drawer=entry/<script>alert(1)</script>&tab=compliance` 并诱导运营者点击该链接，`<id>` 段若被任何组件 `innerHTML` 拼接（例如 SplitDrawer 头部显示 `entry.id` 的那行），就触发 XSS。即便不走 `innerHTML`，畸形 id 导致的 store miss 也会让组件渲染异常。TEST-MATRIX U04 里 `url-hash.ts` 测试提到"未知字段安全忽略"，但没有任何"白名单格式校验"场景覆盖。 | HIGH | UIUX-SPEC §2.3；ARCH §4；TEST-MATRIX U04 | `url-hash.ts` 的 `decode()` 必须对 `id` 字段做格式断言（仅允许 `[a-zA-Z0-9_-]{1,64}`，UUID v4 或数字 id）；格式不符时 `decode` 返回 `null`，router 忽略该 hash 段。U04 补一个"畸形 id 返回 null 且不抛出"场景。 | TDD 测试 + 架构师审查 |
| S3 | **`editor.js` 将 `err.message` 直接注入 `innerHTML` 未转义** 现有 `web/editor.js` 第 41 行：`contentArea.innerHTML = \`<p ...>加载失败：${err.message}</p>\``。若错误来自网络层或 API 层且包含 HTML 片段（如服务器 500 返回带标签的 body），就会注入到 DOM。UIUX-SPEC §8.1 说 editor.js "保留原样"，意味着这个现有 bug 被明确决定带进新版。 | HIGH | UIUX-SPEC §8.1；现有 `web/editor.js` 第 41 行 | 即使 editor.js 本轮"保留原样"，错误渲染行必须改用 `textContent` 而非 `innerHTML`：`errorEl.textContent = \`加载失败：${err.message}\``。这是一行改动，不影响"保留原样"承诺。 | QA 在 S7 回归时 grep 所有 `innerHTML.*err` |

---

## 2. 性能风险

| # | 风险点 | 严重度 | 涉及文档+位置 | 建议修复 | 修复后由谁验证 |
|---|---|---|---|---|---|
| P1 | **SSE 批处理 `setTimeout(50ms)` 在后台 tab 被节流到 1000ms，直接违反 NFR-3** ARCH §6 的 `SseBus.enqueue()` 使用 `window.setTimeout(() => this.flush(), 50)` 做批处理。浏览器对后台 tab 的 `setTimeout` 最低节流阈值通常为 1000ms（Chrome ≥ 88），在某些场景甚至暂停。运营者在多 tab 工作时（常见：一个 tab 看 Kanban，另一个 tab 处理其他事），SSE 事件会积压最长 1 秒才 flush，与 NFR-3"<50ms p95"直接冲突。ARCH 文档没有提到此问题。 | HIGH | ARCH §6 第 227-232 行；ARCH §8 NFR-3 | 把 `setTimeout` 改为 `requestAnimationFrame`（rAF）：前台 tab 下 rAF 在下一帧（~16ms）触发，后台 tab 下 rAF 暂停但不节流（因为后台根本不渲染，可接受）。具体：`if (!this.flushTimer) this.flushTimer = window.requestAnimationFrame(() => this.flush())`；`flush()` 里 `this.flushTimer = undefined`。注意 rAF 回调在后台停止触发而不是延迟——这意味着后台 tab 更新会等到用户切回，符合"用户看不见就不更新 DOM"的原则，反而是正确行为。 | S5 验收中的"10 并发 job，rAF 采样 > 50fps"压测扩展为"前台 + 后台 tab 均满足"；TEST-MATRIX 补一个 U01 变体 |
| P2 | **3000 条 entry 的虚拟滚动方案未指定，NFR-2 无法通过** ARCH §8 NFR-2 要求"3000 条 entry 60fps 不掉帧"，UIUX-SPEC §3 的 `List<T>` 组件 props 里注明"virtualize ≥ 50 行"，但没有任何文档指定用什么虚拟化方案。ARCH §2 说"整卡重 render 在列表虚拟化保护下成本极低"，但列表虚拟化是谁实现、怎么实现完全空白。用 `IntersectionObserver` 实现懒渲染和用 windowing 库（如 `@tanstack/virtual`）是完全不同的工程量和正确性保障。在没有框架的纯 DOM 组件模型下，手写 windowing 是一个非平凡的任务，S2 sprint 只有 3 天，很可能直接跳过虚拟化先做正确性，然后 NFR-2 在 S7 压测时爆发。 | HIGH | ARCH §2 第 100 行；ARCH §8 NFR-2；UIUX-SPEC §3 `List<T>` | 在 ARCH 文档中明确指定虚拟滚动实现方案（推荐直接集成 `@tanstack/virtual` 的核心逻辑，它是框架无关的纯计算器，不引入 React 依赖），并把"List<T> 虚拟滚动 spike"作为 S2 第 0 天的独立验收条件，而不是在 S7 才压测。 | 架构师在 S2 启动前做 spike；TEST-MATRIX 补充虚拟滚动 benchmark 测试 |
| P3 | **Compose 输入框无 debounce 规定，`✨AI 建议` 会每次按键打 API** UIUX-SPEC §4.3 提到"✨AI 建议"按钮，SPRINT-PLAN S2 说"接 AI 建议接口"，但任何文档都没有规定 AI 建议请求的防抖策略。TEST-MATRIX 测试 U09 的 `fuzzy-filter.ts` 有 debounce 概念但只是针对搜索过滤。如果 AI 建议是"用户输完一句话再点按钮"是 OK 的，但 UIUX-SPEC §4.3 里"`⌘-I` 打开 AI 建议抽屉"暗示这是一个触发-拉取的操作，如果触发后在抽屉里实时过滤更多建议则必然需要 debounce。文档没有定义这个边界，实施者可能用轮询或每次 keyup 打接口。 | MEDIUM | UIUX-SPEC §4.3；SPRINT-PLAN S2 工作内容 3 | 在 ARCH 或 SPRINT-PLAN 中明确"AI 建议"的触发模式：是"点按钮一次拉一批静态结果"还是"输入时实时过滤"。若是前者无需 debounce；若是后者，必须规定 debounce 窗口（建议 300ms）且写进 S2 的 DoD。 | TDD 在 S2 sprint 内覆盖 |

---

## 3. 可维护性风险

| # | 风险点 | 严重度 | 涉及文档+位置 | 建议修复 | 修复后由谁验证 |
|---|---|---|---|---|---|
| M1 | **`classifyLogMessage` 用中文字符串 hardcode 匹配后端 log 内容，脆如蛋壳** ML-PIPELINE-UI-contract §2.4 的 `classifyLogMessage` 伪代码用 `/准备创作脑暴|创意纲要/`、`/脚本达标|收敛/` 等中文 regex 来匹配后端 `appendLog` 产生的中文字符串。这意味着：(1) 后端改一个中文措辞（如把"脚本达标"改成"脚本通过评估"），前端骨架就静默失效；(2) 这类匹配没有类型约束，没有编译期保护；(3) 契约测试 C1（TEST-MATRIX §5）说要用 `sse-event-schema.ts` 做 schema 断言，但 schema 是对事件类型名的断言，不是对 log 字符串内容的断言，所以这层保护形同虚设。 | HIGH | ML-PIPELINE-UI-contract §2.3-2.4；TEST-MATRIX §5 C1 | 后端 `appendLog` 调用改为同时附带机器可读的事件标识符——不需要新增 SSE 事件类型，只需在 `job.log` 的 payload 里增加一个 `eventTag?: string` 字段（如 `"agent.creative.done"`），前端 `classifyLogMessage` 优先匹配 `eventTag`，fallback 才做字符串 regex。这解耦了中文 UI 文案和路由逻辑。如果短期内无法改后端，则把所有中文 regex 字符串提取为有版本号的常量文件，并在 C1 契约测试中加"常量文件与 `iterative-plan-agent.ts` 的 appendLog 调用点逐一对应断言"。 | 架构师 + ml-pipeline-engineer 共同审查；C1 契约测试更新 |
| M2 | **`Component<P>` 基类没有 lifecycle / 事件监听器清理机制，必然导致 listener leak** ARCH §2 的 `Component` 基类 sketch 里：构造器内 `this.render()` → render 里 `querySelector().addEventListener('click', ...)` → `destroy()` 只做 `el.replaceChildren()`，不调用任何 `removeEventListener`。每次 `update(patch)` 调用 `this.render()` → 又一次 `innerHTML` 赋值（旧 DOM 节点被替换）→ 新节点重新 `addEventListener`。旧监听器虽然因节点被 GC 而理论上会被回收，但 `Component` 实例本身持有 `this.el` 引用（不丢失），旧节点 GC 不能保证及时。15 个组件在高频 SSE 更新下（生成管线每秒多次 update）会快速积累。Kanban 5 列 × 3000 条 = 最多 15000 个 KanCard 实例，如果每次 SSE 事件都触发 update + render，listener 泄漏问题会被放大。 | HIGH | ARCH §2 第 57-96 行（Component 基类 sketch） | 在 `Component` 基类中引入明确的监听器管理：(1) `protected addListener(el, type, fn)` 方法，内部推入 `this._listeners: Array<[HTMLElement, string, EventListener]>`；(2) `destroy()` 和 render 前先遍历 `_listeners` 清理；(3) 或者采用事件委托模式（在 `this.el` 上统一 `addEventListener`，内部按 `closest` dispatch），彻底避免子节点监听器。这个决策必须在 S1 的 `component.ts` 落地时就确定，不能留到后续 sprint 返工。 | 架构师在 S1 PR review 中强制检查；TEST-MATRIX 组件测试补"update 10 次后监听器数量不增长"断言 |
| M3 | **`job.update` SSE handler 里的对象 spread 存在 stale-patch 风险** ARCH §6 的 `applySseToStore` 里：`case 'job.update': $jobs.setKey(ev.jobId, { ...$jobs.get()[ev.jobId], ...ev.patch })`。如果两个 `job.update` 事件在同一个 50ms batch 内到达，且都 patch 同一个 jobId 的不同字段，第二次 spread 会覆盖第一次 spread 的 `$jobs.get()` 基础值（因为两次读取都在 flush 前），导致第一条 patch 的字段静默丢失。这是经典的"批量更新合并"问题。 | MEDIUM | ARCH §6 第 238-239 行 | 在 `flush()` 内对同一 jobId 的多条 `job.update` 事件先做本地合并再写 store：`const patchMap = new Map(); for (ev of batch) { if (ev.type==='job.update') patchMap.set(ev.jobId, {...(patchMap.get(ev.jobId)??{}), ...ev.patch}) }` 再逐一 `setKey`。或在 store 层实现原子 merge API `$jobs.mergeKey(id, patch)`。 | TEST-MATRIX U07 补"同 batch 两条 patch 同一 jobId，两个字段均保留"场景 |
| M4 | **`web/dist/` 是否进 git 从未明确，部署策略存在歧义** ARCH §7 文件树标注 `web/dist/ # Vite 产物（gitignored）`，但 SPRINT-PLAN S1 验收项里要求"`/app/` 下能完整走通"，ui-server 把 `/app/*` 指向 `web/dist/`。如果 dist 不进 git，CI/CD 必须在每次 deploy 前 build，否则服务启动后 `/app/` 返回 404。CI YAML（TEST-MATRIX §6）里没有 `npm run build` 步骤——只有 `npx vitest run` 和 `playwright test`，意味着 E2E 跑的是启动 `TEST_MODE=true npm run ui` 的服务器，但没有保证 `web/dist/` 存在。 | MEDIUM | ARCH §7 第 316 行；TEST-MATRIX §6 CI YAML；SPRINT-PLAN §1 验收 | (1) 在 `.gitignore` 中明确加 `web/dist/`（已有"gitignored"注释，但要落实）；(2) TEST-MATRIX CI YAML 的 `e2e` job 在 `playwright test` 前加 `npm run build`；(3) SPRINT-PLAN DoD 加"CI 流水线中 `npm run build` 成功"为前置条件。 | 架构师在 S1 Vite 脚手架搭建时确认 |

---

## 4. 测试覆盖盲点

| # | 风险点 | 严重度 | 涉及文档+位置 | 建议修复 | 修复后由谁验证 |
|---|---|---|---|---|---|
| T1 | **SSE 断线 + 重连期间用户操作了某张卡的 reconcile 行为无测试覆盖** E2E E7 只测"断线后 SSE 状态灯恢复 open + 骨架步骤不倒退"，但没有覆盖"断线期间用户 approve 了一张 ready 卡，重连后该卡的 status 是以本地 optimistic update 为准还是以服务器 snapshot replay 为准"。ARCH §9 R-1 提到"前端主动 `fetch /api/snapshot` 做对账"，但没有规定 conflict resolution 策略（本地优先 vs 服务器优先）。这个未定义的行为会在实施 S5 时被迫临时决策，且极难事后补测。 | HIGH | ARCH §9 R-1；TEST-MATRIX E7 | 在 ARCH §9 R-1 的缓解措施里明确 conflict resolution 策略（建议：`/api/snapshot` 返回的 server-truth 覆盖客户端 optimistic state，乐观更新仅在断线前已由服务器确认 SSE `job.snapshot` 的字段上生效）。E2E 新增一条"断线期间 approve → 重连后 server snapshot 覆盖本地 optimistic 的验证"场景。 | 架构师 + TDD 在 S5 前写明策略；E2E 套件扩充 |
| T2 | **多域并发 job 互不影响无 E2E 覆盖** 8 条 E2E 流程全部是单域单 job 场景。`senior-life` 和 `family-cooking` 同时跑两个 job、两个 SseBus 事件流交叉、两列 Kanban 各自更新——这是日常真实工作场景，但没有任何测试保证。`$jobs` store 和 `$columns` computed 在多域下的 keyed subscription 隔离没有验证。 | HIGH | TEST-MATRIX §4 E1-E8（全部单域） | 新增 E2E E9："senior-life 和 family-cooking 各触发一个 job，两者并发运行期间两列各自正确渲染骨架，互不影响；family-cooking 先完成后 senior-life 仍在进行，两列状态独立"。这个测试不需要打真实 LLM，用两个 fixture 交叉播放即可。 | E2E runner 在 S5 后添加 |
| T3 | **`ComplianceDelta` 的 `before` 字段存在语义错配，合规 diff 测试会通过错误数据** ML-PIPELINE-UI-contract §3.3 聚合逻辑写道：`soften` 时 `before: flag.matchedText`。但 `matchedText` 是**命中 regex 的片段**（如"每天喝可以彻底降低血糖"中的"彻底降低"），而 UIUX-SPEC §5.3 的 diff 渲染示意里 `before` 是**整句原文**（"每天喝可以彻底降低血糖"）。实际 `rewrites` 的 key 是 `fieldPath`（整字段路径）、value 是**整字段改写后的全文**。所以 `before=matchedText`（只是命中片段）+ `after=rewrites[fieldPath]`（是全字段改写文本）在长度和上下文上是完全不匹配的，渲染层收到这对 before/after 会展示错位 diff。TEST-MATRIX U03 和 U12 的 fixture 如果用错误的 `before` 值，测试会通过但 UI 展示错误。 | HIGH | ML-PIPELINE-UI-contract §3.2-3.3；UIUX-SPEC §5.3；engine.ts 第 142、170 行 | 明确 `ComplianceDelta.before` 的语义：(1) 如果 UI 要展示"整段原文 strikethrough"，则 `before` 应该是 `rewrites[fieldPath]` 对应的整字段原文（即改写前的完整文本，需要在聚合函数里先记录改写前的值）；(2) 或者 `before` 语义改为"命中片段"，UIUX-SPEC §5.3 的 diff 渲染方案改为"仅高亮 matchedText 部分的 strikethrough 而非整段"。两种方案都能自洽，但目前两份文档的定义各走一个方案，实施者会被迫在 S3 sprint 里做临时决策。在 Stage 6 启动前必须在 ML-PIPELINE 和 UIUX-SPEC 之间统一。 | 架构师 + ml-pipeline-engineer 对齐；U03/U12 fixture 使用与 engine.ts 实际输出匹配的数据 |
| T4 | **浏览器多步历史堆栈（连续 push 后多次 back）未测试** ARCH §9 R-2 提到"`$drawer=null` 时用 `replaceState` 去 hash"，但 UIUX-SPEC §2.3 的场景是"打开抽屉 → 切 tab → 关抽屉"。如果每次 tab 切换也 `pushState`（hash 包含 `&tab=*`），用户连按 3 次 back 应该依次：关 tab → 关抽屉 → 回到上一页面？还是：只有关抽屉是 back，tab 切换用 `replaceState`？这个策略没有在 ARCH 或 UIUX 里明确，且没有对应 E2E 测试。错误实现会导致 back 按钮需要按多次才能关抽屉，与 NFR-6 的"一次 back 关抽屉"矛盾。 | MEDIUM | ARCH §4、§9 R-2；UIUX-SPEC §2.3；ARCH §8 NFR-6 | 在 ARCH §4 明确：tab 切换使用 `replaceState`（替换当前 hash，不新增 history 条目），只有打开/关闭抽屉使用 `pushState`/`replaceState`。补 E2E 场景"打开抽屉 → 切 3 次 tab → 1 次 back → 抽屉关闭，URL 无 hash"。 | TDD 在 S3 sprint 前确认；E2E 扩充 |

---

## 5. API 契约风险

| # | 风险点 | 严重度 | 涉及文档+位置 | 建议修复 | 修复后由谁验证 |
|---|---|---|---|---|---|
| A1 | **后端 `entry.id` 格式未定义，前端 URL hash 和 store key 无格式保证** ARCH §4 说"`<id>` 当成可信 string"，ML-PIPELINE §4.2 的 cancel route 直接用 `jobs.get(id)`（无格式检查）。但现有数据库（SQLite）里 `schedule_entries.id` 是什么格式——UUID v4？整数自增？Base62？——没有任何文档说明。TEST-MATRIX 契约测试 C3 提到"取 `data/schedule.db` 实际 entry id 样本（UUID v4 格式）"，说明测试作者**假设**是 UUID v4，但这没有被验证过也没有被强制。如果 id 格式日后变化（或者两种格式混用），url-hash.ts 的 encode/decode 和 cancel route 的 path param 校验会静默失效。 | HIGH | ARCH §4；TEST-MATRIX §5 C3；ML-PIPELINE §4.2 | (1) 在 `src/scripts/ui-server/types.ts` 加一行注释明确 id 格式约定（建议 UUID v4，用 Zod `z.string().uuid()` 验证入参）；(2) cancel route 加 Zod 入参校验，非法 id 格式返回 400 而非 404；(3) `url-hash.ts` 的 decode 使用同一 Zod schema 验证 id 字段。 | 架构师在 S3 前 spike 时确认；U04 契约测试更新 |
| A2 | **`POST /api/jobs/:id/cancel` 路由不存在，但 S5 依赖它；没有失败 fallback 设计** ML-PIPELINE §4 明确"当前没有 HTTP 路由暴露中止操作"，然后给出了新增路由的代码。SPRINT-PLAN S5 的验收项要求"中止按钮 creative/script 生效"并调用此路由。但 S5 依赖的是 S3 完成后的 SplitDrawer，而取消路由依赖后端改动——SPRINT-PLAN 没有把"后端加 cancel 路由"列为 S5 的前置依赖或独立 story，极可能导致 S5 实施时前端代码写好了，后端路由还没有，E2E E6 无法通过。前端如果对 404 没有 fallback，用户点"中止"会看到静默失败。 | HIGH | ML-PIPELINE §4.2；SPRINT-PLAN S5 工作内容 6；TEST-MATRIX E6 | (1) 在 SPRINT-PLAN S5 的依赖项里明确加"后端 cancel 路由（`POST /api/jobs/:id/cancel`）已实现"；(2) 前端 cancel 按钮点击后，若收到非 200 响应，立即 toast 错误（不静默）并不更新骨架状态；(3) E6 测试补充"cancel API 返回 409 时骨架保持 active 不变"场景。 | 架构师在 S5 启动前确认后端路由已就绪 |

---

## 6. CI / 部署风险

| # | 风险点 | 严重度 | 涉及文档+位置 | 建议修复 | 修复后由谁验证 |
|---|---|---|---|---|---|
| CI1 | **覆盖率目标自我矛盾：TEST-MATRIX 整体目标 75% vs SPRINT-PLAN DoD "新代码 ≥80%"** TEST-MATRIX §6 表格设置"整体（unit+component 合并）行覆盖率 ≥ 75%"，但 SPRINT-PLAN §7 DoD 第 2 条写"`npx vitest run` 全绿，新代码覆盖率 ≥ 80%"。两个文档对同一项目的同一工件给出了不同的通过线。由于 vitest coverage 是对整体（含旧代码）统计，"新代码 ≥80%" 没有工具支持，CI 配置只能设置一个全局阈值。如果按 75% 配置，SPRINT-PLAN DoD 是虚假承诺；如果按 80% 配置，且旧代码拖低了总覆盖率，就会出现"单个 sprint 新代码已达标但 CI 仍失败"的混乱。 | MEDIUM | TEST-MATRIX §6；SPRINT-PLAN §7 | 统一为一个数字：建议采纳 TEST-MATRIX 的分层目标（单元 ≥80%，组件 ≥70%，整体合并 ≥75%）作为 CI 硬阈值，删除 SPRINT-PLAN DoD 中"新代码覆盖率 ≥80%"的措辞，改为"当前 sprint 新增的所有公开函数和分支均有对应测试用例（由 PR reviewer 检查，非工具强制）"。 | 架构师统一两份文档后落实到 `vitest.config.ts` |
| CI2 | **Lighthouse CI 在本地 vs 远程 CI 的性能差异没有校准，阈值存在 flake 风险** TEST-MATRIX §6 说"Lighthouse TTI < 3.0s"，但 CI YAML 在 `ubuntu-latest` 上跑 Lighthouse，而本地开发者在 macOS + SSD 上跑。`ubuntu-latest` GitHub Actions runner 的 CPU 性能约为本地的 30-50%，且没有硬件加速。ARCH §8 NFR-1 的目标是"本地环境 <1s TTI"，而 TEST-MATRIX 给 CI 设的是 <3.0s——这个 3x 的 buffer 看起来足够，但 Vite SSE 连接建立（涉及实际 SQLite 查询）、TEST_MODE fixture 播放延迟都可能在 CI 上叠加超出。另外 Lighthouse CI YAML 里没有 warmup 请求，冷启动首次访问必然比第二次慢，但 Lighthouse 跑的是冷启动。SPRINT-PLAN S7 验收要求"Lighthouse perf ≥ 85"，而 TEST-MATRIX 说本轮 Lighthouse 不阻断 merge（"发 warn，下轮加严"），两者又不一致。 | MEDIUM | TEST-MATRIX §6 Lighthouse 阈值；SPRINT-PLAN S7 验收；ARCH §8 NFR-1 | (1) Lighthouse CI job 加一次 warmup 请求（`curl -s http://localhost:3210/app/ > /dev/null`）再跑 Lighthouse；(2) 把 TTI 阈值调整为"CI ≤4.5s"（保留更大 CI buffer），本地 NFR 仍是 <1s；(3) 统一 SPRINT-PLAN S7 和 TEST-MATRIX §6 的 Lighthouse 门槛（建议本轮不阻断 merge、S7 完成后加严为 warn 转 error）。 | 架构师在 S1 设置 Lighthouse CI 时校准 |
| CI3 | **legacy 删除和 git 回滚策略缺失** SPRINT-PLAN §1 说"14 天后删除 legacy（旧 `web/*.js`）"，但没有规定如何回滚：删除是直接 `git rm` 还是 tag 一个 `pre-legacy-deletion` 版本？如果新壳在切换后 2 周内发现 CRITICAL bug，"旧 `web/*.js` 移到 `web/legacy/` 作为可回滚备份"——但回滚操作是什么命令？运营者需要做什么？没有定义回滚 runbook，等到真的需要时就是深夜紧急操作。 | LOW | SPRINT-PLAN §1 部署模型、§2 S7 收尾工作内容 4 | 在 SPRINT-PLAN 中新增"回滚 runbook"小节（3 行即可）：切换前打 git tag `pre-v2-cutover`，需要回滚时 `git checkout pre-v2-cutover -- web/*.js` + 重启 ui-server；14 天后删除时打 tag `legacy-removed-20260509`。 | PM 确认；SPRINT-PLAN 文档更新 |

---

## 必须在 Stage 6 启动前 fix 的 CRITICAL/HIGH 清单

以下 8 条必须在动工前修订对应文档或 spike 确认，否则实施时必然在对应 sprint 遭遇不可绕过的 blocker 或安全漏洞：

- [ ] **[S1]** 在 `ARCH §2` 明确 `escapeHtml` 定义位置，规定 `Component.render()` 的所有 `innerHTML` 内插变量必须转义，`state`/`domain` 属性写入走白名单校验
- [ ] **[S2]** 在 `ARCH §4` + `UIUX-SPEC §2.3` 规定 hash `<id>` 必须通过 `url-hash.ts decode()` 的格式白名单校验，非法 id 静默丢弃；`TEST-MATRIX U04` 补此场景
- [ ] **[S3]** 修复 `editor.js` 第 41 行 `err.message` 直接注入 `innerHTML` 的 XSS，改为 `textContent`
- [ ] **[P1]** ARCH §6 SseBus 批处理从 `setTimeout` 改为 `requestAnimationFrame`，消除后台 tab 节流导致的 NFR-3 失效
- [ ] **[P2]** ARCH §2 + SPRINT-PLAN S2 明确虚拟滚动方案，S2 第 0 天做 spike；不明确方案就不能启动 S2
- [ ] **[M1]** ML-PIPELINE §2.4 `classifyLogMessage` 改为优先匹配 `eventTag` 字段而非 hardcode 中文字符串，或后端加 `eventTag` 字段；`TEST-MATRIX C1` 契约测试更新
- [ ] **[M2]** ARCH §2 `Component` 基类必须在 S1 落地时包含 listener 清理机制（`destroy()` 前 `removeEventListener` 或全用事件委托）
- [ ] **[T3/A1]** ML-PIPELINE §3.2-3.3 和 UIUX-SPEC §5.3 的 `ComplianceDelta.before` 语义统一（命中片段 vs 整字段原文），架构师在 S3 启动前 1 天 spike 确认；`U03/U12` 测试 fixture 使用正确数据
- [ ] **[A2]** SPRINT-PLAN S5 前置依赖加"后端 cancel 路由已实现"；前端 cancel 加非 200 响应的 toast 错误处理

---

## 可以进 Stage 6 但 sprint 内必须解决的 MEDIUM 列表

- [ ] **[M3]** `applySseToStore` 中 `job.update` 批量 patch 同一 jobId 时做本地合并而非覆盖；`TEST-MATRIX U07` 补场景
- [ ] **[M4]** TEST-MATRIX CI YAML 的 `e2e` job 在 playwright test 前加 `npm run build`；`.gitignore` 确认含 `web/dist/`
- [ ] **[T4]** ARCH §4 明确 tab 切换用 `replaceState`，只有开/关抽屉用 `pushState`；补 E2E"3 次 tab 切换后 1 次 back 关抽屉"场景
- [ ] **[A1]** `cancel` 路由和 `url-hash.decode` 均加 id 格式 Zod 校验；`TEST-MATRIX C3` 更新
- [ ] **[CI1]** 统一 TEST-MATRIX §6 和 SPRINT-PLAN §7 的覆盖率数字，落实到 `vitest.config.ts`
- [ ] **[CI2]** Lighthouse CI 加 warmup 请求；统一 SPRINT-PLAN S7 验收和 TEST-MATRIX §6 的 Lighthouse 阻断策略
- [ ] **[P3]** 明确"AI 建议"请求触发模式和 debounce 策略，写进 S2 DoD
- [ ] **[T1]** ARCH §9 R-1 明确 SSE 重连后 conflict resolution 策略；E2E 新增 E9 断线期间操作 → 重连覆盖验证
- [ ] **[T2]** E2E 新增 E9：两个域并发 job，两列独立渲染不互相干扰

---

## 推迟到下一迭代的 LOW 列表

- [ ] **[CI3]** 补充 legacy 删除的 git 回滚 runbook（3 行，极低成本，建议顺手加进 SPRINT-PLAN）
- [ ] `Component<P>` 基类的 lifecycle 接口（`onMount/onUnmount`）——当前 sketch 只有 `destroy()`，日后若需要异步数据加载或 IntersectionObserver 挂载会需要完整 lifecycle；本轮先保证 listener 清理，lifecycle 扩展下一轮
- [ ] UIUX-SPEC §5.4 的"从最近失败步骤恢复（`resumeFrom`）"——ML-PIPELINE §4 没有定义 `resumeFrom` 字段的 schema，前端 `[重试]` 按钮目前只调用 cancel 的逆操作，真正的断点续跑需要后端支持，本轮标注为 stub 即可
- [ ] `web/src/` 文件名一致性 lint（ARCH §7 文件树里 `{TopBar,StickyCounts,SseDot}.ts` 多文件共享一个目录但 SPRINT-PLAN 没有规定文件命名 linter，日后可能出现 `Topbar.ts` vs `TopBar.ts` 的大小写 bug）
