# Channel Studio UI 重构 · Sprint Plan

> 版本：v0.2.x（UI 重构 sprint 规划 · planner 真源）
> 作者：Planner Agent
> 读者：architect、tdd-guide、code-reviewer、e2e-runner、ml-pipeline-engineer、PM
> 状态：**本文是 UI 重构的唯一 sprint 排期真源**。PM/UI-UX 两份规格定义"做什么/长什么样"，本文定义"怎么切、什么时候切、验收什么"。

---

## 1. 整体策略

**总工期**：17–22 个工作日，目标 **4 个日历周**（含缓冲日 2–3 天）。按团队现有节奏（M1/M2/M3 止血的数据，每批 1–2 天可验收，一周平均吞吐 3–4 个具名交付）精细切片。

**节奏**：**1 个主力前端 + 1 个测试/QA + 架构师按需评审**。不开并行多线程——工作台重构最怕局部 PR 合不拢。每个 sprint **1–4 天**，单人专注跑完，结束当天出一次对内 demo（录屏 ≤ 3 分钟），验收点完再开下一条。

**Deployment 模型**：**增量切流，不搞大爆炸**。由于是本地 dev-server（localhost:3210），切流手段是**路由级灰度**——新壳子在 `/app/*`（或 `/v2/*`），老 UI 继续服务 `/`、`/schedule`、`/analytics`；每 sprint 结束后在 `/app/` 下能完整走通该 sprint 覆盖的用户流。M2（S3+S4+S5 完成）后做**默认翻转**，`/` 指向新壳，旧路径 301 到 `/legacy/*` 保留 2 周回滚窗口；M3 全部 green 之后删掉 legacy。

**明确表态**：
- 不做彻底重写——复用现有 API 契约（`/api/jobs`、`/api/topics`、`/api/events` SSE、`/api/domains`），只改前端 + tokens。
- 遵照 architect 决策：TS + Vite + nanostores + CSS Variables。
- 不做并行多人开发。
- 不做"功能冻结"——产品 bug 走老 UI 修；本计划只拦 UI 重构本身的范围蔓延。

---

## 2. Sprint 拆分

### S1 · 设计系统地基（2 天 / M）

**目标**：Vite 脚手架 + 按 UIUX-SPEC §1 落盘 `web/src/styles/tokens.css`，交付 5 个最基础组件 + 独立 demo 页。

**工作内容**：
1. 初始化 `web/src/` + Vite 配置（`base: '/app/'`、dev proxy `/api` → 3210、alias 后端共享类型）
2. 按 §1.5 骨架写 `tokens.css`（~80 行），删除旧 `web/tokens.css`（保留 14 天兼容 shim）
3. 实现 `Badge`(4 variant) / `DomainPill`(5 域色 + mono 标签) / `Kbd` / `StatusDot`(7 态) / `Toast`
4. 新增 `public/domain-icons/*.svg` 5 个单色图标
5. `web/src/_demo/components.html` 离线组件库 + focus-visible warm outline 验证
6. `ui-server.ts` 加 `/app/*` 静态路由指向 `web/dist/`
7. 写 `web/__tests__/tokens.test.ts` + `DomainPill` snapshot

**依赖**：无。需 architect 决策（TS+Vite+nanostores）落定。

**验收**：
- [ ] `/app/_demo/components.html` 渲染所有组件变体，focus-visible warm 2px
- [ ] `npx vitest run web/__tests__` 全绿
- [ ] axe 0 critical
- [ ] 老 `/` `/schedule` 不受影响

**风险**：老页面可能依赖被删除的 token。**缓解**：grep 旧 token 清单，写 14 天 compat shim。

---

### S2 · 主 Kanban 重写（3 天 / L）

**目标**：基于 S1，实现 `/app/`（新壳主 Kanban）。跑通 Compose → 卡片 → 列计数 → 域切换全主流程，**不含抽屉**（S3）。

**工作内容**：
1. `web/src/main.ts`（router + SSE bootstrap + nanostores）
2. `ColumnHeader`（含域小计 Pill 分解）、`KanCard`（3px 状态 bar + 域 Pill + 标题 2 行夹断 + mono 元信息）
3. `Compose`：域选择器嵌左、一句话输入中、一键生成、`⚙ 高级选项` 下拉、`✨ AI 建议`（按 `capabilities.aiTopicSuggestion` 条件渲染）
4. 接 `/api/topics` + `/api/jobs` + `/api/schedule` 渲染 5 列
5. 接 SSE `/api/events`，`job.log` / `stats` 增量刷新，**不再整页 reload**
6. 顶栏 sticky 计数条：`热点 N · 在途 N · 待审 N · 排期 N · 异常 N`（mono）
7. 列表键盘：`↑↓ j k` 列内焦点、`←→ h l` 跨列、`Enter` 记录选中、`Esc` 清焦点
8. Playwright `web/__tests__/kanban.spec.ts`：切域 3 次断言计数刷新 + 域 Pill 变色

**依赖**：S1。

**验收**：
- [ ] `/app/` 首屏 < 1.5s 完成 5 列渲染
- [ ] 切域 3 次计数和域 Pill 分布正确
- [ ] SSE 推新 topic → 卡片立即出现，无需刷新
- [ ] 键盘 ↑↓ 移焦点、Enter 打印"将打开抽屉"
- [ ] tsc 0 error

**风险**：域切换并发请求易 waterfall。**缓解**：`Promise.all` + loading skeleton。

---

### S3 · 审核 SplitDrawer（4 天 / L）

**目标**：最复杂界面。SplitDrawer 720px + 合规 diff inline + 4 tab（资产/合规/trace/发布 stub）+ 键盘 `A/R/J/K/1-4`。

**工作内容**：
1. `SplitDrawer` 通用组件（左 360 / 右 360，hash 同步 `#drawer=entry/<id>&tab=<name>`）
2. `ComplianceLine` 4 variant + inline diff（strikethrough + warn underline + 胶囊替换）
3. 4 个 tab：
   - **资产**：缩略图 44×78 + 文件名 + TTS 时长 mono
   - **合规**：聚合 `ComplianceDelta[]`（ml-pipeline 契约），每条 `ComplianceLine`
   - **trace**：摘要 + 12 个关键 agent 事件
   - **发布**：stub + "待 S4 接入"
4. 抽屉头：域 Pill + id + 标题 + 状态徽标 + "AI 已自动修复 N 项"
5. 键盘：`J/K` 场景、`Tab/⇧Tab` 右 tab 循环、`1-4` 直跳、`A/R` + Cmd 二次确认、`Esc` 关
6. 从 S2 的 `Enter` 唤起 + URL hash + 浏览器后退关抽屉
7. `web/__tests__/drawer.spec.ts`（Playwright）

**依赖**：S2；S3 启动前 1 天做"ComplianceDelta 后端聚合"spike。

**验收**：
- [ ] Kanban 点 ready 卡 → 抽屉 180ms 滑入，URL 出现 hash
- [ ] soften 场景：原文 strikethrough + 改写 warn underline
- [ ] block 级别整段替换为红色胶囊
- [ ] `J/K` 左列场景间跳、`1-4` 右 tab 直跳
- [ ] `A` 二次确认 → approve API → ready → scheduled 实时反映
- [ ] 浏览器后退仅关抽屉

**风险**：`draft.domainCompliance` 可能没备齐 before/after。**缓解**：S3 前 spike + 按 ml-pipeline §3 聚合函数签名推动后端加层。

---

### S4 · /schedule 重写 + 发布 tab 吸收（3 天 / L）

**目标**：废弃独立发布中心，`publish.js` 逻辑迁入 SplitDrawer 发布 tab；`/schedule` 改单列表 + 时间线切换。

**工作内容**：
1. `/app/schedule`：顶栏复用 + 主体 `Tab` 切换"列表/时间线"
2. 列表模式用 `List<T>` + `ListItem`；时间线按天分组窄行
3. `PublishTab`：读物料包、登录态展示、立即发布、中止、错误摘要——按 entry 状态渲染不同子视图（scheduled / publishing / failed）
4. `OverviewTab`：计划时间、状态跃迁时间线 mini 5 点、run_id / bundle_dir 只读
5. `TimelineTab`：读 `schedule_state_log`，mono 渲染每行
6. 老 `/publish` → 301 到 `/app/schedule#drawer=entry/<id>&tab=publish`
7. e2e：Kanban → entry → 发布 tab → 模拟发布 → scheduled → publishing → published

**依赖**：S3。

**验收**：
- [ ] 列表与时间线切换无闪屏
- [ ] 点 scheduled 行抽屉开发布 tab
- [ ] 物料包路径、登录态、立即发布按钮与老 publish 页行为一致
- [ ] `/publish` 301 跳转正确
- [ ] 时间线 mono 字体对齐

**风险**：publish 流涉及 WeChat 登录态 + 半自动多步。**缓解**：tab 内部复用老 publish.js 请求函数，只重组 UI。

---

### S5 · AI 骨架 + SSE 前端封装（2 天 / M）

**目标**：PM §7 的五步骨架从黑盒变白盒；前端 SSE 消费封装 `useJobProgress(runId)`。

**工作内容**：
1. `ProgressSkeleton` 组件（◐—◑—◇—▣—▶ 5 节点，4 状态，UIUX-SPEC §5.1）
2. `useJobProgress(runId)` 薄状态机（按 ml-pipeline §2 映射表）
3. Kanban 生成管线列的 `generating` 卡顶部嵌 28px 骨架条
4. 抽屉头下嵌入完整骨架（仅进行中 entry）
5. 每步节点右侧渲染 `lastEventLabel`（"正在评分 Hook 变体 3/5…"），mono dim
6. 中止按钮（creative/script 可见）调 `/api/jobs/:id/cancel`；fail 后按钮变"重试"
7. 压测：10 并发 job，rAF 采样 > 50fps
8. `web/__tests__/job-progress.spec.ts`：mock SSE 序列断言收敛 + fail 分支

**依赖**：S2（卡片结构）+ S3（抽屉容器）+ ml-pipeline 契约（§1-§2）。

**验收**：
- [ ] Kanban 生成管线卡骨架实时推进
- [ ] 步骤切换 120ms 淡入，无弹跳
- [ ] fail 步节点变 danger，错误可展开
- [ ] 中止按钮 creative/script 生效，assets 后灰化
- [ ] 单测覆盖正常 + fail 分支

**风险**：SSE 事件乱序或丢包。**缓解**：`useJobProgress` 维护"已抵达最高步序号"，单调推进，禁止倒退。

---

### S6 · ⌘-K 命令面板 + 全局键盘（2 天 / M）

**目标**：`CommandMenu` 落地 + 全局键位完整布线（UIUX-SPEC §6 全表）。

**工作内容**：
1. `CommandMenu`：顶部 40px 输入 + 下方 ≤8 行 + 底部 Kbd 条；fuzzy 搜索（简单子串匹配，不引库）
2. 4 组命令：跳转 / 切换 / 执行 / 设置，每组 4–8 条
3. 全局 `keydown` `web/src/lib/hotkey.ts`：`⌘-K`、`⌘-/`、`⌘-1-4`、`⌘-⇧-D`、vim `g d/s/a`（800ms 超时状态机）、`?`、`Esc`
4. 输入态保护：input/textarea focus 时全局键盘禁用（`⌘-Enter` / `⌘-I` / `⌘-⇧-O` 除外）
5. `⌘-/` 打开快捷键帮助 overlay
6. e2e 测 10 个关键键位

**依赖**：S1（Kbd）+ S2 + S4。S5 先合入。

**验收**：
- [ ] ⌘-K 任何页面 0.3s 内弹出
- [ ] "家常"模糊匹配到"切到 family-cooking"
- [ ] ⌘-1/2/3/4 跳 4 页无延迟
- [ ] `g d` 600ms 内跳总览，800ms 后 d 失效
- [ ] ⌘-/ overlay 显示全键位 + Kbd 视觉正确

**风险**：vim 序列与浏览器原生快捷键冲突。**缓解**：只在 app 容器 focus 时生效，`preventDefault()`。

---

### S7 · /analytics 降级 + __all__ 只读 + 收尾打磨（2 天 / M）

**目标**：剩余小界面 + 3 条自选增强 + 整体回归。

**工作内容**：
1. `/app/analytics`：senior-life 进原页面（套新 tokens）；其他域渲降级卡
2. `__all__` 只读三件套：顶栏灰环 Pill + 42px 顶贴条 + 可变按钮从 DOM 移除
3. 自选增强：密度切换 comfortable/compact（localStorage）、Pinned filters（列头右端 hash 同步）、Hover peek（600ms delay，reduced-motion 禁用）
4. `/app/editor` 仅套新 tokens
5. 老路由 301 全配置
6. 全站回归：tsc + vitest + Playwright + axe + Lighthouse ≥ 85
7. 录 3 分钟用户迁移视频
8. 14 天后删 tokens 兼容别名

**依赖**：S2–S6 全完成。

**验收**：
- [ ] family-cooking 进 /analytics 显示降级卡
- [ ] `__all__` 整页明显"只读"，零可变按钮
- [ ] 密度切换即时生效 + localStorage
- [ ] Pinned filter 过滤 URL 可分享
- [ ] 回归全绿，Lighthouse perf ≥ 85

**风险**：回归发现的小 bug 导致范围蔓延。**缓解**：只修 CRITICAL/HIGH，其余入 backlog。

---

## 3. 依赖图

```
S1 设计系统地基
├─→ S2 主 Kanban 重写
│    │
│    ├─→ S3 审核 SplitDrawer
│    │    │
│    │    ├─→ S4 /schedule 重写 + 发布 tab 吸收
│    │    │    └─→ S7 收尾
│    │    │
│    │    └─→ S5 AI 骨架 + SSE
│    │         └─→ S7
│    │
│    └─→ S6 ⌘-K + 全局键盘
│         └─→ S7
│
└─→ (没有 S1 所有后续都跑不了)
```

**并行可能性**：S5 / S6 无强依赖可并行，但本计划假设单人串行（S5→S6）。S3→S4 强串行（publish 吸收）。S7 必须最后。

---

## 4. 里程碑

### M1 · "能用的新壳"（S1+S2，5 天）

**交付物**：tokens + 组件库 demo + /app/ Kanban + 5 个域 SVG + 单元/组件测试

**Demo 脚本**：
1. 打开 `/app/` → 5 列新设计、sticky 计数 mono 跳动、域选择器 Pill 色点
2. 切到 family-cooking → 所有卡片 Pill 从暖赭变草绿，列小计重算；SSE 不断线
3. Compose 输入"番茄牛腩面做法"回车 → 新 job 出现生成管线列，info 蓝 bar

### M2 · "核心工作流完成"（S3+S4+S5，9 天）

**交付物**：SplitDrawer + 4 tab、审核 A/R/J/K、/schedule 重写 + publish 吸收、五步骨架 + SSE、默认路由翻转

**Demo 脚本**：
1. Kanban 点 ready 卡 → SplitDrawer 滑入 → 场景 diff 清晰 → `A` 二次确认通过 → ready → scheduled 实时
2. /schedule 点 scheduled 行 → 抽屉发布 tab → 物料包 + 登录态 + 立即发布 → 状态机推进 3/7 → 4/7 → …
3. 同时 3 个 job → 独立五步骨架 → 一条 fail → 失败步红色展开错误

### M3 · "全键盘专业工具"（S6+S7，4 天）

**交付物**：⌘-K + 键盘全表、/analytics 降级、__all__ 只读、3 自选增强、老路由 301、legacy 移除

**Demo 脚本**：
1. ⌘-K 输"番茄" → 匹配 entry → Enter 直达抽屉（无鼠标）
2. 切 `__all__` → 顶贴条 + 所有"一键/立即发布"消失 DOM → 切回即可编辑
3. 密度切换 compact → 每列卡片从 8 变 12 / 屏 → 刷新仍 compact

---

## 5. 关键风险与缓解

1. **SSE 高峰期前端掉帧**（S5 核心）——10 并发 job，30+ 事件/秒。**缓解**：`useJobProgress` 按 runId 分组 + 16ms 批量合并 + rAF DOM 更新；S5 验收加 10 并发压测阈值 ≥ 50fps。
2. **域切换数据不同步**（S2 隐患）。**缓解**：`cs:domain-change` 一等公民事件，所有订阅组件 handler 统一更新；e2e 多域往返 3 次断言同步。
3. **schedule 重写破坏肌肉记忆**（S4 运营风险）。**缓解**：M2 发布前录 3 分钟迁移视频；/publish 301 时 banner 提示"已并入排期抽屉，P 快捷键直达"。
4. **组件 API 契约与后端脱节**（S3 最大隐患）——`draft.domainCompliance` 可能缺 before/after。**缓解**：S3 起步前 1 天 API 契约 spike，不足处 architect 挂单 backend 在 S3 期间增补。
5. **S6 vim 序列与浏览器冲突**——`g d`、`/`、`Esc` 各有边界。**缓解**：spec 写详尽表格 + e2e 覆盖 10 关键键位 + 只在 app 容器 focus 监听。

---

## 6. 团队分工建议

**主力前端（FE）**：1 人，S1–S7 全串行，唯一 PR 作者。熟 TS + DOM/CSS/SSE，不要求 React 经验。

**测试/QA**：1 人，sprint 中后期介入。S1/S2 组件 snapshot + e2e 脚手架；S3/S4 审核和发布 e2e；S5 `useJobProgress` 单测 + 压测；S6 键盘 e2e；S7 全站回归 + Lighthouse + axe。

**架构师**：每 sprint 启动前 1h 预审 + 合入前 PR review（只 CRITICAL/HIGH）。S3 前 API 契约 spike 亲自下场。

**PM / UI-UX**：每 sprint 结束观摩 demo；backlog 小改请求裁定（默认不纳入）。

---

## 7. Definition of Done（所有 sprint 通用）

- [ ] `npx tsc --noEmit` 0 error
- [ ] `npx vitest run` 全绿，新代码覆盖率 ≥ 80%
- [ ] 新组件有 snapshot/交互测试；每个键盘快捷键至少 1 条 e2e 断言
- [ ] 无 regression：老 `/`、`/schedule`、`/analytics`、`/editor` 在同 server 下不崩溃（M3 才下线）
- [ ] PR 描述引用 PM / UI-UX 相关条目号
- [ ] 仅消费 tokens，0 内联颜色/字号/间距（grep 自检）
- [ ] 所有交互元素 `:focus-visible` 2px warm outline
- [ ] 无 emoji 出现在产品 UI（测试/demo 页除外）
- [ ] 无 curly quote 混入代码/HTML（grep 自检）
- [ ] sprint 3 分钟 demo 视频归档 `docs/_demo/`
- [ ] PR 描述含测试计划 + 变更截图 + 风险缓解说明

---

（文档完）
