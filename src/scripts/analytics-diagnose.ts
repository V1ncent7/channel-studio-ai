/**
 * 三层分析诊断管线入口
 *
 * 输入:
 *   - data_analysis/detail-deep/merged.json  (scrape 原始)
 *   - data_analysis/phase1/lineage.json      (plan ↔ feedId 映射)
 *   - out/*.json                              (plan 文件)
 *
 * 输出:
 *   - data_analysis/analytics/diagnoses/<feedId>.json   Layer 1
 *   - data_analysis/analytics/patterns-latest.json      Layer 2
 *   - data_analysis/analytics/optimization-overlay.json Layer 3
 *   - data_analysis/analytics/brief-latest.md           运营日报
 *   - data_analysis/analytics/brief-<YYYY-MM-DD>.md     历史归档
 *
 * 用法: npm run analytics:diagnose
 */
import "../lib/env";
import fs from "node:fs";
import path from "node:path";
import {diagnoseVideo, type Baselines, type DeepRecord, type PlanSummary} from "../lib/analytics/cliff-detector";
import {minePatterns, type PlanSummaryForMining} from "../lib/analytics/pattern-miner";
import {generateOverlayActions} from "../lib/analytics/overlay-generator";
import {renderDailyBrief} from "../lib/analytics/brief-renderer";
import type {AnalyticsSnapshot, VideoDiagnosis} from "../lib/analytics/types";

const DEEP_FILE = "data_analysis/detail-deep/merged.json";
const LINEAGE_FILE = "data_analysis/phase1/lineage.json";
const OUT_DIR = "data_analysis/analytics";
const PLAN_DIR = "out";

const BASELINES: Baselines = {
  sTierCompletionRate: 12,
  medianShareRate: 1.0,
  firstDropCritical: 85,
};

interface LineageEntry {
  feedId: string;
  wechatTitle: string;
  planFile: string | null;
  matchScore: number;
  hook: string | null;
  cta: string | null;
}

interface DeepMergedFile {
  results: DeepRecord[];
}

const loadJson = <T>(p: string): T => JSON.parse(fs.readFileSync(p, "utf8")) as T;

const loadPlanSummary = (filename: string | null): PlanSummary | null => {
  if (!filename) return null;
  const full = path.join(PLAN_DIR, filename);
  if (!fs.existsSync(full)) return null;
  try {
    const raw = loadJson<{
      title?: string;
      hook?: string;
      callToAction?: string;
      scenes?: PlanSummary["scenes"];
    }>(full);
    return {
      file: filename,
      title: raw.title,
      hook: raw.hook,
      scenes: Array.isArray(raw.scenes) ? raw.scenes : [],
    };
  } catch {
    return null;
  }
};

const loadPlanForMining = (filename: string | null): PlanSummaryForMining | null => {
  if (!filename) return null;
  const full = path.join(PLAN_DIR, filename);
  if (!fs.existsSync(full)) return null;
  try {
    return loadJson<PlanSummaryForMining>(full);
  } catch {
    return null;
  }
};

const sourceShareFromDeep = (d: DeepRecord & {bySource?: {tabTypes?: Array<{tabTypeName: string; totals: Record<string, number>}>}}): {sharePct: number} => {
  const tabs = d.bySource?.tabTypes ?? [];
  let total = 0;
  let share = 0;
  for (const t of tabs) {
    const b = Number(t.totals.browse ?? 0);
    total += b;
    if (t.tabTypeName === "朋友♡" || t.tabTypeName === "分享") share += b;
  }
  return {sharePct: total > 0 ? (share * 100) / total : 0};
};

const aggregateFunnel = (diagnoses: VideoDiagnosis[]): AnalyticsSnapshot["aggregateFunnel"] => {
  const n = diagnoses.length || 1;
  const totalViews = diagnoses.reduce((s, d) => s + d.views, 0);
  const totalShares = diagnoses.reduce((s, d) => s + (d.shareRate * d.views) / 100, 0);
  const firstDrops = diagnoses.map((d) => (d.buckets.length >= 2 ? (1 - d.buckets[1].rate) * 100 : 0));
  const recommendedPct = diagnoses.map((d) => d.benchmark.shareRateDelta + BASELINES.medianShareRate); // proxy
  return {
    totalViews,
    totalShares: Math.round(totalShares),
    avgCompletionRate: diagnoses.reduce((s, d) => s + d.completionRate, 0) / n,
    avgSkipRate: diagnoses.reduce((s, d) => s + d.skipRate, 0) / n,
    avgFirstDrop: firstDrops.reduce((s, v) => s + v, 0) / n,
    avgRecommendedPct: 94,  // tracked separately in Phase 1; held as constant
    avgSharePct: diagnoses.reduce((s, d) => s + d.shareRate, 0) / n,
  };
};

async function main(): Promise<void> {
  fs.mkdirSync(path.join(OUT_DIR, "diagnoses"), {recursive: true});

  console.log("📥 加载数据...");
  const deep = loadJson<DeepMergedFile>(DEEP_FILE).results;
  const lineage = loadJson<LineageEntry[]>(LINEAGE_FILE);
  const lineageById = new Map(lineage.map((l) => [l.feedId, l]));
  console.log(`  ${deep.length} 条深度数据, ${lineage.filter((l) => l.planFile).length} 条已匹配 plan`);

  // Layer 1 — per-video diagnosis
  console.log("\n🔍 Layer 1: 单视频诊断...");
  const diagnoses: VideoDiagnosis[] = [];
  const planCache = new Map<string, PlanSummaryForMining>();

  for (const video of deep) {
    const line = lineageById.get(video.feedId);
    const planFile = line?.planFile ?? null;
    const plan = loadPlanSummary(planFile);
    const planForMining = loadPlanForMining(planFile);
    if (planFile && planForMining) planCache.set(planFile, planForMining);

    const sourceShare = sourceShareFromDeep(video);
    const diagnosis = diagnoseVideo({
      video,
      plan,
      planFile,
      matchScore: line?.matchScore ?? 0,
      sourceShare,
      baselines: BASELINES,
    });
    diagnoses.push(diagnosis);

    // Persist per-video diagnosis
    fs.writeFileSync(
      path.join(OUT_DIR, "diagnoses", `${video.feedId}.json`),
      JSON.stringify(diagnosis, null, 2)
    );
    const crit = diagnosis.rootCauses.filter((c) => c.severity === "critical").length;
    const high = diagnosis.rootCauses.filter((c) => c.severity === "high").length;
    console.log(`  ${video.feedId.slice(-6)} ${video.title.slice(0, 20).padEnd(20)} views=${String(diagnosis.views).padStart(3)} crit=${crit} high=${high}`);
  }

  // Layer 2 — pattern mining
  console.log("\n🧬 Layer 2: 共性挖掘...");
  const patterns = minePatterns({diagnoses, plans: planCache});
  console.log(`  发现 ${patterns.length} 个显著模式`);
  for (const p of patterns.slice(0, 5)) {
    const mult = p.multiplier === Infinity ? "∞" : `${p.multiplier}×`;
    console.log(`  [${mult}] ${p.finding}`);
  }
  fs.writeFileSync(path.join(OUT_DIR, "patterns-latest.json"), JSON.stringify(patterns, null, 2));

  // Layer 3 — overlay generation
  console.log("\n⚙️  Layer 3: 生成覆盖层动作...");
  const actions = generateOverlayActions(patterns);
  console.log(`  产出 ${actions.length} 个 action (全部 status=proposed)`);
  for (const a of actions) console.log(`  • ${a.operation} ${JSON.stringify(a.parameters)}`);
  fs.writeFileSync(
    path.join(OUT_DIR, "optimization-overlay.json"),
    JSON.stringify({generatedAt: new Date().toISOString(), actions}, null, 2)
  );

  // Snapshot + brief
  const dates = diagnoses.map((d) => d.publishedAt).sort();
  const snapshot: AnalyticsSnapshot = {
    generatedAt: new Date().toISOString(),
    sampleSize: diagnoses.length,
    dateRange: {start: dates[0] ?? "?", end: dates[dates.length - 1] ?? "?"},
    aggregateFunnel: aggregateFunnel(diagnoses),
    benchmarks: {sTierCompletionRate: BASELINES.sTierCompletionRate, medianViews: 276},
    diagnoses,
    patterns,
    overlayActions: actions,
  };
  fs.writeFileSync(path.join(OUT_DIR, "snapshot-latest.json"), JSON.stringify(snapshot, null, 2));

  const brief = renderDailyBrief(snapshot);
  fs.writeFileSync(path.join(OUT_DIR, "brief-latest.md"), brief);
  const dateTag = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(path.join(OUT_DIR, `brief-${dateTag}.md`), brief);

  console.log(`\n✅ 完成:`);
  console.log(`  诊断:  ${OUT_DIR}/diagnoses/`);
  console.log(`  共性:  ${OUT_DIR}/patterns-latest.json`);
  console.log(`  覆盖:  ${OUT_DIR}/optimization-overlay.json`);
  console.log(`  快照:  ${OUT_DIR}/snapshot-latest.json`);
  console.log(`  日报:  ${OUT_DIR}/brief-latest.md`);
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
