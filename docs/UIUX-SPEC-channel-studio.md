# Channel Studio UI/UX 规格书（UI/UX Agent 真源）

> 版本：v0.2.x（Channel Studio 多垂类工作台 · UI 重构）
> 作者：UI/UX Agent
> 读者：architect、planner、ml-pipeline-engineer、tdd-guide、e2e-runner、code-reviewer
> 状态：**本文档是本轮 UI 重构的设计真源**。下游实施以本文为准；与 PRODUCT-SPEC-channel-studio.md 不一致处，视觉/交互决策以本文为准，产品立场以 PRODUCT-SPEC 为准。
> 产品基准：已精读 PRODUCT-SPEC-channel-studio.md 全文，对齐 5 条硬约束（隐藏双轨 / 发布收进 schedule 抽屉 / 深色专用 / 域 0 秒可见 / 合规四级视觉）。

---

## 1. 设计 Token 系统

Channel Studio 的视觉语言基于 Linear / Height / Notion workspace 的 workspace 审美：偏冷深色灰蓝、1px hairline 分隔、等宽字体承载数字语义、克制的两色强调体系（warm 主焦、cool 信息）。当前 `web/tokens.css` 已有雏形，本章在其基础上**收敛值域、明确语义槽、补齐域徽标 5 色与合规四级色**，并给出可直接落盘的 `web/tokens.css` 重写版骨架（约 80 行）。

### 1.1 颜色 tokens

**背景三级**（偏冷深蓝灰，非纯黑；OKLCH 与 HEX 双表，OKLCH 为权威值，HEX 为回退）：

| Token | OKLCH | HEX | 用途 |
|---|---|---|---|
| `--bg-canvas` | `oklch(17.5% 0.012 255)` | `#0d0f14` | 页面根背景，Rail + 顶栏外部 |
| `--bg-sunken` | `oklch(15.5% 0.010 255)` | `#0a0c11` | 输入框、代码块、embed 内凹 |
| `--bg-elevated` | `oklch(22.5% 0.014 255)` | `#171a22` | 卡片、drawer、popover、hover 浮起 |

**文本三级**：

| Token | OKLCH | HEX | 对比度 vs canvas |
|---|---|---|---|
| `--text-primary` | `oklch(94% 0.005 255)` | `#ecedf1` | 15.8 : 1 |
| `--text-secondary` | `oklch(78% 0.008 255)` | `#c2c5ce` | 9.4 : 1 |
| `--text-dim` | `oklch(55% 0.010 255)` | `#75798a` | 4.6 : 1 |

**边框两级**（hairline 专用，禁止超过 1px）：

| Token | HEX | 场景 |
|---|---|---|
| `--border-subtle` | `#1c1f28` | 主分隔（列 / 卡 / 抽屉边缘） |
| `--border-default` | `#2a2f3c` | hover / 选中态加强，或表单字段 idle |

**语义色（4 语义 + 1 中性，四级合规专用）**：

| Token | HEX | 含义 | 典型使用 |
|---|---|---|---|
| `--status-danger` | `#ef5463` | block（硬阻断） | 合规拦截、failed 状态 |
| `--status-warn` | `#f5b94d` | warn / soften（需人确认） | 合规软化、drift 二级 |
| `--status-success` | `#4ebb7a` | passed / published | ready 通过、已发布 |
| `--status-info` | `#7ab7ff` | 进行中 / 信息态 | generating、trace 事件 |
| `--status-neutral` | `#75798a` | drift 弱级 / pending | 域漂移斜体、排队中 |

**强调色（全局只允许这两个 accent）**：

| Token | HEX | 限制 |
|---|---|---|
| `--accent-warm` | `#ffb84d` | 焦点环、主 CTA、当前列头强调，**每屏 ≤ 3 处** |
| `--accent-cool` | `#7ab7ff` | 链接、info 徽标、可点击元数据，**数量不限但克制** |

**域徽标 5 色**（饱和度一致 C≈0.14，色相均匀分布在 340 / 40 / 115 / 210 / 285 五个扇区，luminance 固定 64%，彼此视觉权重相等、不出现"某个域比别的域显眼"的偏差）：

| Token | OKLCH | HEX | Domain |
|---|---|---|---|
| `--domain-senior-life` | `oklch(64% 0.14 40)` | `#d08152` | senior-life · 银龄生活（暖赭） |
| `--domain-family-cooking` | `oklch(64% 0.14 115)` | `#7aa255` | family-cooking · 家常菜（草绿） |
| `--domain-retirement-life` | `oklch(64% 0.14 285)` | `#a27bd3` | retirement-life · 退休生活（藕紫） |
| `--domain-mobile-tutor` | `oklch(64% 0.14 210)` | `#5aa0cf` | mobile-tutor · 手机教学（青蓝） |
| `--domain-anti-scam` | `oklch(64% 0.14 340)` | `#cf6e9a` | anti-scam · 反诈防骗（玫粉） |

**定位**：域徽标 ≠ 状态色。状态色传达"这条发生了什么"，域徽标传达"这条属于哪个垂类"。任何时候一张卡都同时承担一个状态 + 一个域徽标，视觉层面由"左侧 3px 状态 bar"+"右上角域 Pill"物理分离，不得合并。

### 1.2 字体 tokens

- `--font-sans: 'Inter', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif;` — 中文加载 PingFang SC，feature settings 开 `"cv11"` + `"ss01"`；西文 Inter，小字号 12–13px 最舒适。
- `--font-mono: 'Geist Mono', 'JetBrains Mono', 'SF Mono', ui-monospace, monospace;` — 数字、状态标签、job id、计数器、时间戳 **全部走 mono**。启用 `font-variant-numeric: tabular-nums; font-feature-settings: "tnum", "cv01";` 保证列对齐。
- 字号三级（删除现有 `--text-xs` `--text-md` `--text-xl` `--text-2xl` `--text-3xl`，工作台不需要这么多层级）：
  - `--text-sm: 12px;` — 辅助信息、小 label、徽标内文
  - `--text-base: 13px;` — 正文默认，卡片标题、列表行
  - `--text-lg: 16px;` — compose 输入框、详情抽屉大标题（每屏最多 2 处）
- 字重三级：`--weight-regular: 400`、`--weight-medium: 500`、`--weight-bold: 600`。**禁用 300 / 700 / 800**。
- 行高：`--leading-tight: 1.35`（卡片标题 2 行夹断）、`--leading-normal: 1.55`（正文）。

### 1.3 间距 tokens

4px 基准栅格，**列间距上限 24px**（`--space-6`），超过即视为事故：

```
--space-1:  4px   --space-2:  8px   --space-3: 12px
--space-4: 16px   --space-5: 20px   --space-6: 24px
--space-8: 32px   /* 仅用于章节顶边距 */
```

- 卡片 padding：`--space-3` = 12px（上下）× `--space-3` = 12px（左右）
- 列头 padding：`--space-3` 上下 + `--space-4` = 16px 左右
- 抽屉 padding：`--space-5` = 20px
- 列与列之间 gap：`--space-3` = 12px（比现有 16px 更紧）

### 1.4 圆角 / 投影 / 动画 tokens

圆角 3 级：

- `--radius-sm: 4px;` — 徽标、小按钮、输入框
- `--radius-md: 6px;` — 卡片、抽屉
- `--radius-pill: 999px;` — 域 Pill、状态小圆点 wrapper

投影 2 级（workspace 风格几乎无投影，仅在 overlay 上点到即止）：

- `--shadow-card-hover: 0 1px 2px rgba(0,0,0,.35);`
- `--shadow-overlay: 0 8px 24px rgba(0,0,0,.55);` — 仅 drawer / popover

动画 2 档：

- `--dur-fast: 120ms;` — 徽标切换、hover、选中
- `--dur-base: 180ms;` — drawer 滑入、抽屉 tab 切换
- `--ease-out: cubic-bezier(0.16, 1, 0.3, 1);` — 唯一允许的缓动曲线。**禁用弹性 / 回弹 / spring**。

### 1.5 `web/tokens.css` 重写骨架（80 行雏形）

```css
:root {
  /* Surfaces */
  --bg-canvas: #0d0f14;   --bg-sunken: #0a0c11;   --bg-elevated: #171a22;
  /* Text */
  --text-primary: #ecedf1; --text-secondary: #c2c5ce; --text-dim: #75798a;
  /* Borders */
  --border-subtle: #1c1f28; --border-default: #2a2f3c;
  /* Semantic status (block/warn/success/info/neutral) */
  --status-danger: #ef5463; --status-warn: #f5b94d;
  --status-success: #4ebb7a; --status-info: #7ab7ff; --status-neutral: #75798a;
  /* Accents (warm focus + cool info, 全局仅此两个) */
  --accent-warm: #ffb84d; --accent-warm-bg: rgba(255,184,77,.12);
  --accent-cool: #7ab7ff; --accent-cool-bg: rgba(122,183,255,.12);
  /* Domain 5 (hue-spread, chroma & lum 对齐) */
  --domain-senior-life: #d08152;
  --domain-family-cooking: #7aa255;
  --domain-retirement-life: #a27bd3;
  --domain-mobile-tutor: #5aa0cf;
  --domain-anti-scam: #cf6e9a;
  /* Fonts */
  --font-sans: 'Inter', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif;
  --font-mono: 'Geist Mono', 'JetBrains Mono', 'SF Mono', ui-monospace, monospace;
  --text-sm: 12px; --text-base: 13px; --text-lg: 16px;
  --weight-regular: 400; --weight-medium: 500; --weight-bold: 600;
  --leading-tight: 1.35; --leading-normal: 1.55;
  /* Spacing */
  --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px;
  --space-5: 20px; --space-6: 24px; --space-8: 32px;
  /* Radius / Shadow / Motion */
  --radius-sm: 4px; --radius-md: 6px; --radius-pill: 999px;
  --shadow-card-hover: 0 1px 2px rgba(0,0,0,.35);
  --shadow-overlay: 0 8px 24px rgba(0,0,0,.55);
  --dur-fast: 120ms; --dur-base: 180ms;
  --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
  /* Layout constants */
  --rail-width: 56px; --topbar-height: 44px;
  --kanban-col-w: 288px; --drawer-width-narrow: 440px; --drawer-width-wide: 720px;
}
html { color-scheme: dark; background: var(--bg-canvas); color: var(--text-primary); }
body { font-family: var(--font-sans); font-size: var(--text-base); line-height: var(--leading-normal); }
.mono, code, kbd { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
```

迁移注：现 `tokens.css` 的 `--bg-panel` / `--bg-card` / `--bg-overlay` 三者合并为 `--bg-elevated`；`--tier-s/a/b` 保留作为 `--tier-*`；`--state-*` 一律改走 `--status-*` 语义槽。

---

## 2. 信息架构与导航

### 2.1 顶层导航（Rail 左侧 56px）

仅 4 个入口，从上到下：**总览 / 排期 / 分析 / 编辑器**。Rail 不再承载"__all__ 切换"（挪到顶栏下拉）、不再承载"发布中心"（并入 schedule 详情抽屉的 tab）。Rail 图标 18px，stroke 1.75，`color: var(--text-dim)`；当前页 `color: var(--accent-warm)` 且左侧 2px warm 实心条。

### 2.2 Persistent Top Bar（44px）

从左到右固定布局：

```
[面包屑 · 当前页名]  [5 列 sticky 计数：热点 N · 在途 N · 待审 N · 排期 N · 异常 N]
                                     ↑ mono 字体，数字 2 位紫色强调 warn/danger
      [⌘-K 触发器  28px 圆角矩形]  [节气小字 · 当前"谷雨"]
                              [域选择器 Pill · 带色点]  [SSE 状态灯  8px 圆点]
```

- **5 列计数 sticky**：`/` 和 `/schedule` 两页顶栏都显示；`/analytics` 和 `/editor` 顶栏只显示面包屑 + 域选择器 + SSE 灯。
- **域选择器 Pill**：顶栏内一个 32 × 160px 的下拉触发器，未展开时呈 `[●] 银龄生活 · 16 选题 ▾`，色点走 `--domain-<id>`；展开后显示所有 5 个域 + `__all__` 只读监控，每项右端标注"X 个选题 · Y 项受限"。
- **SSE 状态灯**：8px 圆点，三态：`connecting`（`--status-warn` 呼吸 1.2s）/ `open`（`--status-success` 实色）/ `closed`（`--status-danger` + 悬浮 tooltip 展示"断线 X 秒"）。

### 2.3 URL 方案

- `/` — 主 Kanban（5 列总览）
- `/schedule` — 排期（列表 + 时间线 + 发布 tab 统一入口）
- `/analytics` — 数据分析（senior-life 专属；其余域显示降级空态）
- `/editor` — 策略编辑器（prompt harness / hook-variant / CTA palette）

**详情通过 hash 段表达**，URL 可分享可刷新：

- `/#drawer=entry/abc123` — 主 Kanban 打开某条 entry 的审核抽屉
- `/schedule#drawer=entry/abc123&tab=publish` — 排期页打开详情抽屉并锚到发布 tab
- `/#cmd=open` — 打开命令面板（⌘-K）

hash 段的好处：浏览器"后退"直接关抽屉而不退出页面；"复制链接发同事"能直达任意一条 entry 的审核视图。

### 2.4 跳转关系（ASCII）

```
            ┌──────────────────────────────────────────────────┐
            │                  顶栏（全站 persistent）         │
            └──────────────────────────────────────────────────┘
                 │                    │                    │
                 ▼                    ▼                    ▼
        ┌─────────────┐      ┌─────────────┐      ┌──────────────┐
        │  主 Kanban  │      │   /schedule │      │  /analytics  │
        │    ( / )    │      │ 列表+时间线 │      │ (senior only)│
        └──────┬──────┘      └──────┬──────┘      └──────────────┘
               │ click / Enter      │ click / Enter
               ▼                    ▼
        ┌────────────────────────────────────┐
        │   详情抽屉 (SplitDrawer 720px)     │
        │   ┌──────────┬─────────────────┐  │
        │   │  左      │  右 tab 栏       │  │
        │   │  plan +  │  资产 / 合规 /   │  │
        │   │  合规    │  trace / 发布    │  │
        │   │  diff    │                  │  │
        │   └──────────┴─────────────────┘  │
        │   hash: #drawer=entry/<id>&tab=*   │
        └────────────────────────────────────┘
```

**关键立场**：从 `/` 和 `/schedule` 打开的抽屉是**同一个组件、同一套 tab**。发布 tab 仅当 entry 状态 ∈ {`scheduled`, `publishing`, `failed`} 时启用；其余状态 tab 不渲染（不是置灰）。

---

## 3. 组件库清单

下表按使用频度排序，所有组件强制支持键盘；列"键盘"为空的仅作被动展示。

| 名称 | 用途 | Props（TS 签名提示） | 键盘行为 |
|---|---|---|---|
| `List<T>` | 任意可选列表容器，virtualize ≥ 50 行 | `items: T[]; activeId?: string; onActivate(id): void; renderRow(item): ReactNode` | ↑↓ 移动焦点 / Enter 激活 / Esc 失焦 / Home End 首末 |
| `ListItem` | 单行（含左 bar + 内容 + 右元信息） | `id; tone: 'default'\|'danger'\|'warn'\|'success'; leadingBar?: Color; trailing?: ReactNode` | — |
| `KanCard` | Kanban 卡片 | `entry: ScheduleEntry; domain: DomainId; tier: S\|A\|B\|C; state: StateId; dueAt?: Date; retry?: number` | 聚焦时整卡 1px warm outline |
| `ColumnHeader` | 列顶：名称 + 总数 + 域小计分解 | `title; total: number; byDomain: Record<DomainId, number>; actions?: ReactNode` | — |
| `Drawer` | 基础单栏抽屉（用于 compose 高级选项、AI 建议） | `width: 'narrow'\|'wide'; onClose()` | Esc 关闭 / Tab 循环焦点 |
| `SplitDrawer` | 左内容 + 右 tab 的详情抽屉 | `leftSlot; tabs: TabDef[]; activeTab; onTabChange()` | Tab 切右侧 tab，⇧Tab 回左侧 |
| `Badge` | 状态徽标（4 variant） | `variant: 'danger'\|'warn'\|'success'\|'neutral'; dot?: boolean` | — |
| `DomainPill` | 域徽标（5 色），**始终带文本** | `domain: DomainId; size: 'xs'\|'sm'` | — |
| `Kbd` | 键盘符 | `children` | — |
| `CommandMenu` | ⌘-K 命令面板（Alfred 风） | `open; onClose(); commands: Command[]` | ⌘K 开 / ↑↓ 选 / Enter 执行 / Esc 关 |
| `Tab` | tab 切换（抽屉 tab / 列表/时间线） | `tabs; active; onChange()` | ←→ 切换 / Home End 首末 |
| `Toast` | 右下角冷提示，自动 4s 消失 | `tone; message; actionLabel?; onAction?()` | — |
| `ProgressSkeleton` | AI 生成 5 步骨架 | `steps: StepId[]; active: StepId; states: Record<StepId, 'idle'\|'active'\|'done'\|'fail'>` | — |
| `ComplianceLine` | 合规提示行（4 variant） | `variant: 'block'\|'soften'\|'warn'\|'drift'; rule; before; after?` | — |
| `DomainSelector` | 顶栏域下拉 | `current; options; onChange()` | ⌘⇧D 展开 / ↑↓ 选 / Enter 确认 |
| `ReadOnlyOverlay` | `__all__` 视图的只读外罩徽标 | `label: '只读监控'` | — |

**共通约束**：

- 所有组件只消费 CSS token，禁止内联颜色 / 字号 / 间距。
- 所有交互元素必须在 `:focus-visible` 下显示 2px warm outline + 2px offset。
- `ListItem` 和 `KanCard` 鼠标 hover 仅改变 `background`（不改边框、不改尺寸），避免抖动。

---

## 4. 关键界面详解

### 4.1 主 Kanban（`/`）

**目标**：一屏看到今日全景 —— 5 列数量、热点新鲜度、在途进度、待审堆积。80% 决策在这一屏完成。

**布局（ASCII）**：

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Rail │ 顶栏（域=家常菜 · 热点 7 · 在途 2 · 待审 3 · 排期 12 · 异常 1）  │
├──────┼───────────────────────────────────────────────────────────────────┤
│      │ Compose: [一句话输入 ............................] [生成] [⚙]    │
│      ├───────────────────────────────────────────────────────────────────┤
│  ▣   │ ┌─热点池─7┐┌─生成管线─2┐┌─待审核 3┐┌─发布排期 12┐┌─异常 1┐       │
│  ▤   │ │[● 家常菜]││[● 家常菜] ││[● 银龄] ││[● 退休]    ││[● 银龄]│       │
│  📅   │ │ 番茄牛腩│ │ 剩菜改造  ││ 秋冬养生 ││ 04-24 09:00│ 渲染超时│      │
│  📊   │ │ S · 新   │ │ 创意中…   ││ 3 合规  ││             │ 重试 2  │      │
│  ✎   │ │           │ ├──────────┤│ 修正    │ ├────────────┤         │      │
│      │ │……6 张……│ │……1 张…… │ │……2 张…│ │……11 张……  │         │      │
│      │ └───────────┘└──────────┘└────────┘└────────────┘└────────┘     │
└──────┴───────────────────────────────────────────────────────────────────┘
```

**核心组件**：`ColumnHeader` × 5、`KanCard` × N、`Compose` 区（上部固定）。

**信息层级**：

- 列头：左对齐 `title.sm.medium` + 总数徽标（mono）；右对齐**域小计**分解 Pill（仅显示有卡的域，如 `● 家常菜 3` `● 银龄 2`）。
- 卡片：左侧 3px 状态色 bar → 域 Pill 右上 → 标题 2 行夹断 → 底行元信息（Tier / 时间 / 重试次数，mono）。
- 卡片内**禁止**显示头像、封面缩略图（详情抽屉再看）。

**键盘行为**：

- `g d` 回到 `/`（vim 风，两秒超时）。
- `j` / `k` 在当前列卡片间移动；`h` / `l` 或 ←/→ 跨列移动。
- `Enter` 打开抽屉；`Esc` 关抽屉。
- `/` 聚焦 Compose 输入；`⌘Enter` 从 Compose 提交生成。
- `R` 在聚焦的 failed 卡上重试；`X` 在聚焦的 failed 卡上归档。

### 4.2 审核 SplitDrawer（720px 宽）

**目标**：像 GitHub code review 一样扫 diff，决策密度 1 条 30–60 秒。

**布局**：

```
┌──────────────────────────── 720 ─────────────────────────────┐
│ [●家常菜] #abc123 · 番茄牛腩面做法         [approve]  [reject] × │
│ entry.id · 状态:ready · 策略:家常菜 · AI 已自动修复 2 项        │
├──────────────────┬──────────────────────────────────────────┤
│ 左 360px         │ 右 360px · Tab: 资产 │ 合规 │ trace │ 发布 │
│ ──plan 标题      │ ┌──────────────────────────────────────┐ │
│ ──标签组         │ │ (资产) 场景 1 缩略图 44x78              │ │
│ ──场景 1 文案    │ │        scene-1.png · TTS 3.4s          │ │
│   [原] 血糖降低  │ │ 场景 2 ……                              │ │
│   [改] 血糖更平  │ │                                        │ │
│ ──场景 2 文案    │ │ (合规) block:0 soften:1 warn:0 drift:1 │ │
│ ──场景 3 ……     │ │ (trace) 12 个 agent 事件摘要            │ │
│ ──CTA 段         │ │ (发布) <scheduled 以上才显示>           │ │
└──────────────────┴──────────────────────────────────────────┘
```

**核心组件**：`SplitDrawer`、左侧用 `List<Scene>` 承载、右侧 `Tab` 4 页。

**信息层级**：

- 抽屉头 1 行：域 Pill（深色 bg）+ id + 标题 + 状态 + "AI 已自动修复 N 项"灰字提示（对应 PM 痛点 #4）。
- 左列 plan：场景以卡片化 ListItem 呈现，含**原文 / 改写 diff 行内呈现**（strikethrough + 下画 warn underline，见 §5 的 ASCII 示例）。
- 右侧 tab 默认 "资产" — 审核者第一眼看图；次高频 tab "合规" — 有 soften/warn 时列头 tab 右上贴小 warn 圆点。

**键盘行为**：

- `J` / `K` 在左列场景间跳；聚焦时左列整行背景加深。
- `A` approve · `R` reject（带 Cmd 确认）。
- `Tab` 在右侧 tab 栏循环，`1` `2` `3` `4` 直接跳到第 N 个 tab。

### 4.3 Compose 区（主 Kanban 顶部）

**目标**：一秒想法 → 一秒进管线。

**布局**：

```
┌────────────────────────────────────────────────────────────────┐
│ [●家常菜 ▾] [一句话输入 ........................] [一键生成⏎] [⚙]│
│  ⏎ 提交 · ⌘K 命令 · 当前节气「谷雨」 · ✨AI 建议(capabilities 允许时)│
└────────────────────────────────────────────────────────────────┘
```

- 域下拉嵌在 Compose 左侧，切域即预填 compose 的 placeholder 文案（"番茄牛腩面做法…"/ "教爸妈用视频通话…"）。
- `✨ AI 建议` 按钮仅在 `domain.capabilities.aiTopicSuggestion === true` 时渲染；否则按钮不在 DOM 中（不置灰）。
- `⚙ 高级选项` 触发下拉抽屉（不是展开），展示音色 / 留白率 / CTA 强度 / Tier / 节气 / 去重 —— 与现状保持一致。

### 4.4 命令面板（⌘-K）

**目标**：不离开键盘完成"选切跳执行"四类操作。

**布局**：顶部 40px 输入框 + 下方最多 8 行结果 + 底部快捷键条。

**命令分组**（搜索时按组 fuzzy，默认显示 "最近")：

- **跳转**：跳 / 总览 / 排期 / 分析 / 编辑器；跳到某条 entry（id 或 标题首字搜索）
- **切换**：切到 senior-life / family-cooking / ... / `__all__`
- **执行**：生成新选题（"新建 家常菜 · 番茄牛腩面"）；AI 建议 5 条；清理 24h 以上失败；对当前聚焦 entry approve / reject / 重试 / 归档
- **设置**：打开快捷键帮助（⌘-/）；切换密度（comfortable / compact）

### 4.5 `/schedule` 排期详情抽屉

**目标**：把"规划/查看/重排/发布"统一在一个抽屉里，**彻底废弃独立发布中心页**。

**排期主体布局**（取代现有 publish 双栏）：单栏列表 / 时间线切换，顶栏 `Tab` 切换；每行点击唤起 `SplitDrawer`。

**抽屉 Tab 结构**（同主 Kanban 的审核抽屉共用组件，但默认 tab 不同）：

1. **概览**（默认）：计划时间、状态跃迁时间线（mini 5 点）、关联 run_id / bundle_dir 只读展示
2. **资产**：同审核抽屉
3. **合规**：同审核抽屉（只读）
4. **trace**：事件摘要
5. **发布**（新增，替代发布中心）：
   - 如 `status === 'scheduled'`：显示"物料包路径 / 登录态 / 立即发布按钮 / 复制图文脚本"
   - 如 `status === 'publishing'`：显示"半自动步骤 3/7 · 等待用户在微信 PC 端点击下一步" + 中止按钮
   - 如 `status === 'failed'`：显示最后一次错误摘要 + "重新进入发布流" + "回退到 scheduled"两按钮
6. **时间线**：完整 `schedule_state_log` 审计记录（mono 字体，每行 `[HH:mm:ss] pending → generating · by=system`）

### 4.6 `/analytics`（senior-life 专属）

**目标**：仅 senior-life 有数据；其他域不渲染空图，显式降级。

- 域 ≠ senior-life 时，主内容区渲染一张 360 × 240 的中心卡，写"当前域「家常菜」暂无分析数据。分析面板当前仅对银龄生活开启（其账号积累了视频号分析快照）。" + 按钮"切换到银龄生活"。
- 域 = senior-life 时，进入现有分析页（本次重构保留 `analytics.html` + `analytics.js` 原样，仅重刷 tokens）。

### 4.7 `__all__` 只读监控模式

**目标**：让用户 0 秒知道"我现在看的是聚合只读视图"。

**视觉切换三件套**：

1. 顶栏域 Pill 改显 `[◍] 全部垂类（只读监控）`，色点用灰色环而非实心。
2. 整页加一条顶贴条（42px 高，贴在顶栏下方）：`background: var(--status-neutral-bg); color: var(--text-dim); font-size: var(--text-sm);` 内容 `◑ 只读监控模式 · 所有可变操作已禁用 · 切回任意域即可编辑`。
3. 所有触发操作的控件（生成、一键操作、审核按钮、AI 建议、发布按钮）**直接不渲染到 DOM**（不是置灰），避免用户尝试点击。compose 输入框保留但 placeholder 改为"只读监控模式下不可生成"。

---

## 5. AI 生成的中间态可视化

### 5.1 五步骨架定义

PM 文档已定第一档为"五步进度骨架 + 合规 diff"。五步固定：

| 步骤 | 展示名 | 图标 | 关联 trace 事件（取自 `agent.*`） | 典型耗时 |
|---|---|---|---|---|
| 1. creative | 创意 brief | ◐（半圆） | `agent.start` `agent.brief` `agent.seasonal` | 4–12s |
| 2. script | 脚本迭代 | ◑（半圆） | `agent.initial-plan` `agent.wechat-fit` `agent.assess` `agent.revise` `agent.converged` `agent.hook-variant` `agent.cta-strategy` `agent.bridge-missing` | 15–45s |
| 3. compliance | 合规闸门 | ◇（菱形） | `plan.completed` + `draft.domainCompliance` + `draft.domainDrift` | 1–3s |
| 4. assets | 图文音 | ▣（方块） | `character.start` `character.done` + `assets.image.*` `assets.tts.*` | 15–40s |
| 5. render | 渲染导出 | ▶（三角） | `producer.progress.*` + `render.*` | 8–25s |

**ProgressSkeleton 组件**渲染成一条水平链：`◐—◑—◇—▣—▶`，每节点状态 4 种：

- `idle` — `color: var(--text-dim)`
- `active` — 图标 pulse 1.2s，`color: var(--accent-cool)`，右侧显示当前子事件 mono 文本（"正在评分 Hook 变体 3/5…"）
- `done` — `color: var(--status-success)`，右侧显示耗时（`3.4s`）
- `fail` — `color: var(--status-danger)` 实色，右侧显示错误简述并允许点击展开

骨架出现在**主 Kanban 的"生成管线"列卡片内顶部**（28px 高，不占用卡片主区），以及**在途 entry 被点开的抽屉顶部**。

### 5.2 SSE 事件 → 骨架状态映射

前端 `app.js` 已有 `connectSSE()`，重构后新增一个 `useJobProgress(runId)` 薄 hook：

```ts
interface JobStepState {
  step: 'creative' | 'script' | 'compliance' | 'assets' | 'render';
  status: 'idle' | 'active' | 'done' | 'fail';
  startedAt?: number;
  finishedAt?: number;
  lastEventLabel?: string; // "正在评分 Hook 变体 3/5"
}
```

映射规则（纯客户端派生）：

- 收到 `agent.start` → `creative.active`
- 收到 `agent.seasonal` 或 `agent.brief` 完成 → `creative.done`，`script.active`
- 收到 `agent.converged` → `script.done`，`compliance.active`
- 收到 `plan.completed` → `compliance.done`，`assets.active`
- 收到 `character.done` 且 image+tts 全部 `assets.*.done` → `assets.done`，`render.active`
- 收到 `producer.progress.rendered` → `render.done`
- 收到任一 `*.fail` / `llm.json.repair.failed` / `agent.revise-failed` → 当前活跃步骤 `fail`

### 5.3 合规自动修复 diff 呈现

审核抽屉左列每个场景的文案段，若该段命中 `soften` 规则，inline 呈现为：

```
场景 2 旁白
  每天喝可以  [─彻底降低血糖─]  [+有助于维持血糖平稳+]  ，特别是老年人……
                ↑ strikethrough                   ↑ warn underline
  [合规软化 · 规则: medical-promise.absolute · 点击查看详情]
```

`block` 级别则改写不执行、整段内联显示 `[已被合规拦截 · 需手工改写]` 的红色胶囊徽标替代原文（不是 strikethrough，是整段替换）。`warn` 级别原文保留，段尾追加 `ComplianceLine` 一行警告。`drift` 级别仅在段尾追加灰色斜体提示一行。

### 5.4 中止能力

- `creative`（步骤 1）/ `script`（步骤 2）阶段，抽屉右上角渲染 `[中止生成]` 按钮，调用 `/api/jobs/:id/cancel`。
- 进入 `assets`（步骤 4）起按钮消失 —— 素材生成不支持部分回退，只能等完成或失败。
- `fail` 后按钮变 `[重试]`，从最近的失败步骤恢复（由后端 `runJob` 支持 `resumeFrom` 字段，前端仅传）。

---

## 6. 键盘交互全景

下表"范围"列指该键位在什么上下文下生效。未列入即禁用。

### 全局（所有页生效，除 input / textarea focus 时）

| 键位 | 动作 |
|---|---|
| `⌘-K` / `Ctrl-K` | 打开命令面板 |
| `⌘-/` | 打开快捷键帮助 overlay |
| `⌘-1` | 跳到总览 `/` |
| `⌘-2` | 跳到排期 `/schedule` |
| `⌘-3` | 跳到分析 `/analytics` |
| `⌘-4` | 跳到编辑器 `/editor` |
| `g d` | 跳回总览（vim 风，两键间隔 ≤ 800ms） |
| `g s` | 跳到排期 |
| `g a` | 跳到分析 |
| `⌘-⇧-D` | 展开顶栏域选择器 |
| `Esc` | 关抽屉 / 关命令面板 / 取消 input focus |
| `?` | 同 ⌘-/ |

### 列表内（主 Kanban 卡片、排期列表、命令面板结果列表）

| 键位 | 动作 |
|---|---|
| `↑` `↓` / `j` `k` | 焦点上下 |
| `←` `→` / `h` `l` | 焦点跨列（Kanban） |
| `Enter` | 打开详情抽屉 |
| `Home` / `End` | 跳首 / 跳末 |
| `/` | 在当前列内搜索（局部 filter） |

### 审核 / 详情抽屉

| 键位 | 动作 |
|---|---|
| `J` / `K` | 左列场景间跳 |
| `Tab` / `⇧-Tab` | 右侧 tab 循环 |
| `1`-`5` | 直跳抽屉第 N 个 tab |
| `A` | approve（若状态允许） |
| `R` | reject（Cmd 确认弹 toast） |
| `Esc` | 关抽屉 |

### Compose / Input 聚焦态

| 键位 | 动作 |
|---|---|
| `⌘-Enter` | 提交生成 |
| `⌘-I` | 打开 AI 建议抽屉 |
| `⌘-⇧-O` | 切换到"高级选项"抽屉 |

**无障碍补充**：所有快捷键在帮助 overlay 里给出 `Kbd` 组件可视化；键盘不可达的元素（如 canvas 图表）附加 tabindex + aria-label 替代方案。

---

## 7. 状态可视化对照表

schedule_entries 的 7 态状态机 + 1 异常，UI 呈现对照：

| 状态 | 状态圆点 | 文本标签 | 卡片左 3px bar | 允许动作（按钮 + 快捷键） | 卡片特殊处理 |
|---|---|---|---|---|---|
| `pending` | `●` neutral | 排队中 | `--status-neutral` | 取消（C） | 无 |
| `generating` | `◐` info pulse | 生成中 … 3/5 | `--status-info` | 中止（Esc）／ 跳转查看 trace | 顶部 28px 骨架条 |
| `ready` | `●` success | 待审核 | `--status-success` | 审核（Enter）／ approve（A）／ reject（R） | 右上"AI 修复 N"灰字 |
| `scheduled` | `●` warm | 已排期 | `--accent-warm` | 立即发布 / 改时间 / 取消排期 | 显示计划时间 `04-24 09:00` mono |
| `publishing` | `◑` info pulse | 发布中 3/7 | `--status-info` | 中止当前步 | 顶部半自动进度条 |
| `published` | `●` success 半透 | 已发布 | `--status-success` + 60% opacity | 复制链接 / 查看分析 | 卡片整体 60% opacity |
| `failed` | `◆` danger | 失败 · 重试 2 | `--status-danger` | 重试（R）／ 归档（X）／ 查看错误 | 左侧 3px 改 **实色 danger**；卡片 bg 改 `rgba(239,84,99,.04)`（几乎看不出，仅在异常列聚集时形成"红潮" |
| `cancelled` | `○` neutral | 已取消 | `--status-neutral` 虚线 | 归档 | 整卡 50% opacity，仅在筛选"已取消"时出现 |

**状态圆点规范**：8 × 8px，`border-radius: var(--radius-pill)`；pulse 态用 `animation: pulse 1.2s infinite var(--ease-out)` 且 scale 0.9→1.0 + opacity 0.5→1.0，不变形。

---

## 8. 迁移计划与不做项

### 8.1 现有文件处置

| 文件 | 处置 | 说明 |
|---|---|---|
| `web/tokens.css` | **重写** | 按 §1.5 骨架收敛 token，删除 `--bg-panel/card/overlay`、`--text-xs/md/xl/2xl/3xl`、`--state-*`、`--tier-s/a/b`（tier 合并进 domain Pill，见后）。保留向后兼容别名 2 周后移除 |
| `web/primitives.css` | **重写** | 按组件库清单（§3）重写 Badge / DomainPill / Kbd / Tab / Toast / ComplianceLine |
| `web/layout.css` | **重写** | 更紧的列宽（288px）、顶栏 44px、Rail 56px；删除 publish 双栏布局（§8 已转移） |
| `web/styles.css` | **删除** | 老遗留样式，所有使用点迁至 primitives.css |
| `web/ui.js` | **吸收** | 吸收进新 `main.ts`（SSE / hash 路由 / 命令面板） |
| `web/app.js` | **吸收 + TS 化** | 拆成 `main.ts`（路由 + SSE bootstrap）+ `command-menu.ts`（⌘-K） |
| `web/dashboard.js` | **重写为 TS** | 按 §3 组件拆，`KanCard.ts` / `ColumnHeader.ts` / `Compose.ts` |
| `web/schedule.html` + `schedule.js` | **重写** | 废弃现有 publish 双栏，改单列表 + 时间线 + SplitDrawer |
| `web/publish.js` + 发布中心独立入口 | **删除文件、吸收进抽屉** | 发布流逻辑迁入 `drawer/tabs/PublishTab.ts`；`/publish` 路由 301 → `/schedule#drawer=entry/<id>&tab=publish` |
| `web/domain-selector.js` | **保留 + 升级** | 升级成带色点 Pill，emit `cs:domain-change` 事件不变，新增 `cs:domain-capability-change` 以便 compose 和 rail 反应 |
| `web/analytics.html` + `analytics.js` | **保留原样** | 只套新 tokens；非 senior-life 域走空态降级卡 |
| `web/editor.html` + `editor.js` | **保留原样** | 只套新 tokens；本轮不重构策略编辑器内部 |
| `web/index.html` / `schedule.html` | **重写** | 改成 `<div id="app"></div> + <script type="module" src="/main.ts">` 形态 |
| `public/domain-icons/*.svg` | **新增** | 5 个域的单色 SVG 图标（16px / 20px 双尺寸），供 DomainPill 使用 |

**兼容性策略**：tokens.css 保留 14 天过渡期的 `--bg-panel: var(--bg-elevated)` 等别名，之后删除。

### 8.2 本次不做项（明确划出范围）

以下项目**本轮不做**，下一迭代处理：

- 视频预览播放器（现渲染后 `/api/preview/:runId` 只给 mp4 直链，本轮不做自研播放器、不加时间轴批注）
- BGM 选择器（音乐库 UI 本轮不做，只在抽屉展示当前 BGM 名）
- 富文本 / 可视化 plan 编辑器（本轮只允许"审核 → approve / reject"，不允许 inline 改脚本；改脚本仍走 `/editor` 专家入口）
- 移动端适配（工作台定位仅支持 ≥ 1280px，小屏下降级为"请使用桌面浏览器"空态）
- 主题切换（深色专用，PM 硬约束）
- i18n（全中文即可）
- 实时协同 / presence（多人同时看一条 entry 时的头像叠加，不做）

### 8.3 自选增强（不违反 5 条硬约束）

本次纳入：

1. **密度切换 comfortable / compact**：顶栏右端一个 ▭/▬ 图标切换，compact 下卡片 padding 从 12px 降到 8px、行高从 1.55 降到 1.4、每列从约 8 卡/屏变 12 卡/屏。localStorage 持久化。理由：审核高峰日一个人要扫 30+ 待审，密度直接决定效率。
2. **Pinned filters 固定过滤**：列头右端允许固定 "仅当前域 / 仅 S+A Tier / 仅 24h 内" 三个预设，点击多选叠加；过滤条件写入 hash `?filter=tier:S+A,fresh:24h`，可分享。理由：聚合视图下（比如 `__all__` 监控）固定过滤让老板 5 秒拿到"本周 S 级完成率"。
3. **Hover 预览 peek**：卡片右端悬停 0.6s 后在右侧弹 320 × 180 的 **静态首帧 + 1 行标题 + trace 摘要** 小卡（不是完整抽屉），鼠标移开即收。理由：扫列表时不想点开抽屉但想一眼看一眼资产质量。实施上用 `delay: 600ms` 的 debounce，`prefers-reduced-motion` 下禁用。

---

（文档完）
