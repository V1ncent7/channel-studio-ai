# Generation Telemetry

Deterministic observability for the Silver-Age video-generation pipeline.
Every `produce` / `plan` / `assets` run emits a JSONL event stream plus a
cross-reference on the output `plan.json`, so retention-outcome analysis can
correlate decisions (hook variant, voice preset, model used, prompt version)
to downstream performance without fuzzy keyword matching.

## What is logged

Each run writes one line per event to `out/telemetry/<runId>.jsonl`.
Events follow a uniform shape:

```jsonc
{
  "runId": "run-1776446761787-hrfx8b",   // matches plan.generationLineage.runId
  "ts": "2026-04-17T17:26:01.810Z",
  "step": "plan.scene.generated",        // dotted-path step name
  "status": "completed",                 // started | completed | failed | retried
  "latencyMs": 22,                       // present on timed() blocks
  "model": "doubao-seed-2-0-pro-260215", // present on LLM calls
  "promptVersion": "v1.0",               // present on prompted LLM calls
  "tokenUsage": {"input": 0, "output": 0},
  "input":  { /* truncated to ~2KB */ },
  "output": { /* truncated to ~2KB */ },
  "error":  "...",                       // only on status=failed
  "meta":   { /* arbitrary step-specific context */ }
}
```

### Steps emitted by the default pipeline

| Step                      | Where                                  | Notes                                          |
|---------------------------|----------------------------------------|------------------------------------------------|
| `run.started`             | auto on logger creation                | synthetic marker for file inspection           |
| `topic.resolved`          | entry-point scripts                    | carries user input                             |
| `plan.generating`         | `generate-plan.ts`, `generate-assets.ts` | wrapped via `log.timed` — start + complete    |
| `plan.completed`          | after LLM returns                      | output carries title + sceneCount              |
| `plan.scene.generated`    | per scene in `generate-plan.ts`        | one event per scene with id / duration / length |
| `assets.generating`       | `generate-assets.ts`                   | wraps `generateAssetsForPlan`                  |
| `assets.completed`        | after asset pack finishes              | sceneCount of generated assets                 |
| `producer.progress`       | `produce.ts`                           | mirrors each onProgress callback message       |
| `pipeline.produce`        | `produce.ts` (`timed` wrapper)         | whole-pipeline latency                         |
| `run.completed`           | auto on `log.finalize`                 | totalLatencyMs + failed count                  |

Additional step markers can be emitted by feature modules. The logger is
purely additive — missing steps never break the pipeline, and logging
errors are routed to stderr.

## File locations

```
out/telemetry/
  run-<unixMs>-<rand6>.jsonl     # per-run event stream
  _index.jsonl                   # one line per finalized run (for fleet queries)
```

The `plan.json` produced by any entry point carries a deterministic
cross-reference back to its telemetry file:

```jsonc
{
  "title": "春季养生秘诀",
  "hook": "…",
  "scenes": [ /* … */ ],
  "generationLineage": {
    "runId": "run-1776446761787-hrfx8b",
    "contentPresetId": "health_habit_explainer",
    "topicTemplateId": "medicine_reminder",
    "hookVariantId": "first_person_concrete_v1",
    "voicePresetId": "professional_female",
    "presenterPresetId": "wellness_professional",
    "coverStrategyId": "pain_point_contrast_v1",
    "bgmPresetId": "warm_daily",
    "visualStyleId": "realistic",
    "modelUsed": {
      "planLLM": "doubao-seed-2-0-pro-260215",
      "imageModel": "seedream-v2",
      "ttsEngine": "volcengine"
    },
    "promptVersions": {
      "plan.system": "v1.0",
      "plan.user": "v1.0"
    },
    "generatedAt": "2026-04-17T17:26:01.810Z"
  }
}
```

Per-scene lineage lives on each scene under `sceneLineage`:

```jsonc
{
  "id": "scene-1",
  "title": "开场钩子",
  "sceneLineage": {
    "roleHint": "hook",
    "hookStyle": "first_person_concrete_v1",
    "rewriteIterations": 2
  }
}
```

## Preset / prompt registry

Stable IDs for every attributable choice live in
`src/lib/preset-ids.ts`:

- `CONTENT_PRESET_IDS`, `PRESENTER_PRESET_IDS`, `TOPIC_TEMPLATE_IDS`,
  `VOICE_PRESET_IDS` — re-exported from the existing preset modules
- `VISUAL_STYLE_IDS`, `COVER_STRATEGY_IDS`, `BGM_PRESET_IDS` — declared
  here for preset families that did not have string IDs before
- `PROMPT_VERSIONS` — versioned identifiers for each LLM prompt; bump
  the string when the prompt changes in a way that affects attribution

`normalize*Id(...)` helpers validate whichever ID the caller passes and
fall back to the module default, preventing typos from polluting the
lineage record.

## Example queries

### Find all runs that used a specific hook style, show retention

Assuming a retention dataset is joined on `runId`:

```bash
jq -r 'select(.step == "hook.selected" and .meta.hookStyle == "first_person_concrete_v1") | .runId' \
  out/telemetry/*.jsonl \
  | sort -u \
  | while read runId; do
      jq --arg r "$runId" 'select(.runId == $r)' retention/*.jsonl
    done
```

### Fleet overview — latency and failure counts per run

```bash
jq -c '{runId, totalLatencyMs, failed, totalSteps}' out/telemetry/_index.jsonl \
  | column -t -s, -J
```

### Find runs where plan generation took > 30s

```bash
jq -c 'select(.step == "plan.generating" and .status == "completed" and .latencyMs > 30000) | {runId, latencyMs, meta}' \
  out/telemetry/*.jsonl
```

### Cross-reference a plan.json back to its telemetry

```bash
runId=$(jq -r '.generationLineage.runId' out/portrait-plan.json)
cat out/telemetry/$runId.jsonl | jq .
```

## Importing into DuckDB / pandas

The JSONL format is natively ingestable:

```sql
-- DuckDB
SELECT step, status, AVG(latencyMs) AS avg_ms, COUNT(*) AS n
FROM read_json_auto('out/telemetry/*.jsonl')
WHERE status = 'completed'
GROUP BY step, status
ORDER BY avg_ms DESC;
```

```python
# pandas
import pandas as pd
events = pd.concat(
    [pd.read_json(p, lines=True) for p in Path('out/telemetry').glob('run-*.jsonl')]
)
events.groupby('step').latencyMs.describe()
```

## Extending

- New pipeline step — import `createRunLogger` / `newRunId` at the entry
  point, then add `log.event(...)` or wrap the step in `log.timed(...)`.
- New preset family — add IDs to `preset-ids.ts`, add the field to
  `generationLineageSchema` in `src/schema.ts`, and set it when the
  preset is chosen.
- New prompt — add a versioned entry to `PROMPT_VERSIONS`.

The logger itself is dependency-free (pure `fs` + `JSON.stringify`) and
never throws — logging errors are written to stderr so the pipeline
keeps running.
