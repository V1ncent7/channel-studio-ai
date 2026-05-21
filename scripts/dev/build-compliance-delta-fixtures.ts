/**
 * Fixture generator for ComplianceDelta UI tests.
 *
 * Produces three golden fixture files that the frontend compliance
 * audit drawer (U03 / U12) can snapshot-test against. Each fixture
 * is derived from engine.ts + delta-aggregator.ts real output — never
 * hand-written — so when engine rules change, re-running this script
 * regenerates the fixture and CI diff catches the change before merge.
 *
 * Usage:
 *   npx tsx scripts/dev/build-compliance-delta-fixtures.ts
 *
 * Output:
 *   web/src/__fixtures__/compliance-delta.soften.json
 *   web/src/__fixtures__/compliance-delta.block.json
 *   web/src/__fixtures__/compliance-delta.drift.json
 *
 * See docs/COMPLIANCE-DELTA-FINAL.md §6 for the rationale and CI
 * guard strategy.
 */

import {readFileSync, writeFileSync, mkdirSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Bootstrap domain registry before any resolveDomainProfile call.
import "../../src/domains/bootstrap";

import {resolveDomainProfile, listDomains} from "../../src/domains/index";
import {validatePlan, applyRewrites} from "../../src/lib/compliance/engine";
import {scanDomainDrift} from "../../src/lib/compliance/domain-drift";
import {aggregateComplianceDeltas} from "../../src/lib/compliance/delta-aggregator";
import type {VideoPlan} from "../../src/types";

const FIXTURES_INPUT_DIR = path.resolve(__dirname, "fixtures-input");
const FIXTURES_OUTPUT_DIR = path.resolve(
  __dirname,
  "../../web/src/__fixtures__"
);

const cases = [
  {
    name: "soften",
    domain: "senior-life",
    inputFile: "plan-soften.json"
  },
  {
    name: "block",
    domain: "senior-life",
    inputFile: "plan-block.json"
  },
  {
    name: "drift",
    domain: "family-cooking",
    inputFile: "plan-drift.json"
  }
] as const;

const main = (): void => {
  // Ensure output directory exists (mkdir -p).
  mkdirSync(FIXTURES_OUTPUT_DIR, {recursive: true});

  for (const c of cases) {
    const inputPath = path.join(FIXTURES_INPUT_DIR, c.inputFile);
    const plan = JSON.parse(readFileSync(inputPath, "utf-8")) as VideoPlan;

    const profile = resolveDomainProfile(c.domain);

    // §3.3.1 — Clone BEFORE validatePlan so originalFullText is pre-rewrite.
    const planBeforeRewrite = structuredClone(plan);

    const report = validatePlan(plan, profile.complianceProfile, profile.id);

    // Apply soften rewrites so drift scanner sees the clean plan.
    const rewrittenPlan =
      Object.keys(report.rewrites).length > 0
        ? applyRewrites(plan, report)
        : plan;

    const drift = scanDomainDrift(rewrittenPlan, profile, listDomains());

    const deltas = aggregateComplianceDeltas(report, drift, planBeforeRewrite);

    const output = {
      _meta: {
        generatedAt: new Date().toISOString(),
        domain: c.domain,
        inputFile: c.inputFile,
        deltaCount: deltas.length,
        softenCount: report.softenCount,
        blockCount: report.blockingCount,
        warnCount: report.warnCount,
        driftCount: drift.totalHits
      },
      plan: planBeforeRewrite,
      deltas
    };

    const outputPath = path.join(
      FIXTURES_OUTPUT_DIR,
      `compliance-delta.${c.name}.json`
    );
    writeFileSync(outputPath, JSON.stringify(output, null, 2) + "\n", "utf-8");

    console.log(
      `[${c.name}] ${deltaCount(deltas)} deltas → ${path.relative(process.cwd(), outputPath)}`
    );
  }
};

const deltaCount = (
  deltas: ReturnType<typeof aggregateComplianceDeltas>
): string => {
  const by = {block: 0, soften: 0, warn: 0, drift: 0};
  for (const d of deltas) by[d.severity]++;
  return `${deltas.length} (block:${by.block} soften:${by.soften} warn:${by.warn} drift:${by.drift})`;
};

main();
