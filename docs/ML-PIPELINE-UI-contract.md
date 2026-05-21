# ML Pipeline UI 数据契约

> 版本：v1.0  
> 面向读者：前端工程师、后端埋点修复同事  
> 关联文档：PRODUCT-SPEC-channel-studio.md §7、UIUX-SPEC-channel-studio.md §5  
> 状态：**实施真源**——本文档与后端代码有任何不一致，以本文档为准，修后端。

---

## 1. 五步骨架数据契约

### 1.1 背景：后端七阶段 vs. 前端五节点

`job-state.ts`（第 19 行）定义了七个后端流水线阶段（`PipelineStage`）：

```
topic → script → voiceover → images → tts → render → review
```

UI/UX §5.1 要求前端呈现五节点骨架。映射关系如下（后端→前端合并规则）：

| 后端 PipelineStage | 前端 SkeletonNode | 合并说明 |
|---|---|---|
| `topic` | （预满足，不显示） | UI 提交时 topic 已确认，跳过 |
| `script` | `script` | 1:1 |
| `voiceover` | `script` | voiceover 是脚本精修，归入 script 节点子事件 |
| `images` | `assets` | 图片+TTS 合并为 assets 节点 |
| `tts` | `assets` | 同上 |
| `render` | `render` | 1:1 |
| `review` | （合规节点在 script 完成后触发，review 是终态锁） | 合规独立为节点 3，review 状态不渲染骨架节点 |

前端新增 `creative` 节点对应 `agent.brief` 完成前的 LLM 创意纲要阶段（后端没有单独的 PipelineStage，只有 trace 事件和 `appendLog` 消息）。

### 1.2 TypeScript 类型定义

以下类型可直接落盘到 `src/lib/pipeline-skeleton.ts`：

```typescript
// ── 节点与状态枚举 ───────────────────────────────────────────────────────────

export type SkeletonNode =
  | "creative"    // agent.brief 前 — LLM 创意 brief
  | "script"      // iterative-plan-agent 主循环
  | "compliance"  // validatePlan + domain-drift.scanDomainDrift
  | "assets"      // 图片生成 + TTS 生成
  | "render";     // Remotion 渲染 → MP4

export type NodeState =
  | "pending"    // 未开始，图标 dim 灰
  | "running"    // 进行中，图标 pulse cool
  | "succeeded"  // 完成，图标 success 绿
  | "failed"     // 失败，图标 danger 红
  | "blocked";   // 合规拦截导致等待人工介入（仅 compliance 节点使用）

// ── 单节点状态 ───────────────────────────────────────────────────────────────

export type NodeStatus = {
  node: SkeletonNode;
  state: NodeState;
  /** 节点开始时间（Unix ms），用于计算耗时 */
  startedAt?: number;
  /** 节点完成时间（Unix ms） */
  finishedAt?: number;
  /** 耗时（ms），finishedAt - startedAt，前端派生无需后端计算 */
  durationMs?: number;
  /** 当前子事件文本，直接渲染在节点右侧（最多 24 字） */
  lastEventLabel?: string;
  /** 失败时的错误简述（1 行，给用户看） */
  errorSummary?: string;
  /** 子事件列表（最多保留 8 条，用于 trace tab 展示） */
  subEvents: SkeletonSubEvent[];
};

// ── 子事件（单条 agent 事件的 UI 化表示）────────────────────────────────────

export type SkeletonSubEvent = {
  /** Unix ms */
  at: number;
  /** 给用户看的一行中文，15 字以内 */
  label: string;
  /** 是否属于警告性事件（如 agent.cta-banned / agent.bridge-missing） */
  isWarning?: boolean;
};

// ── 全局骨架状态（UI 持有的完整状态树）──────────────────────────────────────

export type SkeletonState = {
  jobId: string;
  /** 当前正在进行的节点；null 表示尚未开始或已全部完成 */
  activeNode: SkeletonNode | null;
  /** 所有 5 个节点的状态数组，顺序固定 */
  nodes: NodeStatus[];
  /** 0–100，由 activeNode 位置 × 各节点权重派生，前端计算 */
  progressPct: number;
  /** 是否有任意节点处于 failed 状态 */
  hasFailed: boolean;
  /** 是否可以中止（仅 creative/script 阶段为 true） */
  cancellable: boolean;
};

// ── 增量事件（SSE 推送的每条事件翻译结果）──────────────────────────────────

export type SkeletonEvent = {
  /** 来源 SSE 事件类型 */
  source: "job.log" | "job.snapshot" | "job.stage" | "trace";
  /** 触发节点转移（null 表示仅添加子事件，不转移状态） */
  nodeTransition?: {
    node: SkeletonNode;
    newState: NodeState;
  };
  /** 追加到某节点的子事件 */
  subEvent?: {
    node: SkeletonNode;
    event: SkeletonSubEvent;
  };
};
```

**进度百分比权重（前端派生，不走后端）**：

| 节点 | 完成时累计 progressPct |
|---|---|
| creative | 15% |
| script | 50% |
| compliance | 60% |
| assets | 85% |
| render | 100% |

节点处于 `running` 时，progressPct 在前后两档之间做线性插值（基于 `startedAt` 到当前时间与预估耗时的比例）。预估耗时写死在前端常量里（creative=10s, script=30s, compliance=2s, assets=30s, render=15s）。

---

## 2. SSE 事件→骨架状态翻译层

### 2.1 架构说明

后端 `event-bus.ts`（第 13–44 行）定义了 5 种 SSE 事件类型：`job.snapshot` / `job.stage` / `job.log` / `job.removed` / `stats`。`lifecycle.ts`（第 114–138 行）的 `appendLog` 函数在每次 `onProgress` 回调时同时 emit `job.log` + `job.snapshot`。

**关键架构现实**：trace 事件（`agent.hook-variant` / `agent.cta-banned` 等）当前**只写文件**（`out/traces/*.trace.json`），不走 SSE。详见 §2.3 的重构建议。

### 2.2 详细映射表

前端翻译层入口函数签名：

```typescript
// 伪代码启发函数（见 §2.4）
function classifySSEEvent(event: BusEvent, currentState: SkeletonState): SkeletonEvent | null
```

**映射表（最少 20 行）**：

| SSE 事件类型 | 关键字段 / 值 | 骨架节点 | 节点转移动作 | 子事件文本（给用户看） |
|---|---|---|---|---|
| `job.log` | `stage="script"`, message 含 `"准备创作脑暴"` | `creative` | `pending → running` | 正在写创意纲要… |
| `job.log` | `stage="script"`, message 含 `"创意纲要已生成"` | `creative` | `running → succeeded` / `script → running` | 创意纲要完成 |
| `job.log` | `stage="script"`, message 含 `"第 1 版脚本草稿完成"` | `script` | — | 初版草稿完成，评估中 |
| `job.log` | `stage="script"`, message 含 `"第 N 轮评估"` | `script` | — | 第 N 轮评估：得分 XX/100 |
| `job.log` | `stage="script"`, message 含 `"根据…建议重写"` | `script` | — | 正在重写第 N 版… |
| `job.log` | `stage="script"`, message 含 `"脚本达标"` | `script` | `running → succeeded` / `compliance → running` | 脚本达标，进入合规检查 |
| `job.log` | `stage="script"`, message 含 `"旁白偏短"` | `script` | — | ⚠ 旁白过短，正在扩写 |
| `job.snapshot` | `stages.script.state = "succeeded"` | `script` | `running → succeeded` | — |
| `job.snapshot` | `stages.script.state = "running"` | `script` | `pending → running` | — |
| `job.snapshot` | `stages.images.state = "running"` | `assets` | `compliance → succeeded` / `assets → running` | 正在生成场景图片 |
| `job.snapshot` | `stages.tts.state = "running"` | `assets` | — | 正在合成配音音频 |
| `job.snapshot` | `stages.render.state = "running"` | `render` | `assets → succeeded` / `render → running` | 开始 Remotion 渲染 |
| `job.snapshot` | `stages.render.state = "succeeded"` | `render` | `running → succeeded` | 成片渲染完成 |
| `job.snapshot` | `status = "plan_ready"` | `compliance` | `compliance → succeeded`（资产待单独触发） | 脚本已就绪，等待生成资产 |
| `job.snapshot` | `status = "review_ready"` | `assets` | `assets → succeeded` | 素材已就绪，等待复核 |
| `job.snapshot` | `status = "failed"` | （当前 activeNode） | `running → failed` | 任务失败，查看详情 |
| `job.stage` | `stage="script"`, `state="running"` | `script` | `pending → running` | — |
| `job.stage` | `stage="render"`, `state="succeeded"` | `render` | `running → succeeded` | 渲染完成 |
| `job.log` | message 含 `"任务已取消"` | （当前 activeNode） | `running → failed`（cancelled 子态） | 已中止 |
| `job.log` | `stage="images"`, message 含 `"图片"` / `"Seedream"` | `assets` | `compliance → succeeded` / `assets → running` | 正在生成图片… |
| `job.log` | `stage="tts"`, message 含 `"配音"` / `"TTS"` | `assets` | — | 正在合成 TTS 音频… |
| `job.log` | message 含 `"发布包已生成"` | `render` | — | 发布包就绪 |

**compliance 节点特殊处理**：后端当前没有单独 emit compliance 阶段的 SSE 事件（见 §5 补齐清单）。前端通过 `script → succeeded`（即收到 `plan_ready` 或 `stages.script.state=succeeded`）隐式推断 compliance 完成并进入下一步。若后端日后补 `compliance.applied` 事件，前端可精准感知 block/soften 数量。

### 2.3 trace 事件升级建议

**现状**：`iterative-plan-agent.ts` 的 `trace?.log("agent.hook-variant", ...)` 等调用只写 `out/traces/*.trace.json`，通过 `TraceWriter`（`src/lib/trace.ts`）落盘，不走 `event-bus.bus.emit()`。

**建议**（渐进式，三档）：

| 档位 | 改动 | 效果 |
|---|---|---|
| **推荐：档位 B（渐进）** | 在 `lifecycle.ts` 的 `appendLog` 里解析 `onProgress` 消息，从中提取已有的中文化 agent 事件摘要，走现有 `job.log` SSE 推送 | 零破坏性改动，前端已能消费 `job.log` |
| 档位 A（最小改动） | 不改，前端在 trace tab 里提供"加载 trace 文件"按钮，用户主动查看 | 骨架骨架子事件永远空 |
| 档位 C（理想状态） | `TraceWriter.log()` 同时调用 `bus.emit({type:"job.trace", ...})`，前端订阅新事件类型 | 精准子事件实时动画，需前后端协调改动 |

**当前阶段建议实施档位 B**——已有的 `onProgress` 回调字符串（如 `"第 1 轮评估：得分 85/100，2 条建议待修订。"` — `iterative-plan-agent.ts` 第 527 行）完整包含了 agent 评分信息，通过 `appendLog → job.log SSE` 已能送达前端。

### 2.4 `classifyLogMessage` 伪代码

```typescript
type ClassifyResult = {
  node: SkeletonNode;
  uiEvent: string;  // 给用户看的 15 字以内文本
  isWarning: boolean;
};

function classifyLogMessage(
  stage: string,
  text: string
): ClassifyResult {
  // 创意纲要阶段
  if (/准备创作脑暴|创意纲要/.test(text))
    return { node: "creative", uiEvent: text.slice(0, 18) + "…", isWarning: false };

  // 脚本迭代阶段
  if (/第.+轮评估|得分/.test(text))
    return { node: "script", uiEvent: extractScore(text), isWarning: false };
  if (/旁白偏短|过短/.test(text))
    return { node: "script", uiEvent: "旁白过短，正在扩写", isWarning: true };
  if (/脚本达标|收敛/.test(text))
    return { node: "script", uiEvent: "脚本达标", isWarning: false };

  // 合规阶段（当前需从 snapshot 中推断，见 §5 补齐项）
  if (/合规|compliance|软化|拦截/.test(text))
    return { node: "compliance", uiEvent: "合规检查中…", isWarning: /拦截|block/.test(text) };

  // 资产阶段
  if (/图片|Seedream|image/.test(text))
    return { node: "assets", uiEvent: "生成场景图片", isWarning: false };
  if (/tts|配音|音频/.test(text))
    return { node: "assets", uiEvent: "合成配音音频", isWarning: false };

  // 渲染阶段
  if (/渲染|remotion|render|成片/.test(text))
    return { node: "render", uiEvent: "渲染输出中…", isWarning: false };

  // 默认归入当前 activeNode，不触发转移
  return { node: "script", uiEvent: text.slice(0, 18), isWarning: false };
}
```

---

## 3. 合规 diff UI 数据契约

### 3.1 现有后端数据位置

- `draft.domainCompliance.flags[]` — `ComplianceFlag[]`，定义在 `src/lib/compliance/engine.ts`（第 47–56 行）。每条含：`fieldPath`, `ruleId`, `severity`（block/soften/warn）, `matchedText`, `reason`, `suggestion?`。
- `draft.domainCompliance.rewrites` — `Record<string, string>`（fieldPath → 重写后文本）。`soften` 规则触发后自动填充（engine.ts 第 75 行）。
- `draft.domainDrift.warnings[]` — `DomainDriftReport.warnings[]`，定义在 `src/lib/compliance/domain-drift.ts`（第 24–33 行）。每条含：`term`, `sceneId`, `field`, `owningDomainId`。

### 3.2 前端合并数据结构

前端需要的是**一个平坦数组**，将以上三个来源合并，每条告诉 UI"哪个字段、改了什么、什么严重度"：

```typescript
// 落盘位置：src/lib/compliance-delta.ts（后端聚合辅助）
// 或者纯前端从 snapshot 解析

export type ComplianceDeltaSeverity = "block" | "soften" | "warn" | "drift";

export type ComplianceDelta = {
  /** 字段路径，如 "scenes[2].voiceover" / "title" */
  fieldPath: string;
  severity: ComplianceDeltaSeverity;
  /** 原文（命中合规规则的原始文本） */
  before: string;
  /** 重写后文本；block / warn / drift 无此字段（undefined） */
  after?: string;
  /** 规则 ID（来自 ComplianceFlag.ruleId）或 drift 描述（如 "foreign-term:分格药盒"） */
  rule: string;
  /** 给用户看的 1 行中文原因，≤ 30 字 */
  reason: string;
  /** 来源：合规引擎 or drift 扫描器 */
  source: "compliance" | "drift";
};
```

### 3.3 后端聚合辅助函数签名

建议在 `src/lib/compliance/delta-aggregator.ts` 新增（后端 Stage 6 工单）：

```typescript
import type { ComplianceReport } from "./engine";
import type { DomainDriftReport } from "./domain-drift";
import type { ComplianceDelta } from "./compliance-delta";

/**
 * 将 validatePlan() 输出的 ComplianceReport 和
 * scanDomainDrift() 输出的 DomainDriftReport 合并为
 * 前端可直接消费的 ComplianceDelta[]。
 *
 * 调用点：producer.ts prepareVideoDraft() 完成后，将结果写入
 * draft.complianceDeltas，随 job.snapshot 下发给前端。
 */
export function aggregateComplianceDeltas(
  complianceReport: ComplianceReport,
  driftReport: DomainDriftReport
): ComplianceDelta[];
```

**聚合逻辑**：

1. 遍历 `complianceReport.flags`，对每条 flag：
   - `severity === "soften"` 且 `complianceReport.rewrites[flag.fieldPath]` 存在：生成 `{severity:"soften", before: flag.matchedText, after: rewrites[fieldPath], ...}`
   - `severity === "block"`：生成 `{severity:"block", before: flag.matchedText, after: undefined, ...}`
   - `severity === "warn"`：生成 `{severity:"warn", before: flag.matchedText, after: undefined, ...}`
2. 遍历 `driftReport.warnings`，每条生成 `{severity:"drift", fieldPath: "${warning.sceneId}.${warning.field}", before: warning.term, rule: "foreign-term:" + warning.term, reason: "该词汇属于 " + warning.owningDomainId + " 域，请人工确认", source: "drift"}`。

### 3.4 UI 渲染对照

| severity | 视觉样式 | 原文处理 | 改后文本 |
|---|---|---|---|
| `block` | `--status-danger` 实色胶囊 | 整段替换为红色 `[已被合规拦截]` | 无，等待人工改写 |
| `soften` | `--status-warn` 下画线 | strikethrough | warn underline 黄色 |
| `warn` | `--status-warn` 空心徽标 | 原文保留，段尾追加警告行 | 无 |
| `drift` | `--status-neutral` 斜体小字 | 原文保留，段尾追加灰色提示 | 无 |

---

## 4. AI 中止语义实现

### 4.1 后端现状

`pipeline.ts`（第 61–62 行）：`job.abortController = new AbortController()`，在每个 runner 开始时创建。`throwIfCancelled(job)`（第 92、107 行）在关键步骤间检查 `signal.aborted`。

**当前问题**：没有 HTTP 路由暴露"中止"操作。中止只能通过服务器内部逻辑触发，前端无路可走。

### 4.2 需要新增的 HTTP 路由

```
POST /api/jobs/:id/cancel
```

**处理逻辑**（在 `src/scripts/ui-server/routes/` 新增 `cancel.ts`）：

```typescript
// 1. 查找 job
const job = jobs.get(id);
if (!job) return res.status(404).json({ error: "job not found" });

// 2. 检查是否可中止（仅允许在 creative/script 阶段，即 status=running
//    且 stages.images.state=pending）
const assetsStarted =
  job.snapshot.stages.images.state !== "pending" &&
  job.snapshot.stages.images.state !== "skipped";
if (assetsStarted) {
  return res.status(409).json({ error: "资产生成已开始，无法中止" });
}

// 3. 触发 AbortController
job.abortController?.abort();

// 4. 更新状态（lifecycle.ts setJobStatus 已处理 cancelled 态的 SSE 广播）
setJobStatus(job, "cancelled");
appendLog(job, "用户已手动中止生成。");

res.json({ ok: true });
```

### 4.3 前端 UX 行为

- **按钮可见条件**：`job.status === "running"` 且 `snapshot.stages.images.state === "pending"` — 即当前正在 creative 或 script 节点。
- **按钮消失条件**：`snapshot.stages.images.state` 转为 `"running"` 后，按钮从 DOM 移除（不置灰）。
- **点击后反馈**：即时在卡片骨架上将当前 activeNode 置为 `failed`（cancelled 子态），右侧文字显示"已中止"，卡片左侧 bar 改为 `--status-neutral` 虚线。

### 4.4 中止状态转移表

| 当前 activeNode | 后端 stage | 可否中止 | 中止后 job.status | 中止后 NodeState | 落地态说明 |
|---|---|---|---|---|---|
| `creative` | script（running） | **可以** | `cancelled` | `creative → failed` | 脚本未生成，任务丢弃 |
| `script` | script（running） | **可以** | `cancelled` | `script → failed` | 同上 |
| `compliance` | script（succeeded）→images（pending） | **可以** | `cancelled` | `compliance → failed` | 合规推断中，尚未生成资产 |
| `assets` | images 或 tts（running） | **不可以** | — | — | 返回 409，按钮消失 |
| `render` | render（running） | **不可以** | — | — | 同上 |
| `failed` 态 | 任意 | **不可以** | — | — | 按钮替换为「重试」 |

---

## 5. 埋点补齐清单

以下 8 条后端埋点**当前缺失或不完整**，需要在 Stage 6 实施。每条给出事件名、payload shape、触发点（文件:行号建议）。

### E1. `compliance.applied`（最高优先级）

**问题**：合规结果（block/soften/warn 数量）目前只在 `draft.domainCompliance` 里，不走 SSE。前端 compliance 节点永远看不到"到底改了几条"。

```typescript
// 触发点：src/lib/producer.ts — prepareVideoDraft() 完成 validatePlan() 后
bus.emit({
  type: "job.trace",  // 新增 BusEvent 类型，或复用 job.log
  jobId,
  name: "compliance.applied",
  payload: {
    blockCount: report.blockingCount,     // number
    softenCount: report.softenCount,      // number
    warnCount: report.warnCount,          // number
    driftCount: driftReport.totalHits,    // number
    passed: report.passed,                // boolean
    deltaCount: deltas.length             // number（聚合后）
  }
});
```

**前端映射**：收到此事件后，compliance 节点 `running → succeeded`（passed=true）或 `running → blocked`（passed=false, blockCount > 0），子事件文本 `"合规检查：软化 N 条 / 警告 M 条"`。

### E2. `compliance.blocked`

**问题**：`block` 级规则命中时，前端当前无感知。

```typescript
// 触发点：同上，blockingCount > 0 时追加
bus.emit({
  type: "job.trace",
  jobId,
  name: "compliance.blocked",
  payload: {
    ruleIds: report.flags.filter(f => f.severity === "block").map(f => f.ruleId),  // string[]
    fieldPaths: report.flags.filter(f => f.severity === "block").map(f => f.fieldPath)  // string[]
  }
});
```

**前端映射**：compliance 节点进入 `blocked` 态，显示 `⚠ N 条内容需人工改写，自动重写不可用`。

### E3. `agent.hook-variant`（升级为 SSE）

**现状**：`iterative-plan-agent.ts` 第 371–374 行只写 trace 文件。

```typescript
// 改造：在 trace?.log() 之后追加（或改造 TraceWriter 让其同时 emit）
bus.emit({
  type: "job.trace",
  jobId,
  name: "agent.hook-variant",
  payload: {
    hookVariantId: string,        // 选中的 hook 变体 ID
    topic: string,                // idea 前 60 字
    domainId: string              // 当前域 ID
  }
});
// 触发点：src/lib/iterative-plan-agent.ts — 第 371 行 trace?.log("agent.hook-variant") 之后
```

**前端映射**：script 节点子事件 `"已选定钩子变体：${hookVariantId}"`。

### E4. `agent.cta-banned`（升级为 SSE）

**现状**：`iterative-plan-agent.ts` 第 432–436 行只写 trace 文件。

```typescript
bus.emit({
  type: "job.trace",
  jobId,
  name: "agent.cta-banned",
  payload: {
    strategyId: string,           // CTA 策略 ID
    detected: string[],           // 命中的禁用短语列表
    ctaPreview: string            // 末场景 voiceover 前 40 字
  }
});
// 触发点：src/lib/iterative-plan-agent.ts — 第 432 行 trace?.log("agent.cta-banned") 之后
```

**前端映射**：script 节点子事件（isWarning=true）`"⚠ CTA 命中禁用短语，修订中…"`。

### E5. `iterativePlan.iteration`（新增）

**问题**：用户看不到"第 2 版比第 1 版分数涨了多少"，只能从 `job.log` 文本里猜。

```typescript
// 触发点：src/lib/iterative-plan-agent.ts — aggregateAssessment() 完成后（第 519 行 iterations.push 之后）
bus.emit({
  type: "job.trace",
  jobId,
  name: "iterativePlan.iteration",
  payload: {
    iteration: number,            // 第几轮（0-indexed）
    score: number,                // 0-100
    passesThreshold: boolean,
    feedbackCount: number,        // aggregatedFeedback.length
    bridgeMissing: boolean,       // iterBridgeCheck.hasBridge === false
    ctaBanned: boolean            // iterCtaCheck.passed === false
  }
});
```

**前端映射**：script 节点子事件 `"第 N 轮：得分 ${score}/100"`，若 score 比上一轮高则右侧追加 `(+Δ)`。

### E6. `agent.bridge-missing`（升级为 SSE）

**现状**：`iterative-plan-agent.ts` 第 421–424 行只写 trace 文件。

```typescript
bus.emit({
  type: "job.trace",
  jobId,
  name: "agent.bridge-missing",
  payload: {
    weakOpener: string | undefined,  // 场景 2 当前弱开头
    suggestion: string | undefined   // 修复建议
  }
});
// 触发点：src/lib/iterative-plan-agent.ts — 第 421 行 trace?.log("agent.bridge-missing") 之后
```

**前端映射**：script 节点子事件（isWarning=true）`"⚠ 场景 1→2 缺衔接，修订中"`。

### E7. `assets.image.scene`（新增，细粒度资产进度）

**问题**：assets 节点运行期间，用户不知道"5 张图片生成了几张"。

```typescript
// 触发点：src/lib/assets.ts — 每张图片生成完毕后
bus.emit({
  type: "job.trace",
  jobId,
  name: "assets.image.scene",
  payload: {
    sceneId: string,              // 场景 ID
    index: number,                // 第 index 张（0-indexed）
    total: number,                // 总场景数
    elapsed: number               // 本张耗时 ms
  }
});
```

**前端映射**：assets 节点 `lastEventLabel` 动态更新为 `"图片 ${index+1}/${total} 完成"`，progressPct 在 assets 区间内细化插值。

### E8. `palette.repaired`（新增，仅在 JSON 修复发生时）

**问题**：`llm.json.repair.attempted/succeeded/failed` 已在 telemetry JSONL 里，但不走 SSE，UI 的"AI 自动修复 N 项"提示无依据。

```typescript
// 触发点：src/lib/openai.ts — JSON repair chain 成功后
bus.emit({
  type: "job.trace",
  jobId,
  name: "palette.repaired",
  payload: {
    field: string,                // 修复的字段（"palette" / "voiceover" / "schema"）
    attemptCount: number,         // 重试了几次才成功
    fixed: boolean                // true=修复成功，false=仍失败（不可恢复）
  }
});
```

**前端映射**：若 `fixed=true`，累加至审核抽屉头部的"AI 已自动修复 N 项"计数器（对应 PM 痛点 #4）。

---

*文档产出时间：2026-04-23。下一次更新触发点：Stage 6 埋点实施完成后，对照此清单核对每条事件的 payload 字段是否与实际代码一致。*
