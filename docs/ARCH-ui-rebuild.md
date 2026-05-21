# Channel Studio UI 重构 · 架构决策文档

> 版本：v0.2.x
> 作者：architect Agent
> 读者：planner / ml-pipeline-engineer / tdd-guide / e2e-runner / code-reviewer
> 基准：`docs/PRODUCT-SPEC-channel-studio.md`（PM 真源） + `docs/UIUX-SPEC-channel-studio.md`（设计真源）
> 现状扫描：`web/*.js` 8 个文件均为 vanilla ESM（`import from "/ui.js"`），无 bundler；`src/scripts/ui-server.ts` 2342 行 + `ui-server/{types,persistence,pipeline,lifecycle,routes/*}.ts` 共 7 模块；SSE 通过 `attachSSEClient` 暴露 `/api/events`，事件类型 `job.snapshot / job.update / job.log / stats`。

---

## 0. 决策摘要（一页纸）

| # | 决策点 | 选择 | 关键理由 |
|---|---|---|---|
| 1 | 语言与构建 | **升级到 TS + Vite**（dev=esbuild，prod=rollup） | 现有 `web/*.js` 已用原生 ESM，引入 TS 不破坏心智；UI/UX 15 个组件 props 复杂，没有类型护栏会回退到"打开一个文件 grep 半天"的状态 |
| 2 | 组件模型 | **纯 TS classes + `<template>` + 事件总线**（不上框架，不上 Web Components 自定义元素注册） | Remotion 已锁 React 18，引入第二个运行时重复；自定义元素 `customElements.define` 对调试不友好；类 + 模板足够 15 个组件规模 |
| 3 | 状态管理 | **`nanostores` atom/map + 派生计算** | 体积 <1KB，支持跨模块订阅；比手写 Proxy 更可测；比 Zustand 更轻，不引入 React 耦合 |
| 4 | 路由与 URL | **SPA 单壳 + hash 抽屉**，后端只服务 `/` 与 `/files/*` | UI/UX 已定义 hash scheme (`#drawer=entry/<id>&tab=*`)；4 页独立 HTML 导致跨页切换每次重新 bootstrap SSE + domain catalog，用户体验断裂 |
| 5 | CSS | **纯 CSS Variables + BEM-lite 手写类**（不上 Tailwind / CSS-in-JS） | UI/UX tokens 已定好 80 行，层级只有 3 级字号、5 色域徽标；utility-first 框架是解决"无设计系统"问题的工具，此项目刚立了设计系统 |
| 6 | SSE 前端封装 | **单 `SseBus` 类 + nanostores 桥接层 + 50ms 批处理** | 断线指数退避上限 30s；按 entity id 建议订阅但底层仍单连接；ProgressSkeleton 所需 5 步状态由客户端从 `agent.*` 事件派生（§5.2 of UI/UX） |
| 7 | 文件布局 | **新建 `web/src/` 源码 + `web/dist/` 构建产物；Vite `base=/app/`**；过渡期后端并行服务新旧 | 目标文件树见 §7；旧 `web/*.js` 在过渡期内可回滚，14 天后整体切换 |

---

## 1. 语言与构建链 · TS + Vite

**选择**：TypeScript 5.x + Vite 5.x。dev 走 esbuild HMR，prod 走 Rollup 出单 entry + 按 page 分 chunk。

**理由**：
- 现状 `web/dashboard.js` 已经做了 `import { el, toast } from "/ui.js"` 这种 ESM 语法，浏览器直接跑无 bundler。但文件一长，丢类型的代价是：`STATE.topics[i].metadata.domainId` 这种链式访问在 `columnItems()` 里出现 6 次，任何字段重命名都要 grep 全仓。UI/UX 定义了 15 组件、38 状态、7 键盘上下文，无 TS 护栏等于默认接受跨组件 bug。
- 后端已是 TS（`src/lib/*.ts` 全 strict），前后端共用 `types.ts` 中的 `ScheduleEntry / DomainId / JobSnapshot` 是立竿见影的收益。方案是把 `src/scripts/ui-server/types.ts` 里前端也要用的部分 re-export 到 `src/types-shared.ts`，Vite config 加 `resolve.alias` 指过去，**前端直接 import 后端类型定义**。
- 为什么不选 esbuild-only / 保留无 bundler：
  - 无 bundler 不支持 npm 依赖（nanostores、zod 等），用 CDN 形式引入又让版本锁失效。
  - 纯 esbuild 无 HMR，dev 改动一个 token 要整页刷新，对 UI 迭代是灾难。
  - Vite 的 `base: '/app/'` 正好匹配过渡期并行部署方案（§7）。

**Trade-off**：
- **得**：类型安全、HMR、npm 依赖、tree-shaking、prod 产物 gzip 预估 <80KB（nanostores 1KB + 自写代码 ~30KB + zod 类型模块 tree-shaken 掉）。
- **失**：多了一层构建步骤。缓解：`npm run build` 产物落到 `web/dist/`，ui-server.ts 把 `/app/*` 静态目录指过去；dev 时 `npm run ui:dev` 并行启 `vite` + `ui-server`，Vite 代理 `/api/*` → `localhost:3210`。
- **失**：tsx 脚本（`npm run ui`）与前端 TS 是两套 tsconfig（`module: NodeNext` vs `module: ESNext`）。缓解：`web/tsconfig.json` 独立继承根 `tsconfig.base.json`，`src/tsconfig.json` 原样。

**替代方案被否**：
- Parcel：配置更少但 HMR 在 module federation 场景下不如 Vite 稳定。
- Bun：生态未沉淀，且项目已锁 Node 20。
- 保留 vanilla JS：前面已论证不够。

---

## 2. 组件模型 · TS classes + `<template>`

**选择**：自研组件基类 `Component<Props>`，模板用 HTML `<template>` 标签声明，事件通过 `this.emit(eventName, detail)` 委托到内部 `EventTarget`。**不**用 Custom Elements `customElements.define`，**不**引入 Lit / Preact / Solid。

**参考实现（伪代码）**：

```ts
// web/src/lib/component.ts
export abstract class Component<P = {}> extends EventTarget {
  protected el: HTMLElement;
  protected props: P;
  constructor(host: HTMLElement, props: P) {
    super();
    this.el = host;
    this.props = props;
    this.render();
  }
  abstract render(): void;
  protected emit<T>(type: string, detail: T) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
  update(patch: Partial<P>) {
    this.props = { ...this.props, ...patch }; // 不可变
    this.render();
  }
  destroy() { this.el.replaceChildren(); }
}

// web/src/components/kan-card/KanCard.ts
interface KanCardProps {
  entry: ScheduleEntry; domain: DomainId; tier: 'S'|'A'|'B'|'C';
  state: StateId; dueAt?: string; retry?: number;
}
export class KanCard extends Component<KanCardProps> {
  render() {
    const { entry, domain, state } = this.props;
    this.el.innerHTML = /* html */`
      <article class="kan-card" data-state="${state}" tabindex="0">
        <span class="kan-card__bar" style="background:var(--status-${state})"></span>
        <span class="kan-card__domain" data-domain="${domain}">...</span>
        <h3 class="kan-card__title">${escapeHtml(entry.idea)}</h3>
        <footer class="mono">${this.renderMeta()}</footer>
      </article>
    `;
    this.el.querySelector('article')!.addEventListener('click', () =>
      this.emit('activate', { id: entry.id }));
  }
}
```

**理由**：
- 组件规模 15 个，**没有虚拟 DOM 的刚需**。整卡重 render 在列表虚拟化保护下成本极低。
- React 已被 Remotion 锁在 18.3，用在 UI 上会引入第二个 React root —— 构建产物翻倍、hydration 顺序诡异。
- Web Components 自定义元素的痛点是 devtools 里看不到 props、事件冒泡穿 shadow boundary 需要 `composed: true`、SSR 语义复杂——全部都是"workspace 工具运营者"不需要付的税。
- `<template>` + `innerHTML` 模式比 Lit 的 tagged template 轻（无 lit-html runtime），比手写 `document.createElement` 密度高。`el()` helper 已在 `ui.js` 存在，保留并 TS 化即可。
- 可测试性：组件 render 是纯函数（props → DOM），unit test 直接实例化 + assert `innerHTML`，不需要 jsdom/happy-dom 之外的设施。

**Trade-off**：
- **得**：零运行时（除 nanostores 1KB），devtools 原生可见，键盘行为统一在 `Component` 基类的 `onKey()` 钩子实现。
- **失**：没有 JSX 的开发人体工学。缓解：HTML template literals + Prettier 插件风格（给 ``/*html*/`` 注释触发高亮）。
- **失**：没有 React 生态（比如 DnD Kit）。本次 UI/UX 没有拖拽需求（排期 reorder 用键盘 `⌘↑↓`），暂不构成问题。

---

## 3. 状态管理 · nanostores

**选择**：引入 `nanostores`（`npm i nanostores`，1KB gzip）。核心 store：

```ts
// web/src/store/index.ts
import { atom, computed, map } from 'nanostores';

export const $activeDomain = atom<DomainId>('senior-life');
export const $domainCatalog = map<Record<DomainId, DomainInfo>>({});
export const $entries = map<Record<string, ScheduleEntry>>({});
export const $jobs = map<Record<string, ClientJob>>({});
export const $sseState = atom<'connecting'|'open'|'closed'>('connecting');
export const $drawer = atom<{ entryId: string; tab: DrawerTab } | null>(null);

export const $columns = computed([$entries, $jobs, $activeDomain],
  (entries, jobs, domain) => buildColumns(entries, jobs, domain));
```

**与 UI/UX 交互契约的映射**：

- **域切换 0 秒可见**（PM 痛点 #3）：顶栏 `DomainSelector` 只改 `$activeDomain`；Rail 图标高亮、Compose placeholder、`✨AI建议`按钮可见性全部是 `computed` 派生值。`capabilities` 变化通过 `computed($activeDomain, $domainCatalog)` 得出。
- **SSE 推送**：`SseBus` 调用 `$entries.setKey(id, entry)` —— 所有订阅 `$columns` 的组件自动重渲，无需每个组件手写 `refresh()`。这解决了 `dashboard.js` 现在 `fetchAll()` 后对 5 列挨个 render 的手动编排。
- **URL hash 同步**：`$drawer` 变化 → 写 hash；`popstate` 事件 → 读 hash 写 `$drawer`。单向双绑走 `router.ts` 模块，store 本身不感知 URL。
- **卡片闪一下**：`$entries.listen((val, oldVal, changedKey) => flashCard(changedKey))`，不污染 render。

**理由 & 替代**：
- 手写 Proxy + EventTarget：15 个组件规模勉强能撑，但 `computed` 级联（域→列→卡片计数→topbar）要手写拓扑排序，重复劳动。
- Zustand / Jotai：React 绑定是核心价值，本项目无 React。
- `@preact/signals`（纯库部分）：可用但 API 面比 nanostores 大，心智更重。
- TanStack-Store：量级够但发布不久，bus factor 低。

**Trade-off**：**得** 1KB 依赖、跨组件自动同步、可测。**失** 多一个心智模型——缓解：规定 store 只放"服务器真相"和"纯 URL 状态"两类，禁止存"鼠标 hover 中"这种本地 ephemeral 态（组件内 `this.state` 处理）。

---

## 4. 路由与 URL · SPA 单壳

**选择**：SPA 模式。后端 `ui-server.ts` 只保留 `GET /` → `web/dist/index.html`、`GET /files/*` → 产物文件、`/api/*` 不变。前端 hash + pathname 双层路由由 `web/src/router.ts` 接管。

**对 `ui-server.ts` 的改造**：
```diff
- GET /schedule  → serveHtml('schedule.html')
- GET /analytics → serveHtml('analytics.html')
- GET /editor    → serveHtml('editor.html')
+ GET /schedule  → serveHtml('index.html')  // same shell
+ GET /analytics → serveHtml('index.html')
+ GET /editor    → serveHtml('index.html')
```

`handleStaticPageRoutes` 精简为：根路径 `/` / pathname 以 `/schedule|/analytics|/editor` 开头 → 同一个 shell HTML；`/app/*.{js,css}` → `web/dist/*`；`/files/*` 保持不变。

**理由**：
- 跨页切换现在的代价：每次重 bootstrap SSE（`attachSSEClient` 会 replay 所有 jobs + stats，数百 KB）、重拉 `/api/domains`、丢失 `domain-selector` 的 hover 态。SPA 化后 SSE 连接、store、域 catalog 全 persistent。
- UI/UX §2.3 的 hash scheme `#drawer=entry/<id>&tab=*` 要求**后退关抽屉不退出页面**——这在 SSR 多页下要每页都写一遍 `popstate` 监听，在 SPA 下只需一个 `router.ts`。
- `/app/` base path 过渡期并行：新站挂 `/app/`，旧站挂 `/`，14 天后切根。

**Trade-off**：
- **得**：连接态、store、下载过的 chunk 全 persistent；跨页 TTI 从冷启动（200–400ms）降到 <50ms。
- **失**：首屏体积略大（包含所有页的 JS）。缓解：Vite 手动 `defineAsyncComponent`——`/analytics`、`/editor` 走 `() => import('./pages/analytics')`，主 Kanban + Schedule 放主包（它们互为跳转高频点）。
- **失**：SEO 归零。此工具只在 localhost:3210 运行，无此顾虑。

---

## 5. CSS · Variables + BEM-lite

**选择**：纯 CSS Variables（UI/UX §1.5 的 80 行 tokens 直接落盘 `web/src/styles/tokens.css`）+ BEM-lite 类名约定（`.kan-card`、`.kan-card__title`、`.kan-card--failed`）。**不**引入 Tailwind、CSS Modules、CSS-in-JS。

**与组件模型耦合方式**：
- 每个组件目录 co-locate CSS：`web/src/components/kan-card/{KanCard.ts, kan-card.css}`。Vite 自动打包合并到单一 `dist/app.css`。
- 组件基类不感知 CSS，只消费 class 字符串。主题切换（本项目"不支持"）走 `data-theme` 属性钩 tokens，保留未来扩展位。
- `:focus-visible` 2px warm outline（UI/UX §3 共通约束）在 `tokens.css` 的 `*:focus-visible` 全局声明，组件不重复写。

**理由**：
- Tailwind 的价值是"从零建系统时加速原型"；UI/UX 已给出 tokens.css 骨架 + 15 组件清单 + 4 状态变体，系统**已建好**——引入 utility-first 反而把已命名的 token 拆散成 `bg-[#171a22]` 这种漏掉语义的原子。
- 该项目有明确的"禁止过度动画"、"三级字号封顶"硬约束。Tailwind 默认开放 7 级字号，需要魔改 config 才能收窄，反而拉高维护成本。
- CSS Modules 避免冲突的价值在多团队协作；本项目单人主导，BEM 约定够用。
- CSS-in-JS（emotion / stitches）需要运行时注入样式——与"workspace 工具、性能敏感"冲突。

**Trade-off**：**得** 产物 CSS gzip 预估 12KB；devtools 里能直接改变量调色。**失** 组件复用变体需手写 `--kan-card--compact` 修饰符，不如 Tailwind 的 `class="p-2 compact:p-1"` 密度高——缓解：密度切换走 `body[data-density="compact"] .kan-card { padding: var(--space-2); }`，集中管理。

---

## 6. SSE 前端封装

**选择**：单 `SseBus` 类 + 50ms 批处理 + 指数退避（起始 1s，上限 30s）+ 事件到 store 的声明式映射表。

**API 示意**：

```ts
// web/src/lib/sse.ts
type BusEvent =
  | { type: 'job.snapshot'; job: ClientJob }
  | { type: 'job.update'; jobId: string; patch: Partial<ClientJob> }
  | { type: 'job.log'; jobId: string; message: string; ts: number }
  | { type: 'stats'; totals: Totals };

class SseBus {
  private es?: EventSource;
  private queue: BusEvent[] = [];
  private flushTimer?: number;
  constructor(private url = '/api/events') {}

  connect() {
    $sseState.set('connecting');
    this.es = new EventSource(this.url);
    ['job.snapshot','job.update','job.log','stats'].forEach(name =>
      this.es!.addEventListener(name, (e) => this.enqueue(name, e)));
    this.es.addEventListener('open', () => $sseState.set('open'));
    this.es.addEventListener('error', () => this.reconnect());
  }

  private enqueue(type: string, ev: MessageEvent) {
    this.queue.push({ type, ...JSON.parse(ev.data) } as BusEvent);
    if (!this.flushTimer) this.flushTimer = window.setTimeout(() => this.flush(), 50);
  }

  private flush() {
    const batch = this.queue; this.queue = []; this.flushTimer = undefined;
    for (const ev of batch) applySseToStore(ev);
  }
}

export function applySseToStore(ev: BusEvent) {
  switch (ev.type) {
    case 'job.snapshot': $jobs.setKey(ev.job.id, ev.job); break;
    case 'job.update':   $jobs.setKey(ev.jobId, { ...$jobs.get()[ev.jobId], ...ev.patch }); break;
    case 'job.log':      $jobLogs.setKey(ev.jobId, [...($jobLogs.get()[ev.jobId] ?? []), ev]); break;
    case 'stats':        $stats.set(ev.totals); break;
  }
}
```

**关键设计**：
- **50ms 批处理**：`agent.*` 事件在脚本生成阶段可能 5–10 次/秒，单事件触发重 render 会掉帧。批处理窗口统一在单一 rAF tick 内把所有 store 变更 flush。
- **订阅粒度**：不做 per-entity SSE（后端当前也没有）。粒度由 store + `computed` 决定——组件只订阅自己关心的 key 段（如 KanCard 订阅 `$entries.subscribeToKey(entry.id)`），nanostores 原生支持 keyed subscription，避免全量 re-render。
- **断线重连**：指数退避 `delay = Math.min(30000, 1000 * 2 ** attempt)`，重连成功后 `attempt=0`。`$sseState='closed'` 超过 3 秒，顶栏角标呼吸转红（UI/UX §2.2）。
- **背压**：批处理 + keyed subscription 已解决 99% 情况。极端情况（比如批量 scrape）下可加 `if (queue.length > 500) drop_oldest()`，**此次不实现**。
- **AI 骨架 5 步**：`useJobProgress(runId)` hook 变成一个 `computed($jobLogs[runId], deriveProgressSkeleton)` —— 纯前端派生，后端不需要新加事件类型。

**Trade-off**：**得** 单一消息入口、可 mock（测试里 `new SseBus('/mock')`）、DOM 可见延迟预估 <50ms。**失** 批处理窗口带来 0–50ms 额外延迟——在"状态改变必须即时反馈"要求下仍远小于人眼感知阈值（100ms）。

---

## 7. 文件布局与迁移

**目标文件树**：

```
web/
├── src/
│   ├── main.ts                       # entry: boot router + store + sse
│   ├── router.ts                     # pathname + hash 路由，写 $drawer
│   ├── pages/
│   │   ├── kanban/                   # /
│   │   │   ├── KanbanPage.ts
│   │   │   ├── kanban.css
│   │   │   └── column-logic.ts
│   │   ├── schedule/                 # /schedule
│   │   │   ├── SchedulePage.ts
│   │   │   ├── ListView.ts
│   │   │   └── TimelineView.ts
│   │   ├── analytics/                # /analytics（lazy chunk）
│   │   │   ├── AnalyticsPage.ts
│   │   │   └── EmptyStateCard.ts
│   │   └── editor/                   # /editor（lazy chunk）
│   │       └── EditorPage.ts
│   ├── components/
│   │   ├── compose/Compose.ts
│   │   ├── topbar/{TopBar,StickyCounts,SseDot}.ts
│   │   ├── rail/Rail.ts
│   │   ├── kan-card/{KanCard,ColumnHeader}.ts
│   │   ├── drawer/
│   │   │   ├── Drawer.ts
│   │   │   ├── SplitDrawer.ts
│   │   │   └── tabs/{AssetsTab,ComplianceTab,TraceTab,PublishTab}.ts
│   │   ├── ui/
│   │   │   ├── Badge.ts
│   │   │   ├── DomainPill.ts
│   │   │   ├── Kbd.ts
│   │   │   ├── Toast.ts
│   │   │   ├── Tab.ts
│   │   │   └── ComplianceLine.ts
│   │   ├── progress-skeleton/ProgressSkeleton.ts
│   │   └── command-menu/CommandMenu.ts
│   ├── store/
│   │   ├── index.ts
│   │   ├── domain.ts
│   │   ├── entries.ts
│   │   └── jobs.ts
│   ├── lib/
│   │   ├── component.ts
│   │   ├── sse.ts + sse-mapper.ts
│   │   ├── hotkey.ts
│   │   ├── url.ts
│   │   ├── format.ts
│   │   └── api.ts
│   ├── styles/
│   │   ├── tokens.css
│   │   ├── reset.css
│   │   └── global.css
│   └── types/
│       └── index.ts
├── dist/                             # Vite 产物（gitignored）
│   ├── index.html
│   └── assets/*.{js,css}
└── public/
    └── domain-icons/*.svg
```

**过渡期并行策略**：

1. **第一阶段（2 天）**：Vite 脚手架 + tokens.css 落盘 + Rail/TopBar/DomainPill 3 组件，构建产物出到 `web/dist/`，ui-server 新增 `GET /app/*` 路由。访问 `localhost:3210/app/` = 新壳；`/` 还是旧 dashboard。
2. **第二阶段（5 天）**：主 Kanban + SplitDrawer + Compose + CommandMenu + SseBus 完成，`/app/` 与 `/` 功能等价。邀请 1 名内部用户并行用 1 天。
3. **第三阶段（3 天）**：`/schedule` 重写并吸收发布中心，`/publish` 路由 301 → `/app/schedule#drawer=entry/<id>&tab=publish`。`/analytics` / `/editor` 仅 token 刷新。
4. **切换（1 天）**：后端把 `/` 指到新壳，旧 `web/*.js` 移到 `web/legacy/` 作为可回滚备份；2 周后删除。

---

## 8. 非功能性要求（NFR）

| # | 指标 | 目标值 | 验证手段 |
|---|---|---|---|
| NFR-1 | 首屏 TTI | < 1s（本地环境，冷启动） | Lighthouse + 手测 |
| NFR-2 | Kanban 3000 条 entry 虚拟滚动 | 稳定 60fps 不掉帧 | Chrome Performance trace；滚动 3 秒内掉帧 < 3 次 |
| NFR-3 | SSE 事件到 DOM 可见 | < 50ms（p95） | 后端打事件 → 前端 DOM `MutationObserver` 计时，自动化 e2e 记 100 次 |
| NFR-4 | 打包产物 | 主 chunk gzip < 80KB；含 analytics lazy chunk gzip < 120KB | `vite build --report` |
| NFR-5 | 键盘零鼠标完成完整 approve 流程 | 从 `/` → `j/k` 选卡 → `Enter` → `A` approve 全程无 mouse | Playwright e2e `page.keyboard.*` 录制 |
| NFR-6 | 后退关抽屉 | `history.back()` 关 `$drawer` 而非退出页面 | Playwright `page.goBack()` assert drawer 关、URL 去 hash |

---

## 9. 风险登记表

| # | 风险 | 概率 | 影响 | 缓解 |
|---|---|---|---|---|
| R-1 | SSE 断线期间 store 与真相分叉 | 中 | 高（用户看到"假成功"） | 后端 `replay` 带单调 `snapshotVersion`；前端丢弃版本 < 本地的片段；`$sseState='closed'` 持续 >3s 时主动 `fetch /api/snapshot` 做对账 |
| R-2 | URL hash scheme 下前进/后退异常 | 中 | 中 | `router.ts` 订阅 `$drawer.subscribe`，每次变化都 `history.pushState` 而非 `replaceState`；另在 `$drawer=null` 时 `replaceState` 去 hash |
| R-3 | Vite HMR 与后端 SSE 长连接冲突 | 低 | 低 | 在 `import.meta.hot.dispose(() => sseBus.disconnect())` 手动清理 |
| R-4 | oklch 域徽标在 Safari <15.4 不支持 | 低 | 低 | tokens.css 同时写 HEX 回退；`@supports (color: oklch(...))` 外层包裹 |
| R-5 | nanostores 的 keyed subscription 在 3000 条 entry 的 `$entries` map 下批处理卡顿 | 中 | 高（违反 NFR-2） | 用 `map` 的 `setKey` 而非整体 `set`，官方保证 keyed subscriber 只对变化 key 触发；压测验证 |

---

（文档完）
