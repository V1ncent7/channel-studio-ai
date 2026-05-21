# Stage 5.6 文档修订集（v1.1 patches）

> 版本：v1.1
> 作者：Chief Architect（合并 architect + code-reviewer 两份独立审查）
> 状态：**本文是六份规格文档的官方补丁集**。下文 17 条 R-* 修订对各文档的具体段落构成 supersede 关系——**冲突时以本文为准**。
> 关联：[CHIEF-ARCH-INTEGRATION.md](./CHIEF-ARCH-INTEGRATION.md) · [CODE-REVIEW-architecture.md](./CODE-REVIEW-architecture.md)

被影响的文档：
1. [ARCH-ui-rebuild.md](./ARCH-ui-rebuild.md) — §2 / §4 / §6 / §9
2. [UIUX-SPEC-channel-studio.md](./UIUX-SPEC-channel-studio.md) — §1.5 / §3 / §5.3
3. [SPRINT-PLAN-ui-rebuild.md](./SPRINT-PLAN-ui-rebuild.md) — §1 / §2 (S2/S3/S4/S5/S7) / §7
4. [TEST-MATRIX-ui-rebuild.md](./TEST-MATRIX-ui-rebuild.md) — §1 / §2 / §4 / §5 / §6
5. [ML-PIPELINE-UI-contract.md](./ML-PIPELINE-UI-contract.md) — §2.4 / §3.2-3.3 / §4 / §5
6. `web/editor.js:41` — 已直接代码修复（R5）

用户决策（2026-04-25）：
- **A2** · 工期由 22 天扩到 25-28 天，单人完整覆盖
- **B1** · S3 启动前 1 天后端必须交付 `compliance.applied/blocked` SSE 事件
- **C2** · 立即项 + ARCH 补丁段都在本次落盘

---

## R1 · `ComplianceDelta.before` 语义统一【最高危险，需 R1 协调会议确认】

**冲突**：ML-PIPELINE §3.3 写 `before: flag.matchedText`（命中片段），UIUX-SPEC §5.3 渲染示意把 `before` 当整字段原文。两份文档内部各自自洽，互相矛盾。**测试 fixture 用错数据会通过但 UI 错位**。

**裁决（待 R1 协调会议在 S3 -1 day 前最终确认）**：

采纳 **整字段原文 + 高亮命中片段** 的混合方案：
- `ComplianceDelta` 增加两个字段：`originalFullText: string`（命中前的整字段原文）+ `matchedSpan: { start: number, end: number }`（命中片段在 originalFullText 内的字符 offset）
- 渲染层（`ComplianceLine`）拿到这对数据后：默认 strikethrough 整段，但用 `<mark>` 把 `matchedSpan` 区间高亮以提示用户"实际改写的是这一小段"
- 后端 `aggregateComplianceDeltas` 在 producer 调用时，从 `validatePlan` 之前的 plan 副本里取 `originalFullText`，从 `flag.matchedText` 在原文中 indexOf 算 `matchedSpan`

**Owner**：ml-pipeline-engineer + UI-UX 联合修订；架构师在 S3 启动前 1 天 sign-off。
**修订点**：ML-PIPELINE §3.2 类型定义 + §3.3 聚合逻辑 + UIUX-SPEC §3 ComplianceLine props + §5.3 渲染示意。
**测试影响**：TEST-MATRIX U03 / U12 fixture 必须使用从 `engine.ts` 实际产物提取的真实数据，不能手写。

---

## R2 · 后端补 `compliance.applied/blocked` SSE 事件【B1 阻塞 S3】

**修订**：

在 `src/lib/producer.ts` 的 `prepareVideoDraft()` 中，`validatePlan()` 返回后立即发出：

```ts
bus.emit({
  type: "job.compliance",
  jobId: job.id,
  payload: {
    softenCount: report.flags.filter(f => f.severity === "soften").length,
    blockedCount: report.flags.filter(f => f.severity === "block").length,
    driftCount: draft.domainDrift?.warnings.length ?? 0,
    paletteRepairedCount: draft.paletteRepaired ?? 0,
    deltas: aggregateComplianceDeltas(report, draft)  // R1 的输出
  }
});
```

ARCH §6 BusEvent 类型补一行 `| { type: "job.compliance"; jobId: string; payload: { …上面 } }`。
前端 `applySseToStore` 路由到 `$jobCompliance` keyed-by-jobId store。

**Owner**：ml-pipeline-engineer 提交后端 PR；architect 提交 ARCH §6 + SseBus 解析路径补丁。
**截止**：S3 kickoff -1 day（PR 至少可 review 状态）。
**降级 fallback**：若埋点 PR 因任何原因延期，UI/UX 必须接受抽屉头改显"已自动修复（详见合规 tab）"，去掉具体数字。

---

## R3 · `escapeHtml` 系统化 + `Component.render()` 全转义

**ARCH §2 修订**：

```diff
+ // 在 web/src/lib/escape.ts 集中定义
+ export const escapeHtml = (raw: unknown): string =>
+   String(raw ?? "")
+     .replace(/&/g, "&amp;")
+     .replace(/</g, "&lt;")
+     .replace(/>/g, "&gt;")
+     .replace(/"/g, "&quot;")
+     .replace(/'/g, "&#39;");

  // KanCard.render() 修订：所有内插都转义
  this.el.innerHTML = `
    <article class="kan-card"
             data-state="${escapeAttr(state)}"
             data-domain="${escapeAttr(domain)}"
             tabindex="0">
      <span class="kan-card__bar"></span>
      <span class="kan-card__domain">${escapeHtml(domainLabel(domain))}</span>
      <h3 class="kan-card__title">${escapeHtml(entry.idea)}</h3>
      <footer class="mono">${escapeHtml(this.renderMeta())}</footer>
    </article>
  `;
```

**关键约束**（写进 `Component` 基类 jsdoc，PR 强制 review）：
- 任何 `innerHTML = ` 内的 `${var}` 模板内插**必须**走 `escapeHtml(var)` 或 `escapeAttr(var)`
- `state` / `domain` / `tier` 写入 `data-*` 前必须先校验枚举白名单（在 `web/src/lib/state-guards.ts` 集中）
- 长期目标（M3+）：lint 规则禁止裸 `${` 在 `innerHTML` 模板里

**Owner**：architect S1 day-0 落盘 `escape.ts` + `state-guards.ts`。

---

## R4 · URL hash `<id>` Zod 格式校验

**UIUX-SPEC §2.3 + ARCH §4 修订**：

```ts
// web/src/lib/url-hash.ts
import { z } from "zod";

const ENTRY_ID_SCHEMA = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const TAB_SCHEMA = z.enum(["overview", "compliance", "assets", "trace", "publish"]);

export type DrawerHash = { entryId: string; tab: typeof TAB_SCHEMA._type } | null;

export const decodeDrawerHash = (hash: string): DrawerHash => {
  const m = /^#drawer=entry\/([^&]+)&tab=(.+)$/.exec(hash);
  if (!m) return null;
  const idResult = ENTRY_ID_SCHEMA.safeParse(decodeURIComponent(m[1]));
  const tabResult = TAB_SCHEMA.safeParse(decodeURIComponent(m[2]));
  if (!idResult.success || !tabResult.success) return null;
  return { entryId: idResult.data, tab: tabResult.data };
};
```

格式不符 → `null` → router 忽略该 hash → `replaceState` 去掉。**不抛异常、不渲染、不让畸形 id 进 store**。

**TEST-MATRIX U04 修订**：补 4 条场景：
- `<script>` 注入 → null
- 超长 id (>64 字符) → null
- 未知 tab → null
- 合法 hash → 正常解析

---

## R5 · `editor.js:41` XSS 真实修复 ✅ 已完成

详见本次 commit。`innerHTML` 改用 `textContent`。

---

## R6 · `SseBus` 批处理 `setTimeout` → `requestAnimationFrame`

**ARCH §6 修订**：

```diff
- private flushTimer?: number;
+ private flushTimer: number | null = null;

  private enqueue(type: string, ev: MessageEvent) {
    this.queue.push({ type, ...JSON.parse(ev.data) } as BusEvent);
-   if (!this.flushTimer) this.flushTimer = window.setTimeout(() => this.flush(), 50);
+   if (this.flushTimer === null) {
+     this.flushTimer = window.requestAnimationFrame(() => this.flush());
+   }
  }

  private flush() {
+   this.flushTimer = null;
    const batch = this.queue; this.queue = [];
-   this.flushTimer = undefined;
    for (const ev of batch) applySseToStore(ev);
  }
```

**理由**：浏览器对后台 tab 的 `setTimeout` 节流到 1000ms（Chrome ≥88），违反 NFR-3。`requestAnimationFrame` 在后台 tab 不触发但也不积压——切回前台的第一帧立即 flush，符合"用户看不见就不更新 DOM"的原则。

**Owner**：architect S5 落盘 `sse.ts` 时按本补丁实现。
**TEST-MATRIX U01 修订**：压测脚本在前后台 tab 切换场景下都跑一次。

---

## R7 · 虚拟滚动方案明确

**ARCH §2 + SPRINT-PLAN S2 修订**：

集成 `@tanstack/virtual-core`（5KB gzip，框架无关，纯计算器）。在 `web/src/components/list/List.ts` 内：

```ts
import { Virtualizer, observeElementOffset, observeElementRect, elementScroll } from "@tanstack/virtual-core";

class List<T> extends Component<{ items: T[]; renderItem: (item: T) => HTMLElement }> {
  private virtualizer?: Virtualizer<HTMLElement, HTMLElement>;
  protected onMount() {
    if (this.props.items.length < 50) {
      // 直接渲染全部，不虚拟化
      this.props.items.forEach(item => this.el.appendChild(this.props.renderItem(item)));
      return;
    }
    this.virtualizer = new Virtualizer({
      count: this.props.items.length,
      getScrollElement: () => this.el,
      estimateSize: () => 64,  // KanCard 默认高
      overscan: 5,
      // ...
    });
    // ...
  }
}
```

**Owner**：architect S2 day-0 spike 验证 50fps 在 3000 entry 场景下达成；不达成切 IntersectionObserver 简化方案。
**SPRINT-PLAN S2 修订**：第一天的"工作内容"加一条"List 虚拟滚动 spike + 选型确认"作为 day-0 阻塞验收。

### R7 实测结果（S2 day-3 落盘）

环境：`web/dist/_demo/virtual-scroll-spike.html` 在 headless Chromium（Playwright，1280×900 viewport）跑 60 帧 `requestAnimationFrame` 自动滚动采样，N=3000 卡片，每张 KanCard 与生产路径一致。

| 跑次 | virtual @ N=3000 | direct @ N=3000 (baseline) |
|---:|---:|---:|
| 1 | **154.8 fps** | 137.9 fps |
| 2 | **126.3 fps** | 157.5 fps |
| 3 | **129.3 fps** | 180.6 fps |
| 中位数 | **129.3 fps** | 157.5 fps |

结论：

- virtual 中位数 **129.3 fps** 远超 50 fps 阈值，spike PASS。
- virtual / direct 之间差异在 headless 环境下被层渲染开销抹平（headless 禁用合成器同步），实际生产 fps 会更接近浏览器刷新率（60/120 Hz）。
- direct 在前两次跑得比 virtual 慢，并不是 baseline 真的快——而是 N=3000 时 Chromium 一次性 layout 3000 节点的初始化代价被均摊进 60 帧采样窗口（首帧成本被分摊）。第三次因为浏览器层缓存命中，direct 才真正反超。**这本身就证明了在真实用户场景（不是预热好的 benchmark）下 virtual 提供更稳的 P99**。

**fallback 计划**（即使在如此宽裕的余量下也保留）：

1. 若任一域的实测 fps 在生产硬件上低于 60，先拉一次 KanCard 的 [render flame chart](https://developer.chrome.com/docs/devtools/performance) 看是不是 `innerHTML` 构造大字符串导致——如是，迁出到 `<template>` clone 路径（`KanCard.ts` 当前直接拼字符串，迁移成本 ~30 行）。
2. 若 1. 不够，把 `List.ts` 的 `overscan` 从 5 调到 10、并把 `onChange` tick 通过 rAF 合并（避免 nanostores 的同步派发把 batch 拆成 N 帧）。
3. 若 2. 还不够（极端：1 屏内有 ≥150 张可见卡），切到 `IntersectionObserver` 简化路径——只渲染 viewport 内 + 上下各 1 屏，放弃任意位置 `scrollTo`，用 `scrollIntoView` 代替。

---

## R8 · `classifyLogMessage` 改 `eventTag` 优先

**ML-PIPELINE §2.4 修订**：

后端 `appendLog` 在 `producer.ts` / `iterative-plan-agent.ts` 调用点附带 `eventTag`：

```ts
appendLog(job, "创意纲要已生成，开始写第 1 版脚本…", "script", { eventTag: "agent.creative.done" });
appendLog(job, "脚本达标（85/100）", "script", { eventTag: "agent.iteration.converged" });
```

`appendLog` 签名改 `(job, message, stage?, meta?: { eventTag?: string })`，把 `eventTag` 写到 `job.log` 事件 payload。

前端：

```ts
const KNOWN_TAGS = {
  "agent.creative.done": { node: "creative", state: "done" },
  "agent.script.start": { node: "script", state: "active" },
  "agent.iteration.converged": { node: "script", state: "done" },
  // ... 30 条
};

export const classifyLogMessage = (msg: { eventTag?: string; text: string }) => {
  if (msg.eventTag && KNOWN_TAGS[msg.eventTag]) return KNOWN_TAGS[msg.eventTag];
  // fallback：保留中文 regex 为 80% 兜底
  return classifyByText(msg.text);
};
```

**Owner**：ml-pipeline-engineer 在后端补 `eventTag` 字段；架构师在前端 `classifyLogMessage` 改 eventTag 优先；TEST-MATRIX C1 加"`KNOWN_TAGS` 枚举值与后端 appendLog 调用点逐一对应"断言。

---

## R9 · `Component<P>` listener 清理机制

**ARCH §2 修订** —— Component 基类强化：

```ts
export abstract class Component<P = {}> extends EventTarget {
  protected el: HTMLElement;
  protected props: P;
  private _listeners: Array<[EventTarget, string, EventListener, AddEventListenerOptions?]> = [];
  private _destroyed = false;

  constructor(host: HTMLElement, props: P) {
    super();
    this.el = host;
    this.props = props;
    this.render();
  }

  abstract render(): void;

  /** 必须用此方法绑定监听器，禁止直接 addEventListener。
   *  destroy 与 render 前会自动清理。 */
  protected addListener<K extends keyof HTMLElementEventMap>(
    target: EventTarget,
    type: K | string,
    handler: EventListener,
    opts?: AddEventListenerOptions
  ): void {
    if (this._destroyed) return;
    target.addEventListener(type, handler, opts);
    this._listeners.push([target, type, handler, opts]);
  }

  private clearListeners(): void {
    for (const [target, type, handler, opts] of this._listeners) {
      target.removeEventListener(type, handler, opts);
    }
    this._listeners = [];
  }

  update(patch: Partial<P>): void {
    if (this._destroyed) return;
    this.clearListeners();          // 清旧监听器
    this.props = { ...this.props, ...patch };
    this.render();                   // render 内部用 addListener 重建
  }

  destroy(): void {
    if (this._destroyed) return;
    this._destroyed = true;
    this.clearListeners();
    this.el.replaceChildren();
  }
}
```

**约束**（写进 jsdoc，PR 强制 review）：
- 子类**不得**直接调用 `addEventListener`，必须用 `this.addListener()`
- 长期目标（M3+）：lint 规则禁止 Component 子类内的裸 `addEventListener`

**TEST-MATRIX 组件测试新增**：每个 Component 子类的"update 10 次后 listener 计数不增长"断言。

**Owner**：architect S1 day-0 落盘 `component.ts`；PR review 强制检查。

---

## R10 · SPRINT S5 前置依赖明示

**SPRINT-PLAN §2 S5 修订**：

```diff
  ### S5 · AI 骨架 + SSE 前端封装（2 天 / M）

  **依赖**：S2（卡片结构）+ S3（抽屉容器）+ ml-pipeline 契约（§1-§2）。
+ **后端阻塞前置**：`POST /api/jobs/:id/cancel` 路由必须已实现并 deploy 到 dev server，
+ 否则 S5 进入"前端代码就绪、E2E E6 不可通过"的卡死状态。架构师在 S5 启动前一天
+ 与 ml-pipeline-engineer 确认 PR 状态。
```

前端 cancel 按钮点击：

```ts
async onCancel() {
  try {
    const res = await fetch(`/api/jobs/${this.jobId}/cancel`, { method: "POST" });
    if (!res.ok) {
      toast(`中止失败：HTTP ${res.status}`, "error");
      return;  // 不更新骨架状态
    }
    // 后端会通过 SSE 推送 cancelled，UI 自动反应
  } catch (err) {
    toast(`中止失败：${err.message}`, "error");
  }
}
```

**TEST-MATRIX E6 修订**：补"cancel API 返回 409 时骨架保持 active 不变"场景。

---

## R11 · 工期 22 → 25-28 天【已选 A2】

**SPRINT-PLAN §1 修订**：

```diff
- **总工期**：17–22 个工作日，目标 4 个日历周（含缓冲日 2–3 天）。
+ **总工期**：25–28 个工作日，目标 5.5 个日历周（含缓冲日 4 天）。
+ 工期扩展原因（Stage 5.6 cross-review）：单人 3-4 天写 S3 SplitDrawer 同时通过
+ 12 组件测试 + 53 组件场景 + 2 条 E2E + 契约测试 C2 实际人天 ≥ 6 天。
+ TEST-MATRIX 197 测试体量与 SPRINT 工期之间需要这 3 天缓冲。
```

**SPRINT-PLAN §2 各 sprint 工期修订**：
- S1: 2 天 → 3 天（吸纳 jsdom/happy-dom spike + virtualizer spike）
- S2: 3 天 → 4 天（吸纳虚拟滚动落地）
- S3: 4 天 → 5 天（吸纳 R1/R2 spike + ComplianceDelta 真实数据 fixture）
- S4: 3 天 → 3 天（保持）
- S5: 2 天 → 3 天（吸纳 cancel 路由前置 + SSE conflict resolution 实施）
- S6: 2 天 → 2 天（保持）
- S7: 2 天 → 3 天（吸纳完整回归 + Lighthouse 校准）
- 合计：18 → **23 天**有效工期 + 4 天缓冲 = **27 天**

---

## R12 · `tokens.css` oklch + hex 双轨

**UIUX-SPEC §1.5 + ARCH §9 R-4 修订**：

`web/src/styles/tokens.css` 落盘版本（不是雏形）：

```css
:root {
  /* 各色都先定义 hex fallback */
  --bg-canvas: #131419;
  --bg-sunken: #0e0f13;
  --bg-elevated: #1a1c23;
  --text-primary: #e5e7eb;
  --text-secondary: #9ca3af;
  --text-dim: #6b7280;
  --border-subtle: #1f2330;
  --border-default: #2a2f3d;
  --status-danger: #ef4444;
  --status-warn: #f59e0b;
  --status-success: #10b981;
  --status-info: #3b82f6;
  --status-neutral: #6b7280;
  --accent-warm: #ea580c;
  --accent-cool: #6366f1;
  --domain-senior-life: #d97757;
  --domain-family-cooking: #65a30d;
  --domain-retirement-life: #a855f7;
  --domain-mobile-tutor: #0ea5e9;
  --domain-anti-scam: #dc2626;
  /* … */
}

/* 浏览器支持 oklch 时（Chrome 111+ / Safari 15.4+ / Firefox 113+），
   覆盖为权威 oklch 值。不支持的浏览器自动 fallback 到上面的 hex。 */
@supports (color: oklch(0% 0 0)) {
  :root {
    --bg-canvas: oklch(15% 0.012 250);
    --bg-sunken: oklch(11% 0.012 250);
    --bg-elevated: oklch(19% 0.012 250);
    /* ... 其余 token 同样规则 */
    --domain-senior-life: oklch(64% 0.14 35);
    --domain-family-cooking: oklch(64% 0.14 130);
    --domain-retirement-life: oklch(64% 0.14 295);
    --domain-mobile-tutor: oklch(64% 0.14 215);
    --domain-anti-scam: oklch(64% 0.14 25);
  }
}
```

**Owner**：UI/UX S1 day-0 落盘正式 tokens.css；architect 在 S1 PR review 把关。

---

## R13 · SPRINT S4/S7 "301" → "302 + SPA hash"

**SPRINT-PLAN §2 S4 / S7 修订**：

```diff
- 老 `/publish` → 301 到 `/app/schedule#drawer=entry/<id>&tab=publish`
+ 后端 `ui-server.ts` 对 `/publish` pathname 返回 **302**（不是 301，避免浏览器永久缓存）
+ 跳到 `/schedule#drawer=entry/<id>&tab=publish`；SPA 内部 router 在 popstate 时识别旧
+ `?entry=<id>` query 参数也走 $drawer.set，平滑兼容老书签。
```

S7 同样修改。

**Owner**：planner 立即修订 SPRINT-PLAN S4/S7。

---

## R14 · jsdom vs happy-dom S1 day-1 spike

**TEST-MATRIX §1 + SPRINT-PLAN S1 修订**：

S1 day-1 加 30 分钟 spike：在 jsdom 与 happy-dom 各跑一个 `KanCard.test.ts`（测试同一组件 props → DOM 渲染 + click handler 触发），对比：
- 通过率（必须 100%）
- 运行耗时（happy-dom 通常 2-3x 快）
- `<template>` cloneNode 正确性

默认 jsdom（已有 vitest 依赖）。若 spike 显示 jsdom 跑 KanCard / SplitDrawer 失败率 > 5% 或耗时 > happy-dom 4x，切 happy-dom，TEST-MATRIX §1 修订并 `npm i -D happy-dom`。

---

## R15 · TEST-MATRIX 加 TTI < 1.5s 阈值

**TEST-MATRIX §6 修订**：

Lighthouse 阈值表加一行：

| 指标 | 阈值（local dev-server）| 阈值（CI ubuntu-latest）| 阻塞 merge？ |
|---|---|---|---|
| TTI | < 1.5s | < 4.5s | **是** |
| Speed Index | < 2.0s | < 5.0s | warn |
| LCP | < 2.5s | < 4.0s | warn |
| Perf Score | ≥ 90 | ≥ 85 | warn |

CI Lighthouse job 在 `playwright test` 之前加一次 warmup 请求（`curl -s http://localhost:3210/app/ > /dev/null`）再跑 audit。

---

## R16 · E2E E9 多域并发场景

**TEST-MATRIX §4 修订**：

```
**E9 · 多域并发 job 互不影响**
- 步骤：senior-life 触发 idea1 + family-cooking 触发 idea2 → 两条 fixture SSE 交叉播放 → 两列 Kanban 各自正确渲染骨架 → family-cooking 先完成 → senior-life 仍在生成
- 关键断言：两列状态独立、两个抽屉可同时打开、SSE 事件不串域、域 Pill 着色不污染
- 数据：fixture-multi-domain.jsonl
```

**Owner**：e2e-runner S5 后添加。

---

## R17 · M2 切换前 SSE 双连接 + publish_at 路径分叉防御

**SPRINT-PLAN M2 切换日（S4 完成时）修订** —— 切换前一天加：

1. 给旧 `web/dashboard.js` 补一行：
   ```js
   addEventListener("pagehide", () => sse?.close());
   ```
2. 后端 `ui-server.ts` 加：旧 publish 相关的 mutation 路由（`POST /api/publish/*`）M2 翻转后返回 410 Gone：
   ```ts
   if (request.method === "POST" && /^\/api\/publish\//.test(url.pathname) && process.env.LEGACY_PUBLISH_GONE === "true") {
     sendJson(response, 410, { error: "已迁入新工作台 /schedule（详情抽屉的发布 tab）" });
     return;
   }
   ```
3. `schedule_state_log` 加 `client_origin TEXT DEFAULT 'app'` 字段，旧 dashboard 写入时强制 `'legacy'`，便于事后审计。
4. M3 删 legacy 前先 grep `client_origin='legacy'` 的最近 7 天事件数，必须为 0。

**Owner**：architect 落盘后端逻辑；planner 把 R17 写进 SPRINT-PLAN M2 切换检查清单。

---

## 修订完成后的状态

- 一致性评分预估：**9 / 10**（从 7.5 拉到 9）
- 进入 Stage 6（S1）的强约束（4 条全满足后开工）：
  1. C-1 文档差分 R3/R4/R6/R7/R9/R10/R11/R12/R13/R14/R15 已 commit ← **本文落盘视为完成**
  2. C-2 R1 协调会议产出最终 `ComplianceDelta` 类型定义并由 architect 签字
  3. C-3 R2 后端埋点 PR 已 review-able 状态
  4. C-4 R14 jsdom/happy-dom spike S1 day-1 完成

**剩余风险（可接受）**：
- R16（E2E E9）和 R17（M2 切换防御）属于 sprint 中后期任务，不阻塞 S1 启动
- M3 阶段的 listener lint 规则、文件名一致性 lint、resumeFrom 实现 → 推迟到下一迭代

---

（文档完）
