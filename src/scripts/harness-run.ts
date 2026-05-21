/**
 * Harness CLI — Phase 3 prompt A/B runner.
 *
 * Usage:
 *   npm run harness -- "老人补钙避坑" --count=3
 *   npm run harness -- "老人补钙避坑" --variants=first_person_concrete_v1,counterintuitive_warning_v1
 *   npm run harness -- "老人补钙避坑" --output=out/harness/补钙
 *
 * Flags:
 *   --count=N       Number of variants (1..6). Uses the first N HOOK_VARIANTS.
 *   --variants=a,b  Comma-separated HookVariantId list. Overrides --count.
 *   --output=PATH   Output directory (default: out/harness/<harnessId>).
 *   --preset=ID     Optional contentPresetId.
 */

import "../lib/env";
import {generateVariants} from "../lib/prompt-harness/index";
import {HOOK_VARIANTS, type HookVariantId} from "../lib/hook-variants";

type CliArgs = {
  idea: string;
  count?: number;
  variantIds?: HookVariantId[];
  outputDir?: string;
  contentPresetId?: string;
};

const HOOK_VARIANT_KEYS = Object.keys(HOOK_VARIANTS) as HookVariantId[];

const parseArgs = (argv: string[]): CliArgs => {
  const flags = argv.filter((arg) => arg.startsWith("--"));
  const positional = argv.filter((arg) => !arg.startsWith("--"));
  const idea = positional.join(" ").trim();
  if (!idea) {
    throw new Error(
      'Usage: npm run harness -- "<idea>" [--count=N] [--variants=a,b,c] [--output=PATH] [--preset=ID]'
    );
  }

  const result: CliArgs = {idea};

  for (const flag of flags) {
    const [key, rawValue] = flag.slice(2).split("=", 2);
    const value = rawValue ?? "";
    if (key === "count") {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > HOOK_VARIANT_KEYS.length) {
        throw new Error(
          `--count must be an integer 1..${HOOK_VARIANT_KEYS.length} (got ${value}).`
        );
      }
      result.count = n;
    } else if (key === "variants") {
      const ids = value
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      for (const id of ids) {
        if (!HOOK_VARIANT_KEYS.includes(id as HookVariantId)) {
          throw new Error(
            `Unknown hook variant id: "${id}". Valid ids: ${HOOK_VARIANT_KEYS.join(", ")}`
          );
        }
      }
      result.variantIds = ids as HookVariantId[];
    } else if (key === "output") {
      result.outputDir = value;
    } else if (key === "preset") {
      result.contentPresetId = value;
    }
  }

  return result;
};

const resolveVariantIds = (cli: CliArgs): HookVariantId[] => {
  if (cli.variantIds && cli.variantIds.length > 0) {
    return cli.variantIds;
  }
  const count = cli.count ?? 3;
  return HOOK_VARIANT_KEYS.slice(0, count);
};

const pad = (s: string, width: number): string => {
  // Pad by character count (not byte count). Good enough for monospace CLI.
  if (s.length >= width) return s;
  return s + " ".repeat(width - s.length);
};

const renderTable = (args: {
  harnessId: string;
  idea: string;
  outputDir: string;
  variants: Array<{
    hookVariantId: HookVariantId;
    hookScore: number;
    bridgeOk: boolean;
    ctaBannedHits: string[];
    error?: string;
  }>;
  winnerIndex: number;
}): string => {
  const headers = ["Variant", "Hook score", "Bridge", "CTA guards", "Notes"];
  const rows: string[][] = [headers];

  args.variants.forEach((v, i) => {
    const notes: string[] = [];
    if (i === args.winnerIndex) notes.push("winner");
    if (v.error) notes.push(`error: ${v.error.slice(0, 40)}`);
    if (!v.error && !v.bridgeOk) notes.push("bridge missing");
    if (v.ctaBannedHits.length > 0) {
      notes.push(`banned: ${v.ctaBannedHits.slice(0, 2).join(",")}`);
    }
    rows.push([
      v.hookVariantId,
      String(v.hookScore),
      v.bridgeOk ? "ok" : "fail",
      v.ctaBannedHits.length === 0 ? "ok" : "fail",
      notes.join("; ")
    ]);
  });

  const widths = headers.map((_, col) =>
    rows.reduce((max, row) => Math.max(max, (row[col] ?? "").length), 0)
  );

  const lines: string[] = [];
  lines.push(`Harness: ${args.harnessId}`);
  lines.push(`Idea: ${args.idea}`);
  lines.push(`Output: ${args.outputDir}/`);
  lines.push("");
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    lines.push(row.map((cell, c) => pad(cell ?? "", widths[c])).join(" | "));
    if (r === 0) {
      lines.push(widths.map((w) => "-".repeat(w)).join("-+-"));
    }
  }
  return lines.join("\n");
};

const main = async (): Promise<void> => {
  const cli = parseArgs(process.argv.slice(2));
  const variantIds = resolveVariantIds(cli);

  process.stdout.write(
    `Starting harness with ${variantIds.length} variant(s): ${variantIds.join(", ")}\n`
  );

  const result = await generateVariants({
    idea: cli.idea,
    hookVariantIds: variantIds,
    contentPresetId: cli.contentPresetId,
    outputDir: cli.outputDir
  });

  const table = renderTable({
    harnessId: result.harnessId,
    idea: result.idea,
    outputDir: result.outputDir,
    variants: result.variants,
    winnerIndex: result.winnerIndex
  });
  process.stdout.write(`\n${table}\n\n`);
  process.stdout.write(`Winner rationale: ${result.winnerRationale}\n`);
};

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  process.stderr.write(`[harness] ${msg}\n`);
  process.exit(1);
});
