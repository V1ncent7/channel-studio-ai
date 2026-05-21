# COMPLIANCE-DELTA-FINAL

> 版本：v1.0（R1 协调会议终稿，supersede AMENDMENTS-stage5.6 R1 初稿 + ML-PIPELINE §3.2-3.3 + UIUX-SPEC §3 / §5.3）
> 作者：R1 协调会议主持（基于 engine.ts ground truth）
> 状态：**S3 启动前的最终决议**。三方签字后即冻结；任何后续修改必须重开 R2 协调会议。
> 关联：[AMENDMENTS-stage5.6.md §R1](./AMENDMENTS-stage5.6.md) · [ML-PIPELINE-UI-contract.md §3](./ML-PIPELINE-UI-contract.md) · [UIUX-SPEC-channel-studio.md §3 §5.3](./UIUX-SPEC-channel-studio.md) · [src/lib/compliance/engine.ts](../src/lib/compliance/engine.ts)

---

## 1. TL;DR 决议

采纳 **「整字段原文 + matchedSpan 高亮 + 改写后整字段全文」** 三件套作为 `ComplianceDelta` 的最终形态。`before` 字段语义争议在数据层一刀切：**`before === originalFullText`（改写前的整字段原文）**，命中片段用 `matchedSpan: {start, end}` 在原文内做字符 offset 标注；`after` 在 soften 时是 `rewrites[fieldPath]`（改写后整字段全文），block / warn / drift 时为 `null`。后端 store 层用 `severity`（与 `engine.ts` 完全同名），前端组件 props 用 `variant`（UI-UX 历史命名），两者枚举值 1:1 等价，由 `compliance-diff-builder.ts` 做纯重命名。fixture 必须从 `engine.ts` 真实输出抽取，禁止手写。

---

## 2. 类型定义

落盘位置：`src/lib/compliance/compliance-delta.ts`（新增），前端从 `web/src/types/compliance-delta.ts`（re-export）消费。

```typescript
import type {ComplianceFieldKind} from "./engine";

/**
 * 严重度。`drift` 不来自 ComplianceFlag（drift 是 DomainDriftReport
 * 的产物），但 UI 与合规四级（block/soften/warn/drift）共用同一组件，
 * 因此在 delta 层合一。后端 / store / SSE payload 统一用 severity；
 * 前端组件 props 内部别名为 variant（见 §4）。
 */
export type ComplianceDeltaSeverity = "block" | "soften" | "warn" | "drift";

/** 命中片段在 originalFullText 内的字符 offset（半开区间 [start,end)）。 */
export type MatchedSpan = {
  /** UTF-16 code-unit 起点（与 String.prototype.indexOf 一致）。 */
  start: number;
  /** UTF-16 code-unit 终点（不含）。 */
  end: number;
};

/**
 * 单条合规 / drift 增量。前端按 fieldPath 分组，按数组顺序渲染。
 * 同一 fieldPath 可有多条 delta（多 rule 同时命中同一字段）。
 */
export type ComplianceDelta = {
  /** 字段路径，与 engine.ts 的 fieldPath 完全一致，如 "scenes[2].voiceover"。 */
  fieldPath: string;

  /** 字段语义（title / scene.voiceover 等）。前端用于决定渲染容器。 */
  field: ComplianceFieldKind;

  /** block / soften / warn / drift。语义参见 engine.ts §"Severity contract"。 */
  severity: ComplianceDeltaSeverity;

  /**
   * 改写前的**整字段原文**（必填）。
   * - compliance 来源：取自 producer 在调用 validatePlan 之前 deepClone 的 plan 副本
   *   对应字段值。
   * - drift 来源：取自 plan 副本对应 sceneId / field 的整字段值。
   * 对 block / warn / drift 而言这是用户看到的"原始文本"；对 soften 是
   * "被改写之前的"那一份。
   */
  originalFullText: string;

  /**
   * 命中片段在 originalFullText 内的位置。
   * - compliance soften / block / warn：来自 flag.matchedText 在 originalFullText
   *   中的 indexOf（首次命中；若同一 rule 命中多处，每次命中各发一条 delta）。
   * - drift：term 在 originalFullText 中的 indexOf。
   * 找不到时 fallback 为 `{start: 0, end: originalFullText.length}`（整段高亮）。
   */
  matchedSpan: MatchedSpan;

  /**
   * 改写后的**整字段全文**。
   * - severity === "soften"：必填，等于 `report.rewrites[fieldPath]`。
   * - severity === "block" | "warn" | "drift"：必为 `null`（不是 undefined，
   *   显式为 null 让 SSE JSON 序列化稳定）。
   */
  rewrittenFullText: string | null;

  /** 规则 ID（compliance 走 flag.ruleId；drift 走 `foreign-term:<term>`）。 */
  rule: string;

  /** ≤ 30 字给运营者看的中文原因，等同 flag.reason 或 drift 派生文案。 */
  reason: string;

  /** 数据来源标记，UI 用来挑徽标颜色与文案口径。 */
  source: "compliance" | "drift";
};
```

**与 ML-PIPELINE-UI-contract §3.2 现稿的 diff**：删除 `before / after` 字段，**新增** `originalFullText`、`matchedSpan`、`rewrittenFullText`、`field`。`before / after` 是导致 T3 错配的根因，**整体废弃**。

---

## 3. 后端聚合实现

### 3.1 签名

落盘位置：`src/lib/compliance/delta-aggregator.ts`（新增）。

```typescript
import type {VideoPlan} from "../../types";
import type {ComplianceReport, ComplianceFlag} from "./engine";
import type {DomainDriftReport} from "./domain-drift";
import type {ComplianceDelta} from "./compliance-delta";

/**
 * 把 validatePlan() 的 ComplianceReport + scanDomainDrift() 的
 * DomainDriftReport 合并为前端可消费的 ComplianceDelta[]。
 *
 * @param report           validatePlan(plan, profile) 的返回。
 * @param drift            scanDomainDrift(plan, ...) 的返回。
 * @param planBeforeRewrite 在 producer 调 validatePlan 之前 deepClone
 *                          的 plan 副本。**必须是改写前**——否则 soften
 *                          的 originalFullText 会等于 rewrittenFullText。
 */
export function aggregateComplianceDeltas(
  report: ComplianceReport,
  drift: DomainDriftReport,
  planBeforeRewrite: VideoPlan
): ComplianceDelta[];
```

### 3.2 实现伪代码

```text
function aggregateComplianceDeltas(report, drift, planBeforeRewrite):
  out = []

  # ── 1. compliance flags (block / soften / warn) ─────────────────
  for flag in report.flags:
    original = readFieldByPath(planBeforeRewrite, flag.fieldPath)
    if original is undefined or original is "":
      continue   # 防御：路径错误时静默丢弃，不抛
    span = computeSpan(original, flag.matchedText)
    rewritten = (flag.severity == "soften")
                  ? (report.rewrites[flag.fieldPath] ?? null)
                  : null
    out.push({
      fieldPath:        flag.fieldPath,
      field:            flag.field,
      severity:         flag.severity,            # block / soften / warn
      originalFullText: original,
      matchedSpan:      span,
      rewrittenFullText: rewritten,
      rule:             flag.ruleId,
      reason:           flag.reason,
      source:           "compliance",
    })

  # ── 2. drift warnings ────────────────────────────────────────────
  for w in drift.warnings:
    fieldPath = driftFieldPath(w)                 # see §3.3
    original  = readFieldByPath(planBeforeRewrite, fieldPath) ?? ""
    span      = computeSpan(original, w.term)
    out.push({
      fieldPath,
      field:            mapDriftFieldKind(w.field),
      severity:         "drift",
      originalFullText: original,
      matchedSpan:      span,
      rewrittenFullText: null,
      rule:             "foreign-term:" + w.term,
      reason:           "该词汇属于 " + w.owningDomainId + " 域，请人工确认",
      source:           "drift",
    })

  return out


function computeSpan(haystack, needle):
  if not needle: return {start: 0, end: haystack.length}
  idx = haystack.indexOf(needle)
  if idx < 0: return {start: 0, end: haystack.length}   # 整段兜底
  return {start: idx, end: idx + needle.length}
```

### 3.3 边界条件 / 实现笔记

1. **plan 副本时机（最关键）**：在 `producer.ts` `prepareVideoDraft()` 内，**先**`const planBeforeRewrite = structuredClone(plan)`，**再**调 `validatePlan(plan, profile)`，再调 `applyRewrites(plan, report)`，再调 `scanDomainDrift(plan, ...)`，最后调 `aggregateComplianceDeltas(report, drift, planBeforeRewrite)`。drift 扫的是已 soften 后的 plan，但 `originalFullText` 仍取自副本——这保证 soften 命中的旧词与 drift 命中的整段一致。
2. **block 没有 rewrite，但有 matchedText**：block 不进 `report.rewrites`，但 `flag.matchedText` 仍可在原文中 indexOf 算出 `matchedSpan`，UI 用红色胶囊整段替换、span 仅用于"hover 解释"。
3. **同一 rule 命中同一字段多处**：`engine.ts` 第 130-146 行已经为每次命中各 push 一条 flag，因此聚合时 1:1 输出多条 delta，UI 按数组顺序渲染。
4. **drift fieldPath 推导（`driftFieldPath`）**：drift warning 的 `field` 取值集 `{voiceover, imagePrompt, title, planHook, planTitle, cta}`。映射规则：
   - `planTitle → "title"`；`planHook → "hook"`；`cta → "callToAction"`
   - `voiceover / imagePrompt / title` 走 `"scenes[<index>].<field>"`，其中 `<index>` 由 `sceneId` 在 `plan.scenes` 中查 `findIndex` 得到（找不到则用 sceneId 字面拼接，前端按 fieldPath 是否以 `scenes[` 开头分流）。
5. **mapDriftFieldKind**：把 drift 的 `field` 映射到 `ComplianceFieldKind`。`voiceover→scene.voiceover`、`imagePrompt→scene.imagePrompt`、`title→scene.title`（注意是场景 title，不是 plan title）、`planTitle→title`、`planHook→hook`、`cta→callToAction`。
6. **不抛异常**：所有 `readFieldByPath` 失败、`indexOf` 失败均走 fallback，决不让一条坏路径搞挂整批 deltas。
7. **幂等**：同一 `(report, drift, planBeforeRewrite)` 多次调用必须输出深度相等的数组，便于 SSE retry / snapshot replay。

### 3.4 与 R2（`compliance.applied` SSE）的接缝

`producer.ts` 在 `aggregateComplianceDeltas` 返回后，立即 emit：

```typescript
bus.emit({
  type: "job.compliance",
  jobId,
  payload: {
    softenCount: report.softenCount,
    blockCount: report.blockingCount,
    warnCount: report.warnCount,
    driftCount: drift.totalHits,
    deltas,  // 来自 aggregateComplianceDeltas，UI 直接消费
  }
});
```

deltas 同时落 `draft.complianceDeltas`，`job.snapshot` 也包含——保证断线重连后前端能从 snapshot 恢复。

---

## 4. 前端组件 props（与 UIUX-SPEC §3 现稿的 diff）

UIUX-SPEC §3 现稿：

```text
ComplianceLine | variant: 'block'|'soften'|'warn'|'drift'; rule; before; after?
```

**最终决议（替换上行）**：

```typescript
export interface ComplianceLineProps {
  /**
   * 与后端 ComplianceDelta.severity 1:1 等价。组件内部把它别名为 variant
   * 以兼容 UIUX-SPEC §3 历史措辞，但**props 名是 severity**，不是 variant。
   * 历史代码若仍传 variant，由 compliance-diff-builder.ts 在构造 props 时
   * 转写：`{ ...delta, variant: delta.severity }`——但新代码必须用 severity。
   */
  severity: ComplianceDeltaSeverity;

  /** 字段路径，用于点击展开"在原文中定位"。 */
  fieldPath: string;

  /** 改写前整字段原文（必填）。 */
  originalFullText: string;

  /** 命中片段在 originalFullText 内的 offset 区间。 */
  matchedSpan: MatchedSpan;

  /** soften 时为整字段改写后全文；其他严重度为 null。 */
  rewrittenFullText: string | null;

  /** 规则 ID 或 `foreign-term:<term>`。 */
  rule: string;

  /** ≤ 30 字中文原因。 */
  reason: string;

  /** 来源徽标。 */
  source: "compliance" | "drift";
}
```

**关键 diff 三条**：

1. 删 `before / after`，换成 `originalFullText / matchedSpan / rewrittenFullText`；`before/after` 是 T3 错配的真凶，从 props 层连根拔。
2. props 名 `severity`（与后端同名），`variant` 仅作为组件内部 const 别名（`const variant = severity;`），保留是为了 UIUX-SPEC §3 中文档不必全文替换。**TEST-MATRIX U12 必须断言 `severity='block'` 渲染等价于 `variant='block'`**——这是 CHIEF-ARCH-INTEGRATION 冲突 #4 的硬交付。
3. `compliance-diff-builder.ts` 不做语义转换，仅做字段透传与命名兼容；**禁止**在 builder 里重新派生 `before/after`——任何这样的代码 PR review 一票否决。

---

## 5. 三种渲染示意（ASCII）

每张示意都给"DOM 概念结构"+"用户最终看到的"。`<mark>` 高亮 = matchedSpan 区间。

### 5.1 soften 场景

输入数据：

```text
fieldPath:         "scenes[2].voiceover"
severity:          "soften"
originalFullText:  "每天喝可以彻底降低血糖，特别是老年人。"
matchedSpan:       { start: 6, end: 10 }    # "彻底降低"
rewrittenFullText: "喝水有助于身体舒服，特别是老年人。"
rule:              "medical-promise.absolute"
reason:            "禁止承诺彻底治愈或量化降低指标"
```

DOM 概念：

```text
<div class="compliance-line" data-severity="soften">
  <div class="compliance-line__before">
    <s>每天喝可以<mark>彻底降低</mark>血糖，特别是老年人。</s>
  </div>
  <div class="compliance-line__arrow">→</div>
  <div class="compliance-line__after">
    喝水有助于身体舒服，特别是老年人。
  </div>
  <footer class="compliance-line__meta">
    [合规软化 · medical-promise.absolute · 禁止承诺彻底治愈或量化降低指标]
  </footer>
</div>
```

用户看到（与 UIUX-SPEC §5.3 视觉等价）：

```text
场景 2 旁白
  ─每天喝可以─[─彻底降低─]─血糖，特别是老年人。─    ← 整段 strikethrough，"彻底降低"额外 <mark> warn 黄底
   →
  喝水有助于身体舒服，特别是老年人。              ← 改写后整段，warn underline
  [合规软化 · medical-promise.absolute · 点击查看详情]
```

### 5.2 block 场景

输入数据：

```text
fieldPath:         "scenes[1].voiceover"
severity:          "block"
originalFullText:  "三天根治高血压，无副作用！"
matchedSpan:       { start: 0, end: 4 }     # "三天根治"
rewrittenFullText: null
rule:              "medical-cure-claim"
reason:            "硬性禁词：宣称根治慢性病"
```

DOM 概念：

```text
<div class="compliance-line" data-severity="block">
  <div class="compliance-line__blocked">
    <span class="badge badge--danger">[已被合规拦截 · 需手工改写]</span>
    <details>
      <summary>查看原文</summary>
      <p>三天根治高血压，无副作用！</p>   ← <mark>"三天根治"</mark>
    </details>
  </div>
  <footer>[block · medical-cure-claim · 硬性禁词：宣称根治慢性病]</footer>
</div>
```

用户看到：

```text
场景 1 旁白
  ▌[已被合规拦截 · 需手工改写]                    ← 红色胶囊整段替换原文
  └ 展开: "三天[根治]高血压，无副作用！"           ← 仅在用户主动展开时显示
  [block · medical-cure-claim · 硬性禁词：宣称根治慢性病]
```

### 5.3 drift 场景

输入数据：

```text
fieldPath:         "scenes[3].voiceover"
severity:          "drift"
originalFullText:  "记得用分格药盒提前分好，吃饭后再来一勺红烧肉。"
matchedSpan:       { start: 3, end: 7 }     # "分格药盒"
rewrittenFullText: null
rule:              "foreign-term:分格药盒"
reason:            "该词汇属于 senior-life 域，请人工确认"
source:            "drift"
```

DOM 概念：

```text
<div class="compliance-line" data-severity="drift">
  <div class="compliance-line__before">
    记得用<mark>分格药盒</mark>提前分好，吃饭后再来一勺红烧肉。
  </div>
  <footer class="compliance-line__meta meta--drift">
    <i>※ "分格药盒" 属于 senior-life 域，确认是否串域。</i>
  </footer>
</div>
```

用户看到：

```text
场景 3 旁白
  记得用[分格药盒]提前分好，吃饭后再来一勺红烧肉。   ← 整段保留（不 strikethrough），仅 <mark>
  ※ 「分格药盒」属于 senior-life 域，确认是否串域。   ← 灰色斜体段尾追加
```

---

## 6. fixture 生成器伪代码 + 跑法

**铁律**：U03 / U12 fixture **不允许手写**。fixture 必须从 `engine.ts` 真实输出抽取，否则一旦 engine 内部规则微调，UI 测试与真实管线就会再次错配（这正是 T3 反复出现的根因）。

落盘位置：`scripts/dev/build-compliance-delta-fixtures.ts`（一次性，跑完产物 commit）。

### 6.1 输入：三个最小 plan

放在 `scripts/dev/fixtures-input/`：

| 文件 | 触发什么 | 期望 severity |
|---|---|---|
| `plan-soften.json` | senior-life domain，voiceover 含"彻底降低血糖" | soften |
| `plan-block.json`  | senior-life domain，voiceover 含"三天根治高血压" | block |
| `plan-drift.json`  | family-cooking domain，voiceover 含"分格药盒"+"红烧肉" | drift（家常菜域里出现银龄词）|

每份 plan 是 `VideoPlan` 最小有效形态（1 个 scene + 必填字段），由真实生产 plan 裁剪而来。

### 6.2 生成器

```typescript
// scripts/dev/build-compliance-delta-fixtures.ts
import {readFileSync, writeFileSync} from "node:fs";
import {validatePlan} from "../../src/lib/compliance/engine";
import {scanDomainDrift} from "../../src/lib/compliance/domain-drift";
import {aggregateComplianceDeltas} from "../../src/lib/compliance/delta-aggregator";
import {resolveDomainProfile} from "../../src/domains";
import "../../src/domains/bootstrap";

const cases = [
  {name: "soften", domain: "senior-life",   in: "fixtures-input/plan-soften.json"},
  {name: "block",  domain: "senior-life",   in: "fixtures-input/plan-block.json"},
  {name: "drift",  domain: "family-cooking",in: "fixtures-input/plan-drift.json"},
];

for (const c of cases) {
  const plan = JSON.parse(readFileSync(c.in, "utf-8"));
  const profile = resolveDomainProfile(c.domain);
  const planBeforeRewrite = structuredClone(plan);
  const report = validatePlan(plan, profile.compliance, profile.id);
  const drift  = scanDomainDrift(plan, profile.id);
  const deltas = aggregateComplianceDeltas(report, drift, planBeforeRewrite);
  writeFileSync(
    `web/src/__fixtures__/compliance-delta.${c.name}.json`,
    JSON.stringify({plan: planBeforeRewrite, deltas}, null, 2),
  );
}
```

### 6.3 跑法

```bash
npx tsx scripts/dev/build-compliance-delta-fixtures.ts
git add web/src/__fixtures__/compliance-delta.*.json
```

**CI 守门**：在 `vitest.config.ts` 加一条 `pre-test` 任务，跑该脚本到一个 tmp 目录，diff 与 commit 在版本控制中的 fixture——若不一致则 CI 失败，提示"engine 输出已变化，请重新生成 fixture 并 review"。这把 T3 的隐患永久关在篱笆内。

---

## 7. 签字位

| 角色 | 签字 | 日期 | 备注 |
|---|---|---|---|
| architect | ___________________________ | ____-__-__ | 确认 §2 类型 + §3 producer 调用顺序 + §6 CI 守门策略 |
| ml-pipeline-engineer | _______________ | ____-__-__ | 确认 §3.2 聚合伪代码 + §3.3 边界条件 + §3.4 SSE 接缝 |
| UI-UX | _____________________________ | ____-__-__ | 确认 §4 props diff + §5 三种渲染示意 |

三方任一未签字，S3 不得 kickoff。本决议冻结后，UIUX-SPEC §3 / §5.3、ML-PIPELINE-UI-contract §3.2-3.3、AMENDMENTS-stage5.6 §R1 同步打 patch 引用本文件，不得各自更新口径。

（决议结束）
