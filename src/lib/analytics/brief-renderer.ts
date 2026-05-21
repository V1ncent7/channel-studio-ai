/**
 * Renders a standardized daily operations brief (Markdown) from an
 * `AnalyticsSnapshot`. The layout mirrors the structure promised in the
 * Task 1 brief:
 *
 *   1. 今日结论 (TL;DR ≤ 3 lines)
 *   2. 漏斗健康度
 *   3. Top3 共性 (Layer 2)
 *   4. Bottom3 根因 (Layer 1 aggregated)
 *   5. 下一批视频必做调整 (Layer 3 actions)
 *   6. 诊断详情链接
 */
import type {
  AnalyticsSnapshot,
  OverlayAction,
  Pattern,
  Severity,
  VideoDiagnosis,
} from "./types";

const sevIcon = (s: Severity): string => ({critical: "🔴", high: "🟠", medium: "🟡", low: "🟢"}[s]);

const titleShort = (t: string, n = 22): string => (t.length > n ? `${t.slice(0, n)}...` : t);

const tldr = (snap: AnalyticsSnapshot): string[] => {
  const {aggregateFunnel, benchmarks, sampleSize} = snap;
  const gap = Math.round((benchmarks.sTierCompletionRate - aggregateFunnel.avgCompletionRate) * 10) / 10;
  const criticalRoots = snap.diagnoses
    .flatMap((d) => d.rootCauses.filter((c) => c.severity === "critical"))
    .length;
  const topAction = snap.overlayActions[0]?.rationale ?? "无明显共性信号";

  return [
    `**样本**: ${sampleSize} 条，**总播放**: ${aggregateFunnel.totalViews}，**平均完播** ${aggregateFunnel.avgCompletionRate.toFixed(1)}% (距 S 档基线 ${gap > 0 ? "缺口" : "超出"} ${Math.abs(gap).toFixed(1)}pp)。`,
    `**Critical 级根因**: ${criticalRoots} 条视频命中，主要集中在 hook 层与 cta 层。`,
    `**Top 共性最强信号**: ${topAction}`,
  ];
};

const renderFunnel = (snap: AnalyticsSnapshot): string => {
  const f = snap.aggregateFunnel;
  return [
    "## 📊 漏斗健康度",
    "",
    "| 指标 | 数值 | 基线 | 差 |",
    "|------|:----:|:----:|:----:|",
    `| 平均完播率 | ${f.avgCompletionRate.toFixed(2)}% | ${snap.benchmarks.sTierCompletionRate}% | ${(f.avgCompletionRate - snap.benchmarks.sTierCompletionRate).toFixed(1)}pp |`,
    `| 平均首段流失 | ${f.avgFirstDrop.toFixed(1)}% | 75%（及格） | ${(f.avgFirstDrop - 75).toFixed(1)}pp |`,
    `| 平均分享率 | ${f.avgSharePct.toFixed(2)}% | 3.0%（标杆） | ${(f.avgSharePct - 3).toFixed(2)}pp |`,
    `| 推荐流占比 | ${f.avgRecommendedPct.toFixed(1)}% | — | — |`,
    `| 跳过率 | ${f.avgSkipRate.toFixed(1)}% | 50% | ${(f.avgSkipRate - 50).toFixed(1)}pp |`,
    "",
  ].join("\n");
};

const renderTopPatterns = (patterns: Pattern[]): string => {
  if (patterns.length === 0) return "## 🟢 Top 共性\n\n_样本不足或无显著共性信号_\n";
  const lines = ["## 🟢 Top 共性（Layer 2 挖掘）", ""];
  patterns.slice(0, 5).forEach((p, i) => {
    const mult = p.multiplier === Infinity ? "∞" : `${p.multiplier}×`;
    lines.push(`**${i + 1}. [${p.dimension}] ${p.finding}**`);
    lines.push(`- 倍数差: ${mult} · 动作: ${p.recommendedAction}`);
    lines.push("");
  });
  return lines.join("\n");
};

const renderBottomRoots = (diagnoses: VideoDiagnosis[]): string => {
  const sorted = [...diagnoses].sort((a, b) => a.views - b.views).slice(0, 3);
  const lines = ["## 🔴 Bottom 根因（Layer 1 诊断）", ""];
  for (const d of sorted) {
    lines.push(`### ${titleShort(d.title, 30)}（播放 ${d.views}，完播 ${d.completionRate.toFixed(1)}%）`);
    if (d.rootCauses.length === 0) {
      lines.push("- _未触发阈值根因（数据可能异常或视频长度过短）_");
    } else {
      for (const c of d.rootCauses.slice(0, 3)) {
        lines.push(`- ${sevIcon(c.severity)} **${c.layer}** — ${c.evidence}`);
        lines.push(`  - 动作: ${c.action}`);
      }
    }
    lines.push("");
  }
  return lines.join("\n");
};

const renderActions = (actions: OverlayAction[]): string => {
  if (actions.length === 0) return "## 🛠 下一批必做调整\n\n_无建议动作_\n";
  const lines = ["## 🛠 下一批视频必做调整（Layer 3 自动生成）", ""];
  lines.push("> 以下 action 已写入 `optimization-overlay.json`，状态 = proposed。需人工审核后执行 `npm run analytics:apply` 生效。");
  lines.push("");
  lines.push("| # | 操作 | 参数 | 理由 |");
  lines.push("|---|------|------|------|");
  actions.slice(0, 10).forEach((a, i) => {
    const params = Object.entries(a.parameters)
      .map(([k, v]) => `${k}=${Array.isArray(v) ? v.slice(0, 3).join(",") + (v.length > 3 ? "..." : "") : v}`)
      .join(" ");
    lines.push(`| ${i + 1} | \`${a.operation}\` | ${params} | ${a.rationale} |`);
  });
  lines.push("");
  return lines.join("\n");
};

const renderVideoTable = (diagnoses: VideoDiagnosis[]): string => {
  const sorted = [...diagnoses].sort((a, b) => b.views - a.views);
  const lines = ["## 📋 单视频诊断概览", "", "| 标题 | 播放 | 完播% | 主要根因 | 诊断文件 |", "|------|:----:|:-----:|----------|----------|"];
  for (const d of sorted) {
    const topCause = d.rootCauses[0];
    const causeStr = topCause ? `${sevIcon(topCause.severity)} ${topCause.layer}` : "—";
    lines.push(`| ${titleShort(d.title, 20)} | ${d.views} | ${d.completionRate.toFixed(1)} | ${causeStr} | [${d.feedId.slice(-6)}](./diagnoses/${d.feedId}.json) |`);
  }
  lines.push("");
  return lines.join("\n");
};

export const renderDailyBrief = (snap: AnalyticsSnapshot): string => {
  const lines: string[] = [];
  lines.push(`# 银发视频运营日报 — ${snap.generatedAt.slice(0, 10)}`);
  lines.push("");
  lines.push(`**样本窗口**: ${snap.dateRange.start} ~ ${snap.dateRange.end}  **样本量**: ${snap.sampleSize}`);
  lines.push("");

  lines.push("## 🔥 今日结论");
  lines.push("");
  for (const s of tldr(snap)) lines.push(`- ${s}`);
  lines.push("");

  lines.push(renderFunnel(snap));
  lines.push(renderTopPatterns(snap.patterns));
  lines.push(renderBottomRoots(snap.diagnoses));
  lines.push(renderActions(snap.overlayActions));
  lines.push(renderVideoTable(snap.diagnoses));

  lines.push("## 📎 附录");
  lines.push("");
  lines.push(`- 单视频诊断: \`data_analysis/analytics/diagnoses/<feedId>.json\``);
  lines.push(`- 共性模式: \`data_analysis/analytics/patterns-latest.json\``);
  lines.push(`- 优化覆盖层: \`data_analysis/analytics/optimization-overlay.json\``);
  lines.push(`- Phase 1 原始: \`data_analysis/phase1/per-video.json\``);

  return lines.join("\n");
};
