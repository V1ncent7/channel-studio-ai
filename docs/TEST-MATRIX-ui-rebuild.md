# Channel Studio UI 重构 · 分层测试策略矩阵

> 版本：v0.1（UI 重构配套文档）
> 作者：TDD Strategy Agent
> 读者：tdd-guide、e2e-runner、code-reviewer、planner、architect
> 基准：PRODUCT-SPEC-channel-studio.md · UIUX-SPEC-channel-studio.md · 现有 vitest 测试风格（26 个测试文件，206 个用例，通过率 100%）
> 日期：2026-04-23

---

## 1. 测试金字塔定义

本次 UI 重构的测试金字塔从底到顶三层，覆盖目标合计 **75%（整体行覆盖率）**。

### 底层：单元测试（目标占比 60%，行覆盖率 >= 90%）

测试对象是**纯逻辑函数、utility、store reducer、SSE 事件→状态映射函数**。这些模块全部不依赖 DOM，可以在 Node.js 进程内毫秒级验证。对应所有新增的 `web/src/lib/*.ts` 和 `web/src/store/*.ts`。

**选型：vitest（已在用）**。项目已有 `"test": "vitest run"` 脚本，测试风格是 `describe/it/expect`，无须引入新工具。新增模块在 `web/src/lib/__tests__/` 和 `web/src/store/__tests__/` 下各建同名 `.test.ts` 文件。覆盖率开启方式：`vitest run --coverage`（需安装 `@vitest/coverage-v8`，一条命令）。

**安装/配置命令**：

```bash
npm install -D @vitest/coverage-v8
# vitest.config.ts 内增加：
# coverage: { provider: 'v8', thresholds: { lines: 80, branches: 80, functions: 80 } }
```

### 中层：组件测试（目标占比 30%，行覆盖率 >= 70%）

测试对象是 **UI/UX 规格第 3 章列出的 15 个组件**，每个组件独立挂载，验证渲染输出、用户交互响应、以及键盘行为。使用 jsdom 环境 + `@testing-library/dom`（或 `@testing-library/react` 若迁移到 React）进行测试，不需要真实浏览器。

**选型：vitest + jsdom + @testing-library/dom**。与底层共用同一个 `vitest.config.ts`，只需把环境设置为 `jsdom`。

**安装命令**：

```bash
npm install -D @testing-library/dom @testing-library/user-event jsdom
# vitest.config.ts 中对 web/src/components/**/*.test.ts 设 environment: 'jsdom'
```

### 顶层：E2E 测试（目标占比 10%，6-10 条关键流程全绿）

测试对象是**跨组件的完整用户行为链路**。项目已在 `dependencies` 中安装 `playwright@^1.59.1`，但当前未见任何 `.spec.ts` 或 `playwright.config.ts`。本次重构需**新增 E2E 层配置**，不引入新包。

**安装配置命令**：

```bash
npx playwright install chromium  # 仅安装 chromium（工作台无需多浏览器）
# 新建 playwright.config.ts：
# baseURL: 'http://localhost:3210'
# timeout: 30000
# workers: 1（避免 SQLite 锁冲突）
# testDir: 'e2e/'
```

E2E 测试不打真实 LLM 接口——全部使用 **MSW（Mock Service Worker）或直接在 `ui-server.ts` 增加 `TEST_MODE=true` 分支注入 fixture 数据**，确保 SSE 流、job 状态跃迁可以在离线环境下完整复现。

---

## 2. 单元测试矩阵

下表列出本轮 UI 重构新增的 **16 个必须单元测试模块**，按依赖顺序从低到高排列。每个模块的测试文件放在被测文件同级的 `__tests__/` 目录下。

| # | 模块名 / 目标路径 | 测试数量 | 关键场景（2-3 个） | 覆盖率目标 |
|---|---|---|---|---|
| U01 | `web/src/lib/sse-client.ts` | 7 | ① `open` 事件触发后 `status` 变为 `'connected'`；② 连接断开后 5 秒自动重连，重连前清理旧 `EventSource`；③ `subscribe(eventName, cb)` 仅触发对应 named event 的回调，不触发其他 named event | >= 92% |
| U02 | `web/src/lib/job-progress-mapper.ts` | 9 | ① 收到 `agent.start` 后返回 `{step:'creative', status:'active'}`；② 收到 `agent.converged` 后返回 `script.done + compliance.active` 两条记录；③ 收到 `llm.json.repair.failed` 后当前 active 步骤变为 `fail`，不影响已 done 步骤；④ 乱序事件（先 `plan.completed` 再 `agent.brief`）不导致步骤倒退 | >= 95% |
| U03 | `web/src/lib/compliance-delta.ts` | 8 | ① `block` 类型优先级高于 `warn`，合并后不丢失 block；② 同一段文本命中两条 soften 规则时只保留一条（去重）；③ `drift` 类型不影响 block/soften/warn 的计数；④ 传入空数组返回空结果（不抛出） | >= 90% |
| U04 | `web/src/lib/url-hash.ts` | 10 | ① `encode({drawer:'entry', id:'abc123'})` 产出 `#drawer=entry/abc123`；② `decode('#drawer=entry/abc123&tab=publish')` 产出 `{drawer:'entry', id:'abc123', tab:'publish'}`；③ 特殊字符（中文 id）UTF-8 编码后可往返（encode→decode 等值）；④ 未知字段被 decode 后安全忽略（不抛出）；⑤ `tab` 不在白名单内时 decode 返回 `tab: undefined` | >= 95% |
| U05 | `web/src/lib/keyboard.ts` | 12 | ① `g d` 序列在 800ms 内触发 `navigate('/')` 回调；② `g d` 序列超过 800ms 不触发（第一个 `g` 被丢弃）；③ input 聚焦时全局键位不生效；④ `⌘-K` 在 mac 与 `Ctrl-K` 在非 mac 均触发 commandMenu；⑤ `Esc` 在 drawer open 时触发关闭，不在 drawer closed 时冒泡到全局 | >= 95% |
| U06 | `web/src/store/domain-store.ts` | 8 | ① `setDomain('family-cooking')` 后 `getDomain()` 返回 `'family-cooking'`；② `setDomain(null)` 回落到 `'senior-life'`；③ `setDomain('__all__')` 触发 `isReadOnly` 为 `true`；④ 切换域后 `capabilities` 随之更新（`aiTopicSuggestion` 按域布尔值正确）；⑤ `localStorage` 写入格式与键名固定（`cs:domain`），不受 undefined 污染 | >= 90% |
| U07 | `web/src/store/job-store.ts` | 7 | ① `upsertJob(job)` 使用 id 作为 key 做幂等更新；② `getJobsByStatus('generating')` 仅返回对应状态 jobs；③ 同一 runId 重复推送 SSE 快照不产生重复条目；④ `clearTerminated()` 仅删除 `published` 和 `cancelled` 两种状态的记录，其余不变 | >= 92% |
| U08 | `web/src/store/drawer-store.ts` | 6 | ① `open({entryId:'abc123', tab:'compliance'})` 后 `isOpen` 为 true 且 hash 同步更新；② 连续两次 `open` 不同 entryId 时 hash 仅包含最新；③ `close()` 后 `isOpen` 为 false，hash 清空 drawer 段；④ 从外部变更 hash 时 store 同步响应（双向绑定） | >= 90% |
| U09 | `web/src/lib/fuzzy-filter.ts` | 6 | ① 精确前缀匹配排在模糊匹配之前；② 空 query 返回全部 items；③ 匹配不区分大小写；④ 特殊字符（方括号、斜线）不导致正则报错；⑤ 10000 条记录模糊搜索耗时 < 50ms（性能回归） | >= 90% |
| U10 | `web/src/lib/sse-backpressure.ts` | 5 | ① 队列超过 100 事件时丢弃最旧的事件，不阻塞新事件入队；② 消费者处理完一批后队列长度正确递减；③ 并发推送 200 条事件后，队列长度不超过上限（压力测试） | >= 88% |
| U11 | `web/src/lib/domain-capability.ts` | 7 | ① `senior-life` 返回 `aiTopicSuggestion:true, redoFromData:true, hasAnalyticsDashboard:true`；② `family-cooking` 返回 `aiTopicSuggestion:false, hasAnalyticsDashboard:false`；③ `__all__` 伪域返回全部 capability 为 `false`；④ 未知 domainId 不抛出，回落 `senior-life` capabilities | >= 92% |
| U12 | `web/src/lib/compliance-diff-builder.ts` | 8 | ① `block` 类型生成"已被合规拦截"胶囊占位标记，不保留原文；② `soften` 类型生成 before/after diff 行，before 用 `del` 节点，after 用 `ins` 节点；③ `warn` 类型原文保留，追加 `ComplianceLine` 描述行；④ `drift` 类型追加灰色斜体提示，不产生 del/ins 节点；⑤ 多个同段命中时按优先级（block > soften > warn > drift）取最高级呈现 | >= 92% |
| U13 | `web/src/lib/state-color.ts` | 5 | ① `getStatusBarColor('failed')` 返回 `var(--status-danger)`；② `getStatusBarColor('generating')` 返回 `var(--status-info)`；③ `getStatusBarColor('scheduled')` 返回 `var(--accent-warm)`；④ 未知状态不抛出，返回 `var(--status-neutral)` | >= 95% |
| U14 | `web/src/lib/column-counter.ts` | 5 | ① 5 列计数从 entries 数组正确汇总；② `byDomain` 分组与总数一致；③ 空 entries 数组返回全零计数对象，不产生 undefined；④ 同域多状态条目各算各列（不跨列合并） | >= 95% |
| U15 | `web/src/lib/toast-queue.ts` | 5 | ① 推入 toast 后 4000ms 自动弹出（使用 fake timer）；② 同时存在 3 条 toast 时只显示最新 3 条；③ `dismiss(id)` 立即移除指定 id；④ action 回调调用后 toast 自动消失 | >= 90% |
| U16 | `web/src/lib/read-only-guard.ts` | 4 | ① `__all__` 域时 `isReadOnly()` 为 true；② 任意具名域 `isReadOnly()` 为 false；③ `assertWritable()` 在只读模式下抛出可读异常消息；④ 非 DOM 环境（SSR 场景）不因缺少 window 而崩溃 | >= 95% |

**合计：16 个模块，116 个单元测试用例**。

---

## 3. 组件测试矩阵

以下覆盖 UI/UX 规格第 3 章 15 个组件中的 **12 个高优先级组件**（其余 3 个仅被动展示，单元测试已覆盖其全部逻辑）。每个组件测试文件放在 `web/src/components/<name>/__tests__/<name>.test.ts`。

| 组件 | 测试文件 | 测试场景（3-5 条） | 关键断言 |
|---|---|---|---|
| `List<T>` + `ListItem` | `__tests__/list.test.ts` | ① `↓` 键移动焦点到下一项；② `↑` 在首项时不越界（停留首项）；③ `Enter` 触发 `onActivate(id)` 回调；④ `Esc` 触发失焦事件；⑤ 空数组时渲染 empty state 插槽，不崩溃 | `expect(onActivate).toHaveBeenCalledWith('item-2')`；`expect(getByRole('listitem')).toHaveLength(0)` |
| `KanCard` | `__tests__/kan-card.test.ts` | ① `failed` 状态时左侧 3px bar 颜色为 `--status-danger`；② `retry > 0` 时渲染重试次数（mono 字体 class）；③ `domain='family-cooking'` 时域 Pill 颜色 class 为 `domain-family-cooking`；④ `generating` 状态时渲染 28px 骨架条区域；⑤ `__all__` 只读模式下不渲染操作按钮 DOM 节点 | `expect(barEl.style.getPropertyValue('--bar-color')).toBe('var(--status-danger)')`；`expect(queryByRole('button')).toBeNull()` |
| `ColumnHeader` | `__tests__/column-header.test.ts` | ① `total=7` 时用 mono 字体渲染数字 "7"；② `byDomain` 包含 3 个域时渲染 3 个域 Pill；③ `byDomain` 为空时不渲染域 Pill 区域；④ actions 插槽渲染到右端 | `expect(monoEl.textContent).toBe('7')`；`expect(queryAllByTestId('domain-pill')).toHaveLength(3)` |
| `SplitDrawer` | `__tests__/split-drawer.test.ts` | ① `Esc` 键触发 `onClose` 回调；② `Tab` 从左栏内最后一个元素跳到右栏 tab 栏；③ `1`-`4` 数字键直接激活对应 tab index；④ `leftSlot` 内容渲染在左侧容器；⑤ `activeTab` 变化时右侧 tab 内容随之切换 | `expect(onClose).toHaveBeenCalledOnce()`；`expect(getByRole('tabpanel')).toHaveTextContent('合规')` |
| `CommandMenu` | `__tests__/command-menu.test.ts` | ① `open=true` 时渲染输入框且自动聚焦；② 输入 "senior" 后列表过滤只显示含该词的命令；③ `↑↓` 改变高亮项；④ `Enter` 执行高亮命令的 `action()`；⑤ `Esc` 触发 `onClose`；⑥ 空 query 显示"最近"分组 | `expect(onClose).toHaveBeenCalledOnce()`；`expect(getByRole('option', {name:/senior/i})).toBeInTheDocument()` |
| `ComplianceLine` | `__tests__/compliance-line.test.ts` | ① `variant='block'` 时渲染实色红色 danger 样式；② `variant='soften'` 时渲染 before（strikethrough）和 after（warn underline）两段；③ `variant='warn'` 时渲染 warn 徽标且无 del/ins 节点；④ `variant='drift'` 时渲染 `text-dim` 斜体，无 warn 色 | `expect(el).toHaveClass('compliance-block')`；`expect(queryByRole('deletion')).toBeNull()` |
| `ProgressSkeleton` | `__tests__/progress-skeleton.test.ts` | ① `active='script'` 时 script 节点 pulse 动画 class 存在，其他节点不存在；② `states.compliance='fail'` 时合规节点渲染 danger 色；③ `states.render='done'` 时渲染耗时文本（`finishedAt - startedAt` ms）；④ 全部 5 节点 `idle` 时无 pulse 类 | `expect(scriptNode).toHaveClass('step-active')`；`expect(complianceNode).toHaveClass('step-fail')` |
| `DomainPill` | `__tests__/domain-pill.test.ts` | ① 5 个合法 domainId 各自渲染对应色点（通过 CSS var class 验证）；② 始终携带文本（不仅是色点）；③ `size='xs'` 和 `size='sm'` 渲染不同 class；④ 非法 domainId 回落渲染 neutral 色，不崩溃 | `expect(el).toHaveClass('domain-pill-family-cooking')`；`expect(el.textContent).not.toBe('')` |
| `DomainSelector` | `__tests__/domain-selector.test.ts` | ① `⌘-⇧-D` 触发展开下拉；② 下拉内列出 5 域 + `__all__` 共 6 项；③ `↑↓` 移动焦点，`Enter` 触发 `onChange(domainId)`；④ 选中 `__all__` 时文本改为"全部垂类（只读监控）"且色点变灰环；⑤ 选中 `senior-life` 后 Pill 文本含"16 选题" | `expect(onChange).toHaveBeenCalledWith('family-cooking')` |
| `Badge` | `__tests__/badge.test.ts` | ① `variant='danger'` 渲染实色红，无空心；② `variant='warn'` 渲染 warn 色；③ `dot=true` 时渲染 8px 圆点；④ 4 种 variant 互不共享 class 前缀（不串色） | `expect(el).toHaveClass('badge-danger')`；`expect(dotEl).toHaveStyle({width:'8px'})` |
| `Toast` | `__tests__/toast.test.ts` | ① 4000ms 后自动从 DOM 中移除（vitest fake timer）；② `actionLabel` 渲染时，点击 action 触发 `onAction` 并提前消失；③ 同时 3 条 toast 只显示 3 条，第 4 条替换最旧；④ toast 容器位于右下角（`position: fixed` + `right/bottom` CSS var）| `expect(toast).not.toBeInTheDocument()` after `vi.runAllTimers()` |
| `ReadOnlyOverlay` | `__tests__/read-only-overlay.test.ts` | ① 渲染顶贴条，文本含"只读监控模式"；② 顶贴条背景色使用 `--status-neutral-bg` token；③ 贴条内无任何可交互 button/input；④ compose 输入框 placeholder 变为"只读监控模式下不可生成" | `expect(getByText(/只读监控模式/)).toBeInTheDocument()`；`expect(queryByRole('button')).toBeNull()` |

**合计：12 个组件，53 个组件测试场景**。

---

## 4. E2E 矩阵

### 环境策略

E2E 测试使用**独立测试服务器（`TEST_MODE=true`）+ fixture SSE 注入**方案，不打真实 LLM 接口：

1. 启动 `ui-server.ts` 时若 `process.env.TEST_MODE === 'true'`，所有 `/api/jobs/:id/run` 调用改为异步播放预录的 fixture JSONL（位于 `e2e/fixtures/<fixtureName>.jsonl`），SSE 事件按真实间隔缩放为 50ms 模拟。
2. SQLite 数据库使用临时文件（`data/test-schedule.db`），每条 E2E 测试前 `beforeEach` 通过 HTTP `DELETE /api/test/reset` 清库，测试互不污染。
3. Playwright 配置 `baseURL: 'http://localhost:3210'`，`webServer` 字段指向 `TEST_MODE=true npm run ui`，自动启停。

---

**E1 · 主流程：idea 进管线 → 审核通过 → scheduled**

- 前提：数据库空，域选择器已是 `family-cooking`
- 步骤：打开 `/`，在 Compose 输入"番茄牛腩面做法"，点击"一键生成"，等待 `generating` 卡出现，骨架 5 节点依次变 `done`（读取 fixture SSE），之后卡片进入 `ready` 列，按 `Enter` 打开审核抽屉，断言合规 tab 有 1 条 soften 记录，按 `A` 键通过，断言卡片跃迁到 `scheduled` 列，状态圆点颜色为 `accent-warm`
- 关键断言：`expect(scheduledColumn.locator('.kan-card')).toHaveCount(1)`；`expect(approveConfirmed).toBeVisible()` 后 toast 消失
- SSE fixture：`e2e/fixtures/family-cooking-happy-path.jsonl`

**E2 · 域切换完整闭环**

- 步骤：打开 `/`（默认 `senior-life`），断言 AI 建议按钮在 DOM 中，断言 compose placeholder 含"银龄"词汇，切换域选择器到 `family-cooking`，断言 AI 建议按钮**不在 DOM**（`aiTopicSuggestion: false`），断言 compose placeholder 含"家常菜"词汇，断言 Kanban 列头域小计更新（senior-life 条目不出现在 family-cooking 过滤下），切换到 `retirement-life`，断言分析导航入口置灰或隐藏（`hasAnalyticsDashboard: false`）
- 关键断言：`expect(page.locator('#btn-ai-suggest')).toHaveCount(0)`；`expect(composePlaceholder).toContainText('家常菜')`

**E3 · 键盘驱动审核——全程不用鼠标**

- 步骤：预置 2 条 `ready` entry，打开 `/`，按 `Tab` 聚焦到 Kanban 区域，按 `↓↓` 到待审核列第一张卡，按 `Enter` 打开抽屉，按 `J` 跳到第 2 个场景，按 `2` 跳到"合规"tab，读取合规提示，按 `A` approve，断言 toast 出现"审核通过"，按 `Esc` 关抽屉，断言 ready 列卡片减少
- 关键断言：全程 `page.mouse.click` 调用次数为 0；`expect(readyColumn.locator('.kan-card')).toHaveCount(1)` 从 2 变为 1

**E4 · `__all__` 只读模式——可变控件不渲染**

- 步骤：切换域到 `__all__`，断言顶贴条可见且文本含"只读监控模式"，断言 DOM 中不存在 `#btn-generate`、`#btn-ai-suggest`、`#btn-approve`、`#btn-reject`，断言 compose 输入框 placeholder 包含"只读监控"，切换回 `family-cooking`，断言上述按钮重新出现在 DOM
- 关键断言：`expect(page.locator('#btn-generate')).toHaveCount(0)`（`__all__` 态）；`expect(page.locator('#btn-generate')).toHaveCount(1)`（切回后）

**E5 · ⌘-K 命令面板——搜索 + 跳域 + 执行**

- 步骤：按 `Meta+k` 打开命令面板，断言输入框自动聚焦，输入"退休"，断言过滤结果含"切换到退休生活"条目，按 `↓Enter` 执行，断言域选择器变为 `retirement-life`，再按 `Meta+k` 打开，输入"排期"，执行跳转命令，断言 URL 变为 `/schedule`，按 `Esc` 关面板，断言面板不在 DOM
- 关键断言：`expect(page).toHaveURL('/schedule')`；`expect(commandMenu).toHaveCount(0)` 关闭后

**E6 · AI 中止——creative 阶段中止 + cancelled 即时呈现**

- 步骤：触发一个新生成任务（家常菜），等待 SSE `agent.start` 事件使骨架进入 `creative.active`，点击"中止生成"按钮（或走键盘触发 cancel API），断言卡片立即跃迁到 `cancelled` 状态，骨架步骤显示当前步 `fail`，断言 assets 阶段"中止"按钮不在 DOM
- 关键断言：`expect(card.locator('.step-creative')).toHaveClass('step-fail')`；`expect(page.locator('#btn-cancel-assets')).toHaveCount(0)`

**E7 · SSE 断连恢复——错过事件追补**

- 步骤：任务进行中（`script.active` 阶段），通过 `page.route('/api/events', r => r.abort())` 模拟断网，等待 SSE 状态灯变为 `closed`（danger 色），解除 route block，等待 5s 重连，断言 SSE 状态灯回到 `open`（success 色），断言骨架步骤在重连后继续跃迁（不停在断连时的位置）
- 关键断言：`expect(sseDot).toHaveAttribute('data-state','connected')` 重连后；骨架 active 步骤序号 >= 断连时的步骤序号

**E8 · 分析降级空态——非 senior-life 域显示正确提示**

- 步骤：切换到 `family-cooking`，导航到 `/analytics`，断言主内容区渲染降级卡（不渲染图表），文本含"当前域「家常菜」暂无分析数据"，断言"切换到银龄生活"按钮存在，点击按钮，断言域切换为 `senior-life` 且分析图表区域出现
- 关键断言：`expect(page.locator('.analytics-empty-card')).toBeVisible()`；`expect(page.locator('.chart-container')).toHaveCount(0)`（降级态）

---

## 5. 契约测试策略

前后端之间存在三条关键契约，任何一端修改都可能静默导致另一端崩溃。本层测试目的是让**契约变更有编译期/测试期可见的失败点**，而不是等到运行时报错。

### 契约 C1：SSE 事件 → 骨架状态映射

ML 管线（后端 `trace.log()`、`telemetry` 事件）与前端 `job-progress-mapper.ts` 的映射表是契约核心。

**做法**：在 `web/src/lib/__tests__/sse-contract.test.ts` 中引入 `e2e/fixtures/sse-event-schema.ts`，该 schema 文件定义 20 条 SSE 事件类型与其必填字段（与 `src/lib/iterative-plan-agent.ts` 中 `trace.log()` 调用的第一参数严格对应）。测试断言每条 SSE fixture 事件均能通过 Zod schema parse，且 mapper 能无 `undefined` 地处理每一类事件。

**规则**：后端每次新增或修改 `trace.log()` 事件名，必须同步更新 `sse-event-schema.ts`。前端契约测试引用该文件——修改未同步则 `vitest run` 红灯即显。

### 契约 C2：合规 diff 数据结构

后端 `ComplianceReport`（`src/lib/compliance/engine.ts`）的 `results[]` 结构，与前端 `compliance-diff-builder.ts` 的输入接口，必须字段完全对齐（`rule / variant / before / after`）。

**做法**：在 `web/src/lib/__tests__/compliance-contract.test.ts` 中导入后端类型（单仓库条件下直接 `import type { ComplianceReport } from '../../../../src/lib/compliance/engine'`），断言前端 builder 的输入 interface 是后端 `ComplianceReport` 的子集（TypeScript 结构兼容性），并对 3 个 fixture 样本（block / soften / warn 各一）做端到端 snapshot 断言。

### 契约 C3：URL Hash 双向编解码

前端 `url-hash.ts` 定义的 hash 方案是 `#drawer=entry/<id>&tab=<tabName>` 格式，若后端返回的 `entryId` 含特殊字符（斜线、冒号）则 decode 必须无歧义。

**做法**：在 `url-hash.test.ts`（已列于 U04）中加入**后端 id 生成策略 fixture**——取 `data/schedule.db` 实际 entry id 样本（UUID v4 格式），确认 encode→decode 往返不损失信息。

**契约测试总执行命令**：这三组契约测试与普通单元测试放在同一 `vitest run` 中，无独立命令，但文件名以 `-contract.test.ts` 结尾便于过滤追踪。

---

## 6. CI 集成与 DoD

### GitHub Actions Job 矩阵

```yaml
jobs:
  unit:
    name: Unit + Component Tests
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: '20' }
      - run: npm ci
      - run: npx vitest run --coverage
      - uses: codecov/codecov-action@v4
    # 覆盖率不达标：阻塞 merge

  e2e:
    name: E2E Tests (Playwright)
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: '20' }
      - run: npm ci
      - run: npx playwright install chromium --with-deps
      - run: TEST_MODE=true npx playwright test
    # E2E 红灯：阻塞 merge

  type-check:
    name: TypeScript Type Check
    runs-on: ubuntu-latest
    steps:
      - run: npx tsc --noEmit
    # 类型错误：阻塞 merge

  lighthouse:
    name: Lighthouse Performance
    runs-on: ubuntu-latest
    needs: [unit]
    steps:
      - run: TEST_MODE=true npm run ui &
      - run: npx lhci autorun
    # TTI > 3s 或 Speed Index > 4s：发 warn（本轮不阻断 merge，下轮加严）
```

### 覆盖率下限

| 测试层 | 覆盖率类型 | 硬阈值 | 说明 |
|---|---|---|---|
| 单元测试（`web/src/lib/*`） | 行覆盖率 | >= 80% | vitest coverage 强制检查，低于阈值 CI 失败 |
| 组件测试（`web/src/components/*`） | 行覆盖率 | >= 70% | 同上 |
| 整体（unit + component 合并） | 行覆盖率 | >= 75% | 整体合并报告 |
| 分支覆盖率（全局） | branch | >= 80% | 合规四级分支、capabilities 分支等必须覆盖 |

### Lighthouse 性能阈值

| 指标 | 阈值 | 说明 |
|---|---|---|
| LCP | < 2.5s | Kanban 首屏列表内容加载 |
| TTI | < 3.0s | 可交互时间（含 SSE 连接建立） |
| Speed Index | < 4.0s | 视觉稳定时间 |
| CLS | < 0.1 | Kanban 卡片渲染不产生布局偏移 |

### Sprint Definition of Done（DoD）

每个 sprint 结束条件，**必须全部满足才算 Done**：

1. `npx tsc --noEmit` 零错误
2. `npx vitest run --coverage` 全绿，覆盖率达标
3. 当前 sprint 新增的每个组件至少有独立组件测试文件（文件存在且 CI 运行到它）
4. 当前 sprint 修改的每条 SSE 映射规则有对应的单元测试用例
5. E2E suite 全绿（允许新增 E2E 用例，不允许已有 E2E 变红）
6. Lighthouse CI 无新增 Critical 回归（相比上一 sprint 结果）
7. 契约测试文件（`-contract.test.ts`）与后端同步更新（PR description 必须注明是否有契约变更）

### 阻塞规则汇总

| 触发条件 | 处置方式 |
|---|---|
| 单元/组件测试红灯 | **阻塞 merge** |
| E2E 任一测试红灯 | **阻塞 merge** |
| 覆盖率低于阈值 | **阻塞 merge** |
| TypeScript 类型错误 | **阻塞 merge** |
| 契约测试红灯 | **阻塞 merge** |
| Lighthouse 性能下降（新增） | 本轮发 warn，下轮加为阻塞 |

---

## 附录：测试数量汇总

| 层次 | 模块/组件数 | 用例数 | 覆盖率目标 |
|---|---|---|---|
| 单元测试（U01-U16） | 16 个模块 | 116 个用例 | >= 90%（单模块） |
| 组件测试（12 组件） | 12 个组件 | 53 个场景 | >= 70%（组件行） |
| 契约测试（C1-C3） | 3 条契约 | 约 20 个 fixture 断言 | N/A（契约通过即可） |
| E2E（E1-E8） | 8 条流程 | 8 个 spec | 全绿 |
| **合计** | **—** | **~197 个测试** | **整体 >= 75%** |

> 现有 206 个后端单元/集成测试（`npx vitest run` 通过）继续维持，不计入本 UI 重构矩阵的覆盖率统计，但同样是 CI 阻塞项。

（文档完）
