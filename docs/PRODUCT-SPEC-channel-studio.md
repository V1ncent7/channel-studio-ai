# Channel Studio 产品规格书（UI 重构 · PM 真源）

> 版本：v0.2.x（Channel Studio 多垂类工作台）
> 作者：PMAgent
> 读者：UI/UXAgent、architect、planner、ml-pipeline-engineer、tdd-guide、e2e-runner、code-reviewer
> 状态：**这是本轮 UI 重构的唯一产品真源**。下游所有决策以本文档为准，歧义以此处立场为终点。

---

## 1. 产品定位

**Channel Studio 是一套面向微信视频号内容运营者的"多垂类短视频流水线工作台"**。它不是一个给普通用户消费视频的 App，也不是一个"一键傻瓜生成"的玩具——它是给一个（或一小组）每天要产出 5–10 条视频的专业运营者使用的生产工具。

产品的全链路就是一个人的一天：他早上打开工作台，看热点池里昨夜沉淀的选题，选一条一键进入生成管线，30–120 秒后 AI 已经写好脚本并跑完合规闸门；他打开审核抽屉，必要时微调脚本与视觉，一键通过进入排期；到点系统把可发布物料包送到发布中心；他用半自动辅助把视频推到视频号。整条链路每天往返十次，一个月就是几百条产出。

工作台服务的**不是视频消费者**，而是**微信视频号的内容运营者**。这个定位决定了所有产品取向：信息密度优先于美观、键盘操作优先于鼠标、状态透明优先于动效奇观、多垂类差异化优先于"通用设计"。本次 UI 重构不做推翻，只把 Kanban 主干的交互与视觉语言抬到 Linear / Height / Notion workspace 的标准。

## 2. 五个垂类的业务定位

Channel Studio 当前装载 5 个 `DomainProfile`，每个垂类在 `src/domains/<id>/` 有完整的 7 件套（audience-signal / hook-dictionary / content-presets / topic-templates / cta-palette / compliance-profile / asset-style）+ 一个 `index.ts` 装配。垂类之间**不是皮肤差异，是业务差异**——UI 必须能感知这点。

- **`senior-life` · 银龄生活**（Tier 1，默认回落）。受众 55–80 岁中老年本人 + 成年子女转发者。16 个选题模板覆盖节气养生、跌倒预防、饮食禁忌、用药提醒（medium）、慢病高血压（blocked）。**医疗合规高压线**，22 条规则，疾病承诺/疗效承诺必须软化或拦截。唯一开启 `redoFromData` / `aiTopicSuggestion` / `llmTopicClassifier` / `hasAnalyticsDashboard` 四项能力的域——因为只有它积累了视频号账号分析快照。
- **`family-cooking` · 家常菜 · 买菜厨房**（Tier 1，数据验证赢家）。受众 30–65 居家掌勺者。6 模板（家常菜做法 / 买菜挑选 / 时令食单 / 剩菜改造等）。**零医疗风险**，10 条轻度食安合规。2026/04 数据显示此域完播率 25–31%——目前账号主力腿。不开分析回写（还没积累该域的分析快照），但 UI 要把它当"战略优先级最高"呈现。
- **`retirement-life` · 退休生活 · 代际温情**（Tier 2）。受众 55–68 新退休人 + 30–55 关心的子女。6 模板（退休第一天 / 老两口日常 / 爷孙带娃 / 老物件回忆）。情感驱动，零医疗框架，**平台安全风险极低**，天然适合成年子女转发。UI 上不出现分析按钮、不出现数据红绿灯（没有该域数据）。
- **`mobile-tutor` · 手机教学 · 教爸妈用**（Tier 2）。受众 55–78 学习者 + 25–55 帮手。6 模板（微信基础 / 付款指引 / 健康码）。合规上是**金融安全卫士**不是医疗——关键词集中在"扫码""付款""账号"，不是"疗效""药物"。教程类内容有分步结构，UI 长远要考虑"步骤可视化"。
- **`anti-scam` · 反诈防骗**（Tier 2，平台加权）。受众 25–55 警觉子女 + 55–80 目标。6 模板（案例拆解 / 内幕自白 / 96110 行动指南）。平台主动扶持，**合规反而是低门槛**，但要引用 96110 官方热线。UI 要能显示"必须包含 96110 引导"这种正向约束。

**capabilities 开关对 UI 的实际含义**：`redoFromData=true` 显示"从数据重做选题"按钮；`aiTopicSuggestion=true` 显示"AI 建议"按钮；`hasAnalyticsDashboard=true` 允许进入该域的分析页。其余情况对应 UI 元素必须**隐藏或置灰**——不是"显示出来但点了报错"。

## 3. 用户角色

- **主操作者（日常运营者，80% 时间占比）**。一个人完成"选题→生成→审核→排期→发布→复盘"全链路，每天 5–10 条视频。心智模型：**像 Linear 那样把一条条 ticket 推着往前走**。核心痛点：信息量大但决策密度低（很多事情只是"看一眼没问题就下一步"）；现有 UI 的每页都需要鼠标翻找，键盘几乎用不上；切换垂类时不知道"现在到底是哪个域的策略在生效"。
- **审核协作者（兼职审稿，10% 时间占比）**。只处理"待审核"列。心智模型：**像 GitHub code review 一样看 diff**，关注合规风险和文案错位。核心痛点：目前审核抽屉把脚本、合规警告、视觉素材混排在一个长列表里，扫描成本高。
- **观察者 / 老板（10% 时间占比，未来）**。只关心运营健康度：本周产出、完播率、阻塞量。心智模型：**像看 Vercel dashboard 一样 5 秒内拿到结论**。现阶段通过 `__all__` 只读监控模式观察，但该模式"只读"的语言视觉不够明显。

**共同特征**：三类角色都**不需要装饰**，都需要**快速得出结论**。大图、情感色调、营销文案都是反作用。

## 4. 核心数据流

```
 [运营者输入 idea (一句话)]
            │
            ▼                               ┌──── domainId 从顶栏选择器传入（localStorage 持久化）
 /api/topics (写入 topics 表) ─────────────┘    默认 senior-life
            │  idea, source, tier, metadata.domainId
            │
            ▼
 /api/jobs (CreateJobPayload → JobRecord)
            │  domainId 必填，无效值回落 senior-life
            ▼
 runJob → prepareVideoDraft (producer.ts)
            │  createAgentContext 解析 DomainProfile
            ▼
 AgentOrchestrator 管线（多 agent 并行 DAG）
   ├─ creative-brief  → LLM (Ark/OpenAI)
   ├─ iterative-plan  → LLM（多次迭代 + Zod 校验 + 评分收敛）
   ├─ hook-variant    → pickHookVariantForDomain (域参数化打分)
   ├─ cta-strategy    → pickCtaStrategyForDomain (域 cohort 匹配)
   ├─ character-bible / visual-directives / motion-briefs
   └─ 合规闸门        → validatePlan + applyRewrites (域 complianceProfile)
            │  draft.domainId / draft.domainCompliance 写回
            ▼
 资产生成 (assets.ts): 图片 (Seedream/gpt-image) + TTS (Volcengine/Qwen/MiniMax/Edge)
            │  public/generated/<runId>/
            ▼
 Remotion 渲染 → out/final.mp4  +  out/publish/<runId>/ 物料包
            │
            ▼
 schedule_entries (SQLite)
   状态机: pending → generating → ready → scheduled → publishing → published / failed
   state_log 记录每一次跃迁
            │
            ▼
 发布中心（半自动辅助发布到视频号）→ WeChat 登录态持久化
            │
            ▼
 数据回流：视频号分析快照 → data_analysis/analytics/ → 下一轮 redoFromData
```

**数据库**（`data/schedule.db`）三张核心表：`topics`（热点池，含 `metadata.domainId` 字段，Tier `S/A/B/C`）、`schedule_entries`（7 态状态机，关联 `run_id` / `bundle_dir` / `feed_id`）、`schedule_state_log`（状态跃迁审计）。**副产物目录**：`out/telemetry/<runId>.jsonl`（每步事件）、`out/publish/<runId>/`（物料包）、`public/generated/<runId>/`（图+音）。UI 任何时候都能把一个 entry 从 topic → job → plan.json → trace → 物料包反查完整谱系。

## 5. 现有 UI 界面盘点

- **`/` 主 Kanban（`index.html` + `dashboard.js`）**。5 列：**热点池 / 生成管线 / 待审核 / 发布排期 / 异常**。顶部 compose（一句话输入 + 一键生成）、高级选项折叠、顶栏域选择器 + 实时同步状态。**决策密度：高**——运营者 80% 时间在这，选什么做、批什么、哪条挂了一眼看完。**当前问题**：卡片信息密度明显不够 Linear 水准（每卡 3–4 行空白过多），列间距太宽，关键数字（热点/在途/待审）只在顶栏文字里而没有 sticky 统计条。
- **`/schedule` 排期日历（`schedule.html` + `schedule.js`）**。列表视图 + 时间线视图，基于 `schedule_entries` 渲染，支持状态机跃迁。**决策密度：中**——批量重排、查单条 entry 详情、失败重试。**当前问题**：顶栏没有域选择器（已在验收报告标记为 🟡 打磨项），导致从 `/` 切换域后再进此页会错位；日历风格偏 consumer 化，应该是一张更密集的时间线。
- **`/analytics` 数据复盘面板（`analytics.html` + `analytics.js`）**。对接 `data_analysis/analytics/` 下的 snapshot / patterns / diagnoses。**决策密度：中高**——选题优化回路的上游输入。**当前问题**：只对 `senior-life` 有数据，UI 应在其他域显式告知"此域暂无分析数据"而不是渲染空图；此页同样缺顶栏域选择器。
- **`/editor` 策略编辑器（`editor.html` + `editor.js`）**。直接编辑 prompt harness / hook-variants / CTA 策略。**决策密度：低（专家用）**——只有少数情况下需要调策略。当前作为次级入口放在 rail 底部。
- **审核抽屉（split drawer，在 Kanban 内唤起）**。把 plan、合规报告、资产预览、场景镜头、文案 diff 塞一起。**决策密度：极高**——一次决策决定视频能不能发。**当前问题**：所有东西堆一个长列表里，合规 warning 跟脚本混排，扫描成本高；没有键盘导航（无法 ↑↓ 跳场景、J/K 浏览警告）。
- **`__all__` 只读监控模式**。通过 rail 切换，展示所有域聚合视图。**决策密度：零（纯观察）**。**当前问题**：只读态的视觉语言不够——用户 Case 1 就是把它当正常工作台用，尝试操作后才发现不能动。

## 6. 合规与漂移治理

Channel Studio 的合规是**分层**的，不是单个开关：

- **平台共性层** (`src/lib/compliance/platform-wechat.ts`)：微信视频号全域通用的底线（违禁词、广告法禁用词、平台封禁类表达）。5 个域都要吃这一层。
- **域增量层** (`src/domains/<id>/compliance-profile.ts`)：每个域在共性之上叠加自己的约束。`senior-life` 叠加 22 条医疗高压线（疾病承诺、疗效承诺、药物剂量描述），`family-cooking` 叠加 10 条食安类（不涉医），`anti-scam` 叠加必须引用 96110 的正向约束，等等。
- **运行期扫描层** (`src/lib/compliance/domain-drift.ts`)：即便合规规则过了，仍然会扫描"这条生成结果的遣词是否属于别的域"——LLM 在退休生活域里写出"分格药盒 / 老人机"这种 senior-life 专属词，drift 扫描器会在 `draft.domainDrift.warnings` 里打标。**它不阻断，它提示**。

这三层对 UI 的含义**不一样**，必须可视化区分：
- **规则驱动的 block/soften**（一定会触发）：合规闸门内执行，UI 需明确告诉用户"AI 写了 X，已自动软化为 Y"——这是兜底行为，不是用户错误。
- **规则驱动的 warn**（命中但不改写）：UI 要标红但不阻断审核通过。
- **drift warning**（运行时发现）：UI 应作为一个独立的"域漂移"提示，视觉上比合规 warning 弱一级，文案明确"这条用词偏 X 域，请人工确认"。
- **必填披露** (`disclaimerRequired + disclaimerText`)：在 senior-life 自动贴 "如有不适请及时就医"，在 retirement-life 自动剥离。UI 详情页应显示"本域强制披露：\<文本\>"作为只读字段。

## 7. AI 生成回路的不可见性

一个 idea 从输入到 plan 产出，要经过：LLM 创意 brief → LLM 初版 plan（Zod schema 校验 + JSON 修复链 3 次） → hook 变体打分选择 → scene bridge 检查（1→2 缺桥则补写） → CTA 禁用短语过滤 → 最多 3 轮迭代修订（WeChat platform fit 评分收敛）→ 合规闸门 → drift 扫描 → motion brief / Ken Burns preset → character bible → 图像生成 prompt 组装。**总耗时 30–120 秒**，其中 LLM 调用 4–8 次。

**当前这整个过程对用户几乎是黑盒**。生产代码里已经存在埋点：

- `trace.log()` 事件（`src/lib/iterative-plan-agent.ts`）：`agent.start` / `agent.brief` / `agent.seasonal` / `agent.hook-variant` / `agent.cta-strategy` / `agent.bridge-missing` / `agent.cta-banned` / `agent.initial-plan` / `agent.wechat-fit` / `agent.assess` / `agent.converged` / `agent.revise` / `agent.revise-failed` / `agent.voiceover-enrich` / `agent.hook-swapped` / `agent.done`。全部落到 `out/traces/<stem>.log`。
- `out/telemetry/<runId>.jsonl`：plan.generating、plan.completed、llm.json.repair.attempted/succeeded/failed、character.start/done/fallback、producer.progress 等结构化事件。
- SSE 总线（`/api/events`）：`job.log` 和 `stats` 实时推送到前端，`app.js` 里已有 `connectSSE()`，但**前端目前只用来刷日志行**，没有把上述 agent 事件翻译成用户友好的进度条或里程碑。
- `plan.json` 里 `generationLineage.runId` / `planIterations` / `agentExecutionLog` / `assetQualityReport`——每条 plan 自带完整血统。

**UI 重构必须把这些埋点转化为中间态可视化**：最少要有"创意 → 脚本 → 合规 → 资产 → 渲染"五步进度骨架；中等要在"合规"步展示自动改写 diff；完整版允许用户在任一步"抓停 + 手改 + 续跑"。现阶段目标是第一档（骨架 + 合规 diff），完整版作为后续迭代。

## 8. 已知产品痛点与本轮重构要解决的问题

**用户已报告的 4 个 case（代码侧已修复，UI 侧还需强化）**：

1. **`__all__` 视图只读定位不清**。问题：用户尝试操作后才发现不能动。代码修复：`__all__` 模式不再渲染可点击控件。UI 还需强化：把视觉彻底切成"dashboard 黑白纸带" + 左上角明确的"只读监控"徽标 + 所有可变按钮直接不渲染（不是置灰）。
2. **审核断链（job 完成了 schedule entry 状态没跃迁）**。问题：job 与 schedule entry 走双轨，用户以为通过了但日历里还是 pending。代码修复：`ready → scheduled` 原子跃迁 + state_log 审计。UI 需考虑：**是否继续对用户隐藏"双轨"的复杂性**？立场：**继续隐藏**。用户只应看到"这条视频现在在哪一步"，不应知道底层是 jobs 表和 schedule_entries 表分别建模的。
3. **"系统太松散"**（用户原话）。问题：5 个域的差异化策略不体现，用户感觉切换域没意义。代码修复：v0.2.0 把域概念落地到选题池 / 合规闸门 / hook / CTA 全链路。UI 需强化：**域的差异化必须在每个卡片/每个列都可见**——卡片贴小徽标、列统计带域小计、详情抽屉顶端显示"策略：\<域 label\>"，让"我现在在哪个域工作"这件事 0 秒内成立。
4. **LLM 输出异常（palette 超色域、文本超长、空字段）**。问题：生成失败率高但用户只看到一行红色报错。代码修复：JSON repair chain + palette sanitize + Zod soft-fallback。UI 需强化：**把"AI 刚才帮你兜底修复了什么"明写出来**——审核抽屉顶端一段"本次生成自动修复 3 项：文本过长 × 1、色板越界 × 1、合规软化 × 1"，用户 1 秒知道哪些是 AI 已处理的。

**读代码发现的 3 个额外痛点**：

5. **Kanban 卡片承载不足**。现在的卡片主要显示 idea 文本 + 状态圆点，但运营者真正想一眼看到的是：**域徽标、Tier（S/A/B/C）、计划发布时间、失败重试次数、是否已跑过合规**。这些字段在数据库里都有（`topics.tier` / `schedule_entries.retry_count` / `draft.domainCompliance`），UI 没用上。
6. **域切换缺反馈闭环**。当前切换顶栏 domain-selector 会派发 `cs:domain-change` 事件，但列表刷新、选题池过滤、compose 的"AI 建议"按钮可见性这几件事不是统一处理，容易漏。重构需把域变更视作**一等公民的 side effect**，所有受影响组件订阅同一条事件流。
7. **发布中心与排期的边界模糊**。`/schedule` 关心"什么时候发"，发布中心（半自动辅助）关心"怎么按一下真的发到微信"。现在两者功能互有渗透，用户搞不清先去哪个。立场：**`/schedule` 做所有"规划/查看/重排"，发布中心只做"现在这一条该按什么按钮把它真的推出去"**——后者完全可以收进 schedule 详情抽屉的一个 tab，不单独开页。

## 9. UI/UX 重构的产品方向

**视觉风格（workspace 审美，非 consumer dashboard）**：

1. **深色优先**。参考 Linear dark / Height dark。配色不是纯黑，而是偏冷的深色灰蓝（`bg-canvas` / `bg-sunken` / `bg-elevated` 三级），重点色只留一两种（warm accent 用于焦点 / cool accent 用于信息），克制。
2. **无装饰边框**。分隔靠 1px hairline（`border-subtle` / `border-default`），不用卡片圆角 + 投影堆栈。
3. **窄间距高密度**。基础间距 `--space-2`（8px），列宽容器内 padding 12–16px，**不要**超过 24px 的列间距。一屏看到尽可能多条。
4. **字体层级少**。三级：`text-base` (13–14px) / `text-sm` (12px) / `text-lg` (16px，仅用于 compose 输入与详情标题)。**禁止**四级以上字号。
5. **Monospace 承担数字/状态语义**。所有数字（热点数、完播率、时长、retry count）用 mono 字体——信息冷静、对齐干净。

**信息层级**：

- **Top-level（一眼可见，0 秒决策）**：当前域、5 列计数、SSE 连接状态、在途任务数、异常数、键盘快捷键提示。
- **卡片级（1 秒扫描）**：idea 首行 + 域徽标 + Tier + 状态 + 关键时间（scheduled_at / failed_at）。
- **抽屉级（点开后 3–10 秒消化）**：plan 全文、合规 diff、drift warning、资产预览、trace 事件摘要。
- **专家级（进 `/editor` 才碰）**：prompt harness、hook-variant 权重、CTA 调权。

**交互原则**：

1. **任何列表支持键盘 ↑↓ 选择 + Enter 打开详情 + Esc 关闭**。这是 workspace 工具的基本盘。
2. **⌘-K 是一等公民**。聚焦 compose / 跳页 / 切域 / 打开某条 entry 全走同一个命令面板。
3. **状态改变必须有即时可视反馈**（卡片闪一下 + 列计数数字滚动），不依赖"等下次轮询"。
4. **合规与 drift 的提示分两级视觉**：block 用 status-danger 实色徽标，soften / warn 用 status-warn 空心徽标，drift 用 text-dim 小字斜体。三者不能混成一个红色。
5. **详情抽屉使用 split 布局**：左 plan 文本 + diff，右合规/资产/trace tab 切换。**不要**做长滚动列表。

**禁止项（明确表态）**：

- **不要过度动画**。淡入淡出 120ms 到顶，禁止弹性 / 回弹 / 骨骼式加载效果。
- **不要大段说明文字**。任何 tooltip 超过 12 字都不合格。要说清楚改文案，不要靠气泡扩展。
- **不要 emoji**。状态符号用 SVG 几何形（圆点、方块、菱形），不用 ✅❌🎉。
- **不要自动暗黑切换**（跟随系统）。本产品就是深色，不提供浅色选项——这是运营工具的定位决定的。
- **不要全页面 toast 横条**。反馈要么是卡片内闪、要么是右下角冷提示，不打断视线。
