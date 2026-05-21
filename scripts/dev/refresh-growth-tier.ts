/**
 * BP-9 / M3+ — refresh-growth-tier
 *
 * Scans the SQLite schedule DB for published entries per domain and
 * produces a recommendation table for the `publishedSampleCount` and
 * `growthTier` capability fields used by each domain registration file
 * under the `src/domains` tree.
 *
 * Intentionally NOT auto-mutating — the cron output is a recommendation;
 * a human reviews + commits the actual domain registration edits.
 * Rationale:
 *   1. growthTier flips unlock real capabilities (AI suggest +
 *      analytics dashboard). Production rollouts deserve a human gate.
 *   2. The script can run nightly in CI for telemetry purposes
 *      without risk of unattended state mutation.
 *
 * Usage:
 *   npx tsx scripts/dev/refresh-growth-tier.ts
 *
 * Exit code: 0 when all domains agree with reality; 1 when at least one
 * is "behind" or "ahead" (CI nightly job can warn on non-zero).
 */

import "../../src/domains/bootstrap";
import {listDomains} from "../../src/domains";
import {createScheduleRepo} from "../../src/lib/schedule/schedule-repo";

const WARMING_UP_AT = 10;
const PRODUCTION_AT = 30;

type GrowthTier = "cold-start" | "warming-up" | "production";

const tierFor = (n: number): GrowthTier => {
  if (n >= PRODUCTION_AT) return "production";
  if (n >= WARMING_UP_AT) return "warming-up";
  return "cold-start";
};

interface Row {
  domainId: string;
  declaredCount: number | "—";
  declaredTier: GrowthTier | "—";
  actualCount: number;
  recommendedTier: GrowthTier;
  drift: "ok" | "behind" | "ahead";
}

const computeRows = (): Row[] => {
  const repo = createScheduleRepo();
  const topics = repo.listTopics();
  const topicDomainById = new Map<string, string>();
  for (const t of topics) {
    const md = t.metadata as Record<string, unknown> | null;
    const dom = typeof md?.domainId === "string" ? md.domainId : "senior-life";
    topicDomainById.set(t.id, dom);
  }
  const entries = repo.listEntries({status: "published"});
  const counts = new Map<string, number>();
  for (const e of entries) {
    const dom = topicDomainById.get(e.topicId) ?? "senior-life";
    counts.set(dom, (counts.get(dom) ?? 0) + 1);
  }

  const rows: Row[] = [];
  for (const d of listDomains()) {
    const declaredCount = d.capabilities?.publishedSampleCount ?? "—";
    const declaredTier = (d.capabilities?.growthTier as GrowthTier | undefined) ?? "—";
    const actualCount = counts.get(d.id) ?? 0;
    const recommendedTier = tierFor(actualCount);
    let drift: Row["drift"] = "ok";
    if (declaredTier === "—") {
      drift = actualCount > 0 ? "behind" : "ok";
    } else if (declaredTier !== recommendedTier) {
      const declaredIdx =
        declaredTier === "cold-start" ? 0 : declaredTier === "warming-up" ? 1 : 2;
      const recIdx =
        recommendedTier === "cold-start" ? 0 : recommendedTier === "warming-up" ? 1 : 2;
      drift = recIdx > declaredIdx ? "behind" : "ahead";
    }
    rows.push({
      domainId: d.id,
      declaredCount,
      declaredTier,
      actualCount,
      recommendedTier,
      drift
    });
  }
  return rows;
};

const fmt = (rows: Row[]): string => {
  const headers = ["domain", "declared", "actual", "→ tier", "drift"];
  const widths = [22, 22, 8, 14, 10];
  const fmtRow = (cells: string[]): string =>
    cells.map((c, i) => c.padEnd(widths[i]!)).join("");
  const lines: string[] = [fmtRow(headers), fmtRow(widths.map((w) => "-".repeat(w - 1)))];
  for (const r of rows) {
    const declared = `${r.declaredCount} / ${r.declaredTier}`;
    const arrow = r.drift === "ok" ? "✓" : r.drift === "behind" ? "↑ bump" : "↓ down";
    lines.push(
      fmtRow([
        r.domainId,
        declared,
        String(r.actualCount),
        r.recommendedTier,
        arrow
      ])
    );
  }
  return lines.join("\n");
};

const main = (): number => {
  console.log("BP-9 · 域成长档刷新建议\n");
  const rows = computeRows();
  console.log(fmt(rows));
  console.log("\n规则：cold-start (0-9) · warming-up (10-29) · production (30+)");
  console.log(
    "提示：本脚本只输出建议，**不会自动改 src/domains/*/index.ts**。请人工 review 后手工 commit。"
  );
  const drifted = rows.filter((r) => r.drift !== "ok");
  if (drifted.length > 0) {
    console.log(
      `\n${drifted.length} 个域档位与实际数据不一致：${drifted.map((r) => r.domainId).join(", ")}`
    );
    return 1;
  }
  console.log("\n所有域档位与实际数据一致。");
  return 0;
};

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(main());
}

export {computeRows, tierFor, WARMING_UP_AT, PRODUCTION_AT};
export type {GrowthTier as RefreshTier, Row as RefreshRow};
