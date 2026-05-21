# Phase 3 Prompt Harness

A deterministic A/B runner for hook variants. Given one idea, it fires N parallel
`generateVideoPlan` calls — each forced to use a different `hookVariantId` — then
scores, validates, and ranks the resulting plans.

## What it is for

The Phase 1 attribution report (`data_analysis/phase1/report.md`) isolated
three strong hook shapes (first-person concrete, counter-intuitive warning,
seasonal urgency) and one losing shape (abstract "问题 + 3招"). Phase 2 landed
a `HOOK_VARIANTS` catalog and a `CTA_STRATEGIES` registry. Phase 3 — this
harness — closes the loop by running every shape against the same topic in
parallel so we can compare them apples-to-apples without worrying about
nondeterministic single-shot runs biasing the comparison.

## Usage

Three equivalent CLI shapes are supported:

```bash
# Fire the first 3 hook variants (count mode)
npm run harness -- "老人补钙避坑" --count=3

# Fire an explicit variant list (variants mode)
npm run harness -- "老人补钙避坑" \
  --variants=first_person_concrete_v1,counterintuitive_warning_v1,seasonal_urgency_v1

# Custom output directory
npm run harness -- "老人补钙避坑" --output=out/harness/补钙

# Pin a content preset (optional)
npm run harness -- "老人补钙避坑" --count=3 --preset=health_habit_explainer
```

Sanity guard: the `--count` flag accepts `1..6` (only six hook variants exist).

## Output structure

```
out/harness/<harnessId>/
  01-plan.json           # plan generated with variant #1
  02-plan.json           # plan generated with variant #2
  03-plan.json           # ...
  _summary.json          # winner + all variant scores
out/telemetry/<harnessId>.jsonl
                         # one JSONL event stream shared across all variants
```

`_summary.json` contains the full `HarnessRunResult`: `harnessId`, `idea`,
`outputDir`, per-variant `HarnessVariantResult` entries, `winnerIndex`, and
`winnerRationale`.

## Winner selection rules

The winner is the highest `hookScore` variant that ALSO passes both guards:

1. `bridgeOk === true` — Scene 1 → Scene 2 voiceover opens with an approved
   bridge phrase (see `APPROVED_SCENE_BRIDGES` in
   `src/lib/golden-script-formula.ts`).
2. `ctaBannedHits.length === 0` — neither the plan-level `callToAction` nor
   the last scene's voiceover/bullets contain any fragment in
   `ALL_BANNED_CTA_PHRASES`.

If no variant passes both guards, the highest-score variant still wins but
`winnerRationale` records the guard violation for downstream analysis.

## Telemetry events

One shared `RunLogger` is created per harness run (named after `harnessId`),
so every variant's events land in the same JSONL file:

| step                        | emitted when                                    |
|-----------------------------|-------------------------------------------------|
| `run.started`               | logger created                                  |
| `harness.run.started`       | harness begins dispatching variants             |
| `harness.variant.started`   | a variant's LLM call begins                     |
| `harness.variant.completed` | a variant's LLM call completes (status=failed on error) |
| `harness.winner.selected`   | winner index / rationale chosen                 |
| `run.completed`             | finalize called, latency rollup written         |

## Re-running a specific harness

The `harnessId` shows up as the directory name AND as the telemetry filename.
Each variant result also pins the same `runId` (harness and variant share a
logger by design — the run is one unit). To re-inspect:

```bash
cat out/harness/<harnessId>/_summary.json | jq '.winnerRationale, .variants[].hookScore'
jq -r '[.step, .status] | @tsv' out/telemetry/<harnessId>.jsonl
```

To re-run the same topic with the winning variant pinned:

```bash
CONTENT_PRESET_ID=<preset> \
  VIDEO_SCRIPT_PROVIDER=ark \
  npm run plan -- "老人补钙避坑"
# Then manually inspect and iterate.
```

For a fully reproducible A/B rerun, just re-invoke `npm run harness` with the
same `--variants` list — determinism of hook-variant selection is guaranteed
by the explicit list.

## Constraints & non-goals

- The harness is a research tool, not a production-critical path.
- No retry logic, no concurrency limits, no caching layer. Each harness run
  fires N real LLM calls in parallel.
- Only the hook dimension is varied per run. Comparing CTA strategies,
  voice presets, or topic templates is out of scope for Phase 3.
