# Tier-2 域样本输入流程（M3+ playbook）

> 版本：v1.0 · 2026-05-14
> 状态：**运营 + 工程双向参照**。本文档是产品决定 ③（"Tier-2 三域继续投入"）的执行手册。
> 关联：[AUDIT-REPORT-product.html](./AUDIT-REPORT-product.html) BP-9/BP-12 · [docs/AMENDMENTS-stage5.6.md](./AMENDMENTS-stage5.6.md)

---

## 1. 问题界定

3 个 Tier-2 域（`retirement-life` / `mobile-tutor` / `anti-scam`）当前样本数：

| 域 | 已发布样本 | 当前 tier | 距 warming-up | 距 production |
|---|---:|---|---:|---:|
| retirement-life | 2 | cold-start | 8 | 28 |
| mobile-tutor    | 0 | cold-start | 10 | 30 |
| anti-scam       | 1 | cold-start | 9 | 29 |

**问题**：样本不足 → AI 建议精度差 → 难产新内容 → 样本依旧不增 → 死循环。
**决定**：投入手工累积，建立"样本→tier 自动晋级"的可见路径。

## 2. 成长路径定义

3 档 tier 由 `capabilities.publishedSampleCount` 自动派生：

```
cold-start    0 ≤ N < 10    手工累积期 · AI 建议不可用 · 分析无意义
warming-up   10 ≤ N < 30    AI 建议开放（fallback rule-based 为主）· 分析 empty-state
production       N ≥ 30     全功能 · AI 学习闭环 + 数据回炉
```

**自动晋级**：每发布一条视频，`publishedSampleCount + 1`。`scripts/dev/refresh-growth-tier.ts`（BP-9 sprint 落地）扫 SQLite 输出建议改动，PM review 后手工 commit。

## 3. 冷启动期（0-9 样本）运营手册

### 3.1 输入主题的方法

每个 Tier-2 域有自己的"高完播 hook formula"已在 `src/domains/<id>/hook-dictionary.ts` 准备好。**冷启动期请按下表手工输入**：

| 域 | 推荐 hook formula | 样本主题示例 |
|---|---|---|
| retirement-life | 第一人称 + 场景对话 | "退休第一天，我和老两口在阳台喝茶，他问我：以后怎么过？" |
| retirement-life | 反差情景 | "拒绝中国式带孙，我是奶奶，更是我自己" |
| mobile-tutor | 三步教学 | "教爸妈用微信视频通话，三步学会" |
| mobile-tutor | 防误触提醒 | "爸妈手机最容易点错的 3 个按钮，提前关闭" |
| anti-scam | 真实案例 + 96110 | "小区领免费降压仪？填完信息 3 万养老钱被转走（拨 96110 阻止）" |
| anti-scam | 内部人视角 | "我做过反诈中心，告诉你 3 种最常见骗局的预兆" |

每条主题用 `POST /api/jobs`（或 v1 工作台一键生成）发起。**目标节奏**：每个 Tier-2 域每天发 1 条，10 天累积到 warming-up。

### 3.2 操作员的 UI 体验

冷启动期下：
- DomainSelector 该域显示「**冷启动**」灰色 chip（BP-12 已实现）
- Compose 占位符自动追加 `（冷启动期 · N/10 样本）`（`getComposePlaceholder()` 提供，等 S3 完成后 Compose 接入）
- AI 建议按钮在 Tier-2 cold-start 域**禁用**（已通过 `capabilities.aiTopicSuggestion === false` 实现）

### 3.3 不要做的事

- ❌ 强行打开 AI 建议（即使后端响应 200，产出的"基于无样本"建议会污染累积质量）
- ❌ 跳过审核环节（每条样本都要保证合规闸门通过；不合规样本不计入有效计数）
- ❌ 拷贝 senior-life 的高完播 hook formula 套用到其他域（受众差异大，会带来虚假 expectation）

## 4. 预热期（10-29 样本）操作手册

### 4.1 自动开启的能力

到达 10 样本时，cron 把 `growthTier` flip 到 `warming-up`，自动启用：
- AI 建议按钮可点（fallback 规则为主，LLM 作为补强）
- 分析 dashboard 入口可见但显示「样本仍在累积」empty-state
- DomainSelector chip 变成「**预热中**」warm-orange

### 4.2 操作员策略

混合输入：
- 60%：继续手工输入主题（沿用冷启动期的 hook formula 列表）
- 30%：接受 AI 建议但**严格审核**
- 10%：模仿其他 Tier-2 域成功样本的**结构**（不是文字）

### 4.3 数据回流前的准备

预热期是为 production 期的"AI 学习闭环"采集训练样本。每条发布的视频在视频号自然跑 7 天后，**手工拉一次 stats**（`npm run fetch-stats -- --feedId <id>`）。等达 30+ 样本时一次性跑 `npm run analytics:diagnose` 出快照。

## 5. 生产期（30+ 样本）能力

到达 30 样本时，cron 把 `growthTier` flip 到 `production`，完整开启：
- `capabilities.aiTopicSuggestion`: true（LLM 主路径，规则兜底）
- `capabilities.redoFromData`: true（"数据回炉"按钮可见）
- `capabilities.hasAnalyticsDashboard`: true + 真实数据可视化
- **BP-9 反馈闭环启动**：AI 建议 prompt 注入该域的"高完播 hook formula" + "避免短语"

## 6. 工程层接口

### 6.1 前端

```ts
import {getGrowthHint, getComposePlaceholder, getKanbanEmptyHint}
  from "@/lib/growth-path-hints";

// DomainSelector chip
const hint = getGrowthHint(domainInfo);
chip.textContent = `${hint.shortLabel} · ${hint.current}`;
chip.title = hint.shortExplain;

// Compose 占位符
input.placeholder = getComposePlaceholder(domainInfo, defaultPlaceholder);

// Kanban empty-state banner
const banner = getKanbanEmptyHint(domainInfo);
if (banner) showBanner(banner);
```

### 6.2 后端

```ts
// 后端 src/domains/<id>/index.ts 的 capabilities
capabilities: {
  publishedSampleCount: N,   // 由 nightly cron 刷新
  growthTier: "cold-start" | "warming-up" | "production"
}
```

### 6.3 nightly cron

`scripts/dev/refresh-growth-tier.ts`（BP-9 sprint 同步落地）：
```bash
npx tsx scripts/dev/refresh-growth-tier.ts
```
输出推荐改动表格，**不自动覆盖** `src/domains/*/index.ts` —— 由 PM/工程师 review 后手工 commit。

## 7. 验收清单

冷启动 → 预热的晋级条件：
- [ ] 该域 `schedule_entries WHERE status='published'` 计数 ≥ 10
- [ ] 所有已发布 entry 在视频号有实际 feedId
- [ ] 跑过一次 `npm run fetch-stats` 拿到完播率数据
- [ ] PM review 当前 10 条样本的多样性

预热 → 生产的晋级条件：
- [ ] 该域 published ≥ 30
- [ ] `analytics:diagnose` 跑过 ≥ 1 次，`patterns-latest.json` 含该域的数据
- [ ] top-3 完播率 ≥ 18%（行业基线）
- [ ] 至少 3 种不同 hook formula 命中

## 8. 风险与缓解

| 风险 | 概率 | 影响 | 缓解 |
|---|---|---|---|
| 操作员忘了"冷启动期不用 AI"的约束 | 中 | 低 | UI 按钮已禁用（BP-12），文档反复强调 |
| nightly cron 失败导致 tier 不晋级 | 中 | 中 | cron 输出表格只是建议，PM 可手工改 capabilities |
| 30 样本但完播率极低，AI 学习反向偏置 | 低 | 高 | BP-9 在 prompt 注入"bottom-3 避免短语"，主动剔除 |
| Tier-2 域累积速度远低于预期 | 高 | 中 | 接受现实——Tier-2 长期保持手工 + AI 建议混合也是合理终态 |

## 9. 时间表预估

| 阶段 | 预估 |
|---|---|
| 冷启动 → 预热（3 域同时累积，每天 1 条） | 8-10 天 |
| 预热 → 生产（每域累积 20 条，每天 1-2 条） | 10-20 天 |
| BP-9 闭环成型 + 反馈注入 prompt 见效 | +1-2 周观察 |
| **3 个 Tier-2 域全部进入 production** | **约 6-8 周** |

> 这个时间表的前提是发布闭环可用（BP-2 半手工 + 真实视频号操作）。如果用户专注度只有 senior-life，Tier-2 累积会显著更慢——这是正常的，**Tier-2 的存在是为了未来 12 个月的覆盖度，不是本月的产出**。

---

（文档完）
