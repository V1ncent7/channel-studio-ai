# Phase 3 Architecture Review — Silver-Age WeChat Video Generation Platform

> **Generated**: Phase 3 architect-subagent audit
> **Scope**: read-only system-wide survey of `src/` as of commit `0d1548d` (post Phase-2 + harness landing)
> **Context**: Phase 1 attribution report — [data_analysis/phase1/report.md](../data_analysis/phase1/report.md) (not duplicated here)

---

## Section 1 — Module Map

### Entry points (`src/scripts/*`)

| File | Lines | Responsibility |
|---|---|---|
| `src/scripts/produce.ts` | 351 | Full pipeline CLI: idea → plan → assets → render. Writes generation lineage onto plan.json. |
| `src/scripts/generate-plan.ts` | 120+ | Plan-only CLI — populates `hookVariantId` in lineage (unlike `produce.ts`). |
| `src/scripts/generate-assets.ts` | — | Assets-only CLI, reuses existing plan.json's runId if present. |
| `src/scripts/render-video.ts` | — | Render-only CLI (plan + manifest → MP4). |
| `src/scripts/ui-server.ts` | 1432 | Local HTTP server (port 3210) with job queue, SSE-ish polling, static file serving, editor/calendar/trends/publishing/accounts/analytics endpoints. |
| `src/scripts/scrape-detail-deep.ts` | 351 | Puppeteer CDP scraper pulling WeChat retention curves. Isolated from main pipeline. |
| `src/scripts/harness-run.ts` | 172 | Phase 3 Prompt Harness CLI — parallel hook A/B. |
| `src/scripts/fetch-channel-stats.ts`, `extract-weixin-stats.ts`, `phase1-report.ts`, `refresh-content.ts` | — | Data-pipeline / retrospective-analysis utilities. |
| `src/scripts/generate-top-2-*.ts`, `regenerate-voiceover.ts`, `regenerate-tts.ts`, `generate-short-clips.ts`, `generate-knowledge-base.ts`, `generate-avatar.ts`, `generate-presenters.ts`, `generate-outro-assets.ts`, `fetch-bgm.ts` | — | One-off tooling scripts. |

### LLM provider layer

| File | Role |
|---|---|
| `src/lib/openai.ts` | Unified JSON-requesting facade for Ark (SSE streaming) and OpenAI (responses API). Defines `SYSTEM_PROMPT_DEFAULT`, `createVideoPlan`, `createCreativeBrief`, `reviewVideoPlan`, `generateVideoPlan`. |
| `src/lib/volcengine.ts` | Volcengine TTS implementation. |
| `src/lib/seedance.ts` | Seedance (Volcengine video) wrapper. |
| `src/lib/edge-tts.ts` | Free Edge-TTS fallback (Python subprocess). |
| `src/lib/tts-engine.ts` | Multi-engine TTS strategy: volcengine → qwen3 → minimax → edge-tts. |
| `src/lib/video-engine.ts` | Multi-engine video generation strategy. |
| `src/lib/knowledge-base.ts` | Topic-keyed authoritative content lookup injected into plan prompts. |

### Content strategy

| File | Role |
|---|---|
| `src/lib/hook-variants.ts` (439 L) | Hook A/B catalog + scoring heuristics + LLM-assisted `selectBestHook`. |
| `src/lib/cta-strategies.ts` | CTA strategy catalog with `pickCtaStrategy` + banned-phrase validator. |
| `src/lib/golden-script-formula.ts` | Section-level validator (hook/resonance/core/cta); bridge validator between scene 1 → 2. |
| `src/lib/elder-content.ts` | 5 content presets (health_habit_explainer, chronic_disease_education, etc.). |
| `src/lib/topic-templates.ts` | 6 topic templates with LLM-classified routing. |
| `src/lib/topic-asset-library.ts` | Per-topic BGM, colors, transitions, typography. |
| `src/lib/presenter-presets.ts`, `presenter-voice.ts` | 4 presenter personas + prompt-injection voice brief. |
| `src/lib/voice-presets.ts`, `voice-preset-resolver.ts` | 4 voice profiles + resolver. |
| `src/lib/voiceover-limits.ts` | Shared character-length constraints (hook/core/cta). |
| `src/lib/voiceover-rewriter.ts` | LLM-based voiceover enrichment + TTS regeneration. |
| `src/lib/visual-style.ts`, `visual-director.ts` | Three visual-style anchors + Visual Director structured prompts. |
| `src/lib/health-content-compliance.ts`, `content-type-classifier.ts` | Compliance filters + content-type inference. |
| `src/lib/solar-term-calendar.ts`, `series-memory.ts` | Seasonal boosts + cross-episode continuity. |

### Plan / script orchestration

| File | Role |
|---|---|
| `src/lib/iterative-plan-agent.ts` (564 L) | Full agent loop: brief → enriched idea → initial plan → iterative revision → hook A/B → voiceover enrichment. |
| `src/lib/planning-harness.ts` (208 L) | `refineVideoPlanLocally`, `assessVideoPlan` — deterministic post-processing and validation. |
| `src/lib/narrative-continuity.ts` | Deterministic scene-arc validator (hook/tension/resolution/CTA). |
| `src/lib/producer.ts` (1079 L) | Both legacy `prepareVideoDraft` and V2 `prepareVideoDraftV2` orchestrators; `produceVideo`, `generateAssetsForDraft`, `renderVideoDraft`. Selects pipeline via `USE_LEGACY_PIPELINE`. |
| `src/lib/agent-framework/*` | V2 orchestrator (Kahn's topo-sort), 7 adapters wrapping existing modules, registry, shared context/state. |
| `src/lib/character-workshop.ts` | Generates CharacterBible + setting consistency clause. |
| `src/lib/motion-brief.ts` | Ken-Burns preset selection per scene. |
| `src/lib/consistency.ts` | Per-scene keyword/risk scoring + sync-state tracking. |
| `src/lib/quality-gate.ts` | Vision-based asset quality assessment (opt-in via `QUALITY_GATE_ENABLED`). |
| `src/lib/autonomous-resolver.ts` | Iterative "react loop" for high-risk scene fixing (currently `MAX_RESOLVE_ITERATIONS=1`). |
| `src/lib/review-policy.ts` | Applies auto-approval policy, selects key nodes, runs golden-script & wechat fit validators. |

### Asset generation

| File | Role |
|---|---|
| `src/lib/assets.ts` (795 L) | Orchestrates image + TTS + video per scene in parallel; retry wrapper; background music generation. |
| `src/lib/bgm.ts` | Procedural + curated BGM selection (spawnSync ffmpeg). |
| `src/lib/stock-material.ts` | Pexels / Pixabay stock footage integration. |
| `src/lib/image-cache.ts` | SHA-256 + semantic (vector) cache using Ark embeddings. |
| `src/lib/tts-cache.ts` | TTS response cache. |
| `src/lib/sfx.ts` | Scene mood classification. |
| `src/lib/tts-humanizer.ts` | Filler-word injection for naturalness. |
| `src/lib/audio-signature.ts` | Brand audio signature generation. |

### Rendering (Remotion)

| File | Role |
|---|---|
| `src/lib/render.ts` (96 L) | Spawns Remotion CLI (async, NOT spawnSync). Writes plan snapshot, generates thumbnail. |
| `src/Video.tsx`, `src/Root.tsx`, `src/components/**` | Remotion composition. |
| `src/lib/thumbnail.ts` | ffmpeg-based MP4 thumbnail extraction. |
| `src/lib/cover-composer.ts`, `cover-image.ts` | Post-render cover-image composition + readability check. |
| `src/lib/captions.ts`, `caption-export.ts`, `nlp-subtitle-split.ts`, `subtitle-correction.ts` | Subtitle cue building, NLP segmentation, Levenshtein correction. |
| `src/lib/text-fit.ts`, `duration-estimator.ts` | Text fitting / speech duration math. |
| `src/lib/video-description.ts` | LLM-generated WeChat description. |

### Observability / telemetry

| File | Role |
|---|---|
| `src/lib/generation-logger.ts` | JSONL run logger, `out/telemetry/<runId>.jsonl` + `_index.jsonl`. **Only used in 3 CLI scripts.** |
| `src/lib/trace.ts` (46 L) | `TraceWriter.log()` — file-per-run JSON trace. **Rewrites the whole trace file on every log call.** |
| `src/lib/performance-tracker.ts` | Retention/performance ingestion (no main-pipeline callers). |
| `src/lib/performance-insights.ts` | Tier classification + winning-title formulas (no main-pipeline callers; only `generate-top-2-*` scripts). |
| `src/lib/performance-import.ts`, `analytics-engine.ts`, `trending-monitor.ts`, `publishing-queue.ts`, `account-manager.ts`, `ab-testing.ts` | UI-server-facing analytics surface. |

### Data + schema

| File | Role |
|---|---|
| `src/schema.ts` | Zod + JSON schema for `VideoPlan`, `GenerationLineage`, `SceneLineage`. |
| `src/types.ts` | Derived TS types, component props, framework types. |
| `src/lib/preset-ids.ts` | Aggregates stable preset IDs for lineage. |
| `src/lib/preset-resolver.ts` | Generic `createPresetResolver` factory. |
| `src/lib/strategy-overrides.ts` | Strategy editor history persistence. |
| `src/data/content-schedule.ts` | Seasonal schedule data. |

### Integration glue

| File | Role |
|---|---|
| `src/lib/env.ts` | Loads dotenv. **No typed config object.** |
| `src/lib/paths.ts`, `args.ts`, `format.ts`, `media.ts` | Misc utility helpers. |
| `src/lib/wechat-video-channel.ts`, `platform-adapter.ts` | Platform-specific briefs. |
| `src/lib/readability-scorer.ts` | Text readability scoring. |
| `src/lib/llm-cache.ts` | **Dead code — not imported anywhere in `src/`.** |
| `src/lib/pipeline-checkpoint.ts` | **Dead code — not imported anywhere in `src/`.** |

### External surface (UI / scrapers)

`src/scripts/ui-server.ts`, `src/scripts/scrape-detail-deep.ts`, `web/app.js` (plain JS, acknowledged).

---

## Section 2 — Architectural Issues

### 2.1 Stale CLAUDE.md claims (informational)

Two "known issues" in `CLAUDE.md` are stale:
- `src/lib/render.ts:15` uses async `spawn`, **not** `spawnSync` — event loop is not blocked during render.
- `src/scripts/ui-server.ts:240-248` has `trimJobHistory` keyed off `MAX_JOB_HISTORY=100` plus a persist-to-disk restore-on-startup path (lines 257-285). The in-memory map is bounded.

These claims should be retired or rewritten before future agents chase non-issues.

### 2.2 Duplicated env-var defaults cause silent drift (High impact, S effort)

| Env var | Location A | Location B | Divergence |
|---|---|---|---|
| `VIDEO_HTTP_TIMEOUT_MS` | `src/lib/openai.ts:352` default `180000` | `src/lib/assets.ts:63` default `90000` | 2× ratio |
| `ASSET_CONCURRENCY` | `src/lib/producer.ts:662`, `autonomous-resolver.ts:181`, `quality-gate.ts:91` default `3` | `src/lib/assets.ts:684` default `6` | 2× ratio |
| `VOLC_VIDEO_SCENE_LIMIT` | `src/scripts/ui-server.ts:296` default `"2"` | `src/lib/assets.ts:537,663` default `"99"` | Catastrophic (UI suggests caps at 2, library defaults to 99) |
| `ARK_BASE_URL` | Hardcoded default in 8+ files | — | Any upstream change requires 8 edits |

**Impact**: correctness (inconsistent caps), maintainability, hidden bugs across code paths. **ROI**: S × High. Recommended fix: centralize in `src/lib/env.ts` as a typed config object.

### 2.3 Dead modules in `src/lib/` (Medium impact, S effort)

- `src/lib/llm-cache.ts` — exports `withLlmCache`, `getCachedLlmResponse`, `setCachedLlmResponse`. No `src/` consumer. `CLAUDE.md` claims it is "enabled by default".
- `src/lib/pipeline-checkpoint.ts` — exports `checkpointExists`, `checkpointAllExist`, etc. No `src/` consumer.

**Impact**: developer confusion, stale docs, misleading design surface. **ROI**: S × Med. Recommended: either wire them in or delete them.

### 2.4 `TraceWriter` O(n²) disk I/O (High impact, S effort)

`src/lib/trace.ts:20-33` — every `log()` call serializes the full in-memory `entries[]` and rewrites the trace file. For long runs (20+ scenes × 4-5 events × retries) this is quadratic disk traffic plus blocks the pipeline for large JSON writes. Note also the swallowed write error on line 31.

**Impact**: latency, scaling to longer pipelines, silent write failures. **ROI**: S × High. Fix: use `appendFileSync` of JSONL (matches `generation-logger.ts` pattern) or flush-on-close.

### 2.5 Two parallel telemetry systems (Medium impact, M effort)

- `src/lib/trace.ts` is called everywhere (openai, assets, producer, iterative-plan-agent, agent-framework/orchestrator, etc.).
- `src/lib/generation-logger.ts` is called only in 3 CLI scripts: `produce.ts:32`, `generate-plan.ts:31`, `generate-assets.ts:33`. Not in `ui-server.ts`.

**Impact**: UI-originated jobs emit TraceWriter entries but no structured JSONL events. Phase 1 attribution analysis cannot correlate UI jobs to retention outcomes. Double maintenance burden. **ROI**: M × Med. Recommended: add `createRunLogger` to `ui-server.ts:runJob`, and/or wrap TraceWriter so every `.log()` also emits a telemetry event.

### 2.6 Two plan-generation code paths (High impact, M effort)

- `src/lib/openai.ts:698 generateVideoPlan` — simple brief → initialPlan → review → maybe-revise.
- `src/lib/iterative-plan-agent.ts:211 runIterativePlanAgent` — full agent loop with character/setting/voice/content-type/structural/seasonal/series/knowledge/hook/bridge clauses + hook A/B + mandatory voiceover enrichment.

Callers:
- `generateVideoPlan` is exported from `openai.ts` but **never called from `src/`** (only its helpers `createVideoPlan`, `createCreativeBrief`, `requestJson` are used by the agent).
- `runIterativePlanAgent` is the only real plan generator, called from `src/lib/producer.ts:325` and `src/lib/agent-framework/adapters/iterative-plan.adapter.ts`.

**Impact**: ~100 LOC in `openai.ts` (reviewVideoPlan, PLAN_REVIEW_SCHEMA, merging logic) is unused code. New contributors will hit the simpler path and miss the agent-grade path. **ROI**: M × High. Recommended: delete `generateVideoPlan`, `reviewVideoPlan`, `PLAN_REVIEW_SCHEMA`, and keep only `createVideoPlan` + `createCreativeBrief` + `requestJson`.

### 2.7 Two pipeline implementations with env-gated switch (High impact, M effort)

- `src/lib/producer.ts:233 prepareVideoDraft` — legacy hardcoded sequential pipeline (553 lines).
- `src/lib/producer.ts:955 prepareVideoDraftV2` — uses `AgentOrchestrator` (100 lines).
- Selector: `src/lib/producer.ts:1064` — `USE_LEGACY_PIPELINE === "true"` fallback.

Problems:
- V2 is the default (good), but V1 is still fully maintained (same visual-style enrichment + topic transitions + motion brief wiring are duplicated at producer.ts:340-373 and producer.ts:996-1034).
- When legacy drifts from V2, errors will be masked by the env flag.

**Impact**: 300+ LOC duplicated, divergence risk, test burden doubled. **ROI**: M × High. Recommended: either delete `prepareVideoDraft`, or lift the "final enrichment" (brand identity, disclaimer, transitions, Ken Burns) into a shared post-orchestrator step called from both.

### 2.8 Three overlapping duration-estimation heuristics (Medium impact, S effort)

- `src/lib/duration-estimator.ts` — syllable-based `estimateSpeechDuration` + `estimateReadingDuration` (5.5 chars/sec default at line 163).
- `src/lib/planning-harness.ts:80-96 estimateReadableSeconds` — ad-hoc CJK/English heuristic with scene-role branching (cjkRate 7.0/6.0/5.0).
- `src/lib/consistency.ts:255` — `voiceover.length / durationInSeconds > 9.5` density check.
- `src/lib/planning-harness.ts:175` — same pattern, threshold `> 10.5`.
- `src/lib/assets.ts:438` — `ELDER_CHARS_PER_SEC = 5.5` constant re-declared.
- `src/lib/assets.ts:463` — `charsPerSec > 7.0` padding trigger.

Two different code paths produce two different "is this too fast" thresholds (9.5 vs 10.5) and two different constants (5.5 vs 7.0). `SCENE_ROLE_PACE_MULTIPLIER` in duration-estimator.ts and `cjkRate = isHook ? 7.0 : isClosing ? 5.0 : 6.0` in planning-harness.ts encode the same concept with incompatible numbers.

**Impact**: correctness — different layers disagree on what "too fast for elderly viewers" means. **ROI**: S × Med. Recommended: route every density check through `duration-estimator.ts`.

### 2.9 `SceneRole` type declared twice (Low impact, S effort)

- `src/lib/duration-estimator.ts:111` — `export type SceneRole = keyof typeof SCENE_ROLE_PACE_MULTIPLIER` (includes "fallback").
- `src/lib/voiceover-limits.ts:15` — `export type SceneRole = "hook" | "core" | "cta"` (no fallback).

Consumers import whichever. Silent divergence. **ROI**: S × Low. Recommended: keep canonical in `voiceover-limits.ts`, re-export from duration-estimator.

### 2.10 `resolveVoiceProfile` reimplements `createPresetResolver` with extra env-fallback (Low impact, S effort)

`src/lib/voice-presets.ts:126-138` does not use `src/lib/preset-resolver.ts:14 createPresetResolver`. The other preset modules (`elder-content.ts:77`, `topic-templates.ts:366`) do. Inconsistency; 12 lines of near-duplicate logic.

**Impact**: maintainability. **ROI**: S × Low. Recommended: extend `createPresetResolver` to accept an optional `envLookup` function, then use it for voice presets.

### 2.11 `assets.ts` exceeds 800-line coding-style ceiling (Medium impact, M effort)

`src/lib/assets.ts` is 795 lines with four distinct responsibilities: prompt construction (buildStyleAnchor / buildImagePrompt / buildVideoPrompt / getShotDirection), HTTP providers (Ark image, OpenAI image, URL downloads), audio orchestration (generateAudioAsset), and timeline merging (mergeSceneWithAsset, mergePlanWithAssets). Mixes transport, prompting, and domain math.

**Impact**: maintainability — cohesion is low within the file. **ROI**: M × Med. Recommended split:
- `src/lib/asset-prompts.ts` — buildStyleAnchor, buildImagePrompt, buildVideoPrompt, getShotDirection, extractCharacterAnchor.
- `src/lib/image-providers.ts` — generateImageWithArk, generateImageAsset (the provider selection).
- `src/lib/scene-asset-pipeline.ts` — generateSceneAsset, generateAssetsForPlan, retry wrapper.
- `src/lib/scene-merge.ts` — mergeSceneWithAsset, mergePlanWithAssets, getBulletReadingTime.

### 2.12 Silent TTS fallback error swallowing (High impact, S effort)

`src/lib/tts-engine.ts:258-270` — the fallback loop does:

```ts
for (const fallbackEngine of fallbacks) {
  try {
    return await synthesizeSpeech(text, {...options, engine: fallbackEngine});
  } catch {
    // Continue to next fallback
  }
}
throw primaryError;
```

Only the primary error is rethrown; intermediate engine failures are silently dropped with no trace logging. If all 4 engines fail, the operator sees only the first (often least-informative) error.

**Impact**: debuggability — cannot correlate TTS fallback cascades to outages. **ROI**: S × High. Fix: accumulate errors and throw an aggregated message; emit `tts.fallback.failed` trace events inside the catch.

### 2.13 `persistJobs()` writes the full job list on every status transition (Medium impact, S effort)

`src/scripts/ui-server.ts:165-171 setJobStatus` calls `persistJobs()` on every transition to terminal states (line 169) — and `persistJobs()` writes the entire array (line 262) synchronously. With 3 concurrent jobs × many log events × multiple state changes, this thrashes disk.

**Impact**: UI latency, SSD wear. **ROI**: S × Med. Fix: debounce persistJobs (100ms throttle) or write per-job files.

### 2.14 `ui-server.ts` SSE pattern inconsistency (Low impact, S effort)

Despite the task's mention of a "SSE streaming fix" commit, the actual `ui-server.ts:729-1422` is polling-based (clients GET `/api/jobs/:id` repeatedly). The trace/progress pipeline is not SSE. The SSE fix (commit `a0dfbd2`) was for the Ark LLM client in `src/lib/openai.ts:380-468` — unrelated to the UI.

**Impact**: None if polling is intentional. But the `a0dfbd2` commit message could be read as "UI streaming fixed" when it isn't. **ROI**: S × Low. Recommended: document in `docs/` which layer uses SSE and which uses polling.

### 2.15 Zod subtitle segment schema missing cross-field validation (Medium impact, S effort)

`src/schema.ts:83-89`:

```ts
subtitleSegments: z.array(z.object({
  text: z.string().min(1),
  startMs: z.number().min(0),
  endMs: z.number().positive()
}))
```

No check that `endMs > startMs`, no check that segments are ordered, no check that `endMs_i <= startMs_{i+1}` (non-overlapping). `src/lib/consistency.ts:246-248` reads `segment.text.length` but never validates structure.

**Impact**: bad TTS response can produce malformed cues that Remotion renders as overlapping/negative-duration overlays. **ROI**: S × Med. Fix: `.refine((seg) => seg.endMs > seg.startMs, "endMs must exceed startMs")` on the segment; `.refine((arr) => arr.every((s, i, a) => i === 0 || s.startMs >= a[i-1].startMs))` on the array.

### 2.16 Lineage written inconsistently across entry points (Medium impact, S effort)

- `src/scripts/generate-plan.ts:100-119` writes `hookVariantId` and `sceneLineage.hookStyle`.
- `src/scripts/produce.ts:69-91` writes the plan-level lineage **without** `hookVariantId`, `coverStrategyId`, `bgmPresetId` or any `ctaStyle` lineage.
- `src/schema.ts:8-25` defines all those fields as optional — so there's no schema enforcement of "the full set".

**Impact**: Phase 1 attribution can correlate hook variant to retention only for plans created via `npm run plan`, not via `npm run produce`. **ROI**: S × Med. Fix: lift lineage-building into `producer.ts` where `runIterativePlanAgent` returns the `hookVariantId` (already threaded through at iterative-plan-agent.ts:344).

### 2.17 `CTA_STRATEGIES` + `pickCtaStrategy` not invoked in default path (High impact, M effort)

`src/lib/cta-strategies.ts` is only consumed by:
- `src/lib/voiceover-rewriter.ts:54` (only runs on user-initiated rewrite)
- `src/lib/golden-script-formula.ts:22` (validation only)

The default plan-generation pipeline `runIterativePlanAgent` never calls `pickCtaStrategy` nor injects `renderCtaPromptClause` into the LLM prompt. Hook variant guidance is injected (iterative-plan-agent.ts:301), CTA strategy is not. This contradicts Phase 1's documented need to steer CTAs away from templated "快收藏转发给家人".

**Impact**: share-rate lever stays broken until the user manually rewrites the voiceover. **ROI**: M × High. Fix: mirror the hook-variant injection at iterative-plan-agent.ts:~305 — `pickCtaStrategy(idea, contentPresetId, commentHook)` → append `renderCtaPromptClause(...)` to `enrichedIdea`.

### 2.18 Magic-number padding constants scattered (Low-Med impact, S effort)

`src/lib/assets.ts:438,439,457,462,463,473` all live in one function but contain unnamed constants:
- `ELDER_CHARS_PER_SEC = 5.5` (named)
- `MIN_BULLET_HOLD_SEC = 1.4` (named)
- `1.2` inline (title read buffer, line 457)
- `0.5` (pacing multiplier, line 463)
- `0.5` (maxLlmPadding, line 473, comment says 0.5 but variable is actually named)
- `7.0` (pacePadding trigger threshold, line 463)

Plus `deriveScenePaddingConfig` at `src/lib/voice-presets.ts:161-172` produces `0.2 / 0.15 / 0.2` magic defaults.

**Impact**: maintainability — tuning requires hunting across files. **ROI**: S × Low. Fix: hoist all padding constants into `voice-presets.ts` next to `deriveScenePaddingConfig`, and accept them as input to `mergeSceneWithAsset`.

### 2.19 Circular-dependency workaround via `await import()` (Low impact, S effort)

- `src/lib/hook-variants.ts:438` — `const {requestJson} = await import("./openai");`
- `src/lib/autonomous-resolver.ts:68` — `const {requestJson} = await import("./openai");`
- `src/lib/ab-testing.ts:266` — `const {resolveVoiceProfile} = await import("./voice-presets");`

Indicates real circular dependencies. Increases startup cost, obscures the dependency graph. **ROI**: S × Low. Fix: extract `requestJson` + provider types into `src/lib/llm-client.ts` (no upward imports) so any module can import it eagerly.

### 2.20 Legacy/V2 producer both touch the plan post-orchestration (Medium impact, S effort)

Brand identity defaults, persistent title, health disclaimer, topic transitions, motion-brief wiring appear at:
- `src/lib/producer.ts:340-373` (legacy)
- `src/lib/producer.ts:996-1034` (V2)

Same code, duplicated. A bug fix in one will silently skip the other. Already tracked under issue 2.7 but worth calling out alone because the lift is trivial (extract `enrichPlanWithDefaults(plan, ctx)`).

### 2.21 Strict-mode guard on `presenterOverlay` is lossy (Low impact, S effort)

`src/lib/openai.ts:660` — `const {presenterOverlay: _drop, ...cleanPlan} = plan as Record<string, unknown>;` — the LLM sometimes emits `presenterOverlay`, which is stripped silently. This feels like a prompt-engineering bandaid. Better to remove the field from `videoPlanJsonSchema` entirely so the LLM cannot emit it. `src/schema.ts:46-58` keeps it in the Zod schema though, so downstream code can still attach it.

**Impact**: cosmetic. **ROI**: S × Low.

### 2.22 `consistency.ts` mixes Unicode-escaped Chinese with plain Chinese (Low impact, S effort)

`src/lib/consistency.ts:227-234` uses `\u5065\u5eb7...` escapes whereas the rest of the file writes plain Chinese. Likely residue of a past encoding bug. **ROI**: S × Low. Cosmetic cleanup.

### 2.23 `produce.ts` TTS + image env vars under wrong names (Low impact, S effort)

`src/scripts/produce.ts:81-82` reads `process.env.VIDEO_IMAGE_MODEL` and `process.env.VIDEO_TTS_ENGINE` — but the rest of the codebase uses `ARK_IMAGE_MODEL` (assets.ts:306) and `TTS_ENGINE` (tts-engine.ts:58). So the lineage written into plan.json for these two fields is almost always `undefined`.

**Impact**: lineage incompleteness. **ROI**: S × Low.

### 2.24 `Promise.allSettled` failures logged but results never used (Low impact, S effort)

`src/lib/producer.ts:662-668` runs stale-scene regeneration as:

```ts
await Promise.allSettled(batch.map((sceneId) => regenerateDraftSceneAssets(...)));
```

Rejections are neither logged nor counted. A silent scene-regen failure before render produces a silently-broken final video.

**Impact**: silent failure mode. **ROI**: S × Med. Fix: iterate results; emit trace event per rejection; abort render if N failures exceed threshold.

### 2.25 `autonomous-resolver.ts` caps iterations at 1 (Low impact, S effort)

`src/lib/autonomous-resolver.ts:35` — `const MAX_RESOLVE_ITERATIONS = 1;`. The module's top-level docstring at line 5 advertises multi-iteration escalation. In practice only 1 pass runs. Either dead capability, or a forgotten tuning knob.

**Impact**: capability/doc drift. **ROI**: S × Low.

### 2.26 No test coverage for 80%+ of `src/lib/` (see Section 5)

Only 8 test files exist for 80+ library modules. Details in Section 5.

---

## Section 3 — Hot Path Analysis

### End-to-end latency budget (rough order-of-magnitude)

| Step | Typical latency | Cap/variability |
|---|---|---|
| `createCreativeBrief` LLM call (iterative-plan-agent.ts:248) | 10-30s | Short — capped by `VIDEO_HTTP_TIMEOUT_MS` |
| `createVideoPlan` initial LLM call | 30-90s | Doubao reasoning window ≤ 180s |
| `runIterativePlanAgent` revision loop | up to 3× plan call + 1× wechat-fit | 90-300s worst case (pro mode) |
| `selectBestHook` A/B LLM call (hook-variants.ts:420) | +10-20s | Opt-in via `HOOK_AB_ENABLED` |
| `enrichVoiceovers` | +15-30s | Triggered when any core voiceover < 60 chars |
| `generateCharacterBible` | 10-20s | Always on in pro mode |
| `generateVisualDirectives` | 10-20s | Per-scene structured generation |
| `generateAssetsForPlan` (parallel scenes, `ASSET_CONCURRENCY=6`) | 30-90s wall-clock | Each scene: ~5s image + ~2s TTS |
| Seedance video (opt-in, per enabled scene) | 30-60s each | Dominant if `--with-seedance` |
| `assessGeneratedAssets` quality gate | 20-60s | Opt-in; vision API per scene |
| `renderPlanToVideo` (Remotion) | 40-90s | CPU-bound; x264 medium preset |
| `composeCoverImage` + `generateVideoDescription` (parallel) | ~5s | Post-render |

**Total walkthrough**: 3-8 minutes end-to-end for a 6-scene portrait video without Seedance; 6-15 minutes with Seedance.

### Where latency lives

1. **Plan generation (30-50% of total time)**. Three things pile up: initial LLM + potential revision + hook A/B + voiceover enrichment. Dominated by Ark streaming latency. Cannot parallelize (strict sequential dependency).
2. **Remotion render**. Uses async spawn (render.ts:15) so the event loop is free, but x264 encoding is CPU-bound.
3. **Seedance video**. When enabled, by far the slowest step.

### Silent failure modes

| Where | What fails silently |
|---|---|
| `src/lib/tts-engine.ts:267` | Intermediate fallback engine errors are caught without logging. |
| `src/lib/trace.ts:31` | `.catch(() => {})` — trace write errors are swallowed. |
| `src/lib/producer.ts:665` | `Promise.allSettled` rejections are neither counted nor logged. |
| `src/lib/agent-framework/orchestrator.ts:192-197` | Layer failures are logged but the pipeline continues; `results.filter rejected` throws away the error detail. |
| `src/lib/assets.ts:614-620` | Seedance failures silently fall back to static image. No telemetry event counting fallback rate. |
| `src/lib/iterative-plan-agent.ts:468-473` | Revision-LLM failure silently uses bestPlan. No telemetry counting this. |
| `src/lib/voiceover-rewriter.ts:266` | `catch {}` swallows plan comment hook regeneration errors. |
| `src/lib/hook-variants.ts:~436` | `selectBestHook` swallows LLM errors (comment says "keeps original"). |

### Concurrency hazards

1. **`TraceWriter.pendingWrite` chain** (trace.ts:29-32): writes are serialized via a promise chain, but `log()` is not awaited in most call sites (e.g., `src/lib/agent-framework/orchestrator.ts:109,147,169`). Parallel agents within a layer can enqueue writes faster than they drain; trace file grows unboundedly since each write is the full entries array.
2. **`iterativePlanAgent` plan mutation** (iterative-plan-agent.ts:336,465): `plan` is reassigned across iterations. Between `assessNarrativeContinuity(plan)` and `aggregateAssessment` there's no atomic snapshot — correct today because single-threaded, but the `Promise.allSettled` in agent-framework could share this pattern and race.
3. **`jobs.set` vs `trimJobHistory`** (ui-server.ts:796-797, 1066-1068, 240): the batch endpoint calls `jobs.set` in a loop then triggers `runBatchSequentially` asynchronously. `trimJobHistory` only runs after job completion — a flurry of 10 batched jobs will bypass the cap until they complete.
4. **Shared `regeneration` writes** (producer.ts:665): parallel `regenerateDraftSceneAssets` calls mutate `result.draft.manifest.assets` and `result.draft.plan.scenes` concurrently (see producer.ts:611-619). `Promise.allSettled` of N sibling scene regens is a race over shared state.
5. **`ASSET_CONCURRENCY` scope mismatch**: assets.ts:684 defaults to 6 internally, producer.ts:662 regen batch uses 3. Real total in-flight concurrent requests can be 6+3 = 9 on Ark/OpenAI endpoints.

---

## Section 4 — ROI-Ranked Refactor Plan

Ranked by **ROI label** (effort × impact) with sequencing notes.

### 4.1 Centralize env-var configuration (S × High, blocks nothing)

**What**: Create `src/lib/config.ts` exporting a frozen object:

```ts
export const CONFIG = {
  httpTimeoutMs: Number(process.env.VIDEO_HTTP_TIMEOUT_MS ?? "180000"),
  assetConcurrency: Number(process.env.ASSET_CONCURRENCY ?? "3"),
  volcVideoSceneLimit: Number(process.env.VOLC_VIDEO_SCENE_LIMIT ?? "2"),
  arkBaseUrl: (process.env.ARK_BASE_URL ?? "https://ark.cn-beijing.volces.com/api/v3").replace(/\/$/, ""),
  // ...
};
```

Replace `process.env` reads at the 21 sites listed in Section 2.2 with `CONFIG.*`. **Parallelizable** with every other refactor.

### 4.2 Extract `requestJson` + LLM client interface (S × High, prerequisite for 4.11)

**What**: Move `requestJson`, `consumeArkSseStream`, `extractJsonObject`, `fixTrailingCommas` from `src/lib/openai.ts` to `src/lib/llm-client.ts` with no upstream imports. Eliminates the dynamic `await import("./openai")` circular workarounds in `hook-variants.ts:438`, `autonomous-resolver.ts:68`. **Critical path** for anyone adding a new agent that needs LLM access.

### 4.3 Delete dead modules `llm-cache.ts` + `pipeline-checkpoint.ts` (S × Med, no dependencies)

**What**: Run `rg -l "from .*(llm-cache|pipeline-checkpoint)"` → no matches → `git rm`. Update `CLAUDE.md` "Environment & API Quirks" to retire the LLM Cache section. **Parallelizable**.

### 4.4 Wire `CTA_STRATEGIES` into `runIterativePlanAgent` (M × High, sequences after 4.2)

**What**: At `iterative-plan-agent.ts:~305` (next to the hook-variant clause), add:

```ts
const ctaStrategyId = pickCtaStrategy(idea, contentPresetId ?? "", undefined);
const ctaPromptClause = `\n\n${renderCtaPromptClause(ctaStrategyId, idea)}`;
```

Append to `enrichedIdea`. Attach to scene[-1] lineage with the same `attachHookStyleToScene0` pattern (rename generalized helper to `attachSceneLineage(scene, field, value)`). Closes issue 2.17. **Depends on 4.2** if the new lineage helper moves files.

### 4.5 Replace TraceWriter rewrite pattern with JSONL append (S × High, parallelizable)

**What**: Rewrite `src/lib/trace.ts` to append one JSON-line per log event (mirror `generation-logger.ts` pattern). Also emit an `out/traces/<stem>.meta.json` with run summary on close. Eliminates O(n²) write cost from 2.4. **Parallelizable**.

### 4.6 Fold `trace.ts` into `generation-logger.ts` (M × Med, sequences after 4.5)

**What**: TraceWriter and RunLogger are twin abstractions. Make `TraceWriter` a thin adapter around `RunLogger` so every `.log()` also emits a structured telemetry event. Add `createTraceWriter` call inside `src/scripts/ui-server.ts:runJob` that also attaches the runId and passes it into `produceVideo`. Closes issue 2.5. **Depends on 4.5**.

### 4.7 Delete legacy `generateVideoPlan` + `reviewVideoPlan` + `PLAN_REVIEW_SCHEMA` (M × High, parallelizable with 4.4)

**What**: Verify with `rg generateVideoPlan src/` that nothing outside openai.ts imports it, then delete lines `src/lib/openai.ts:698-798`, `664-696`, `207-233`. Drops ~150 LOC. Closes 2.6. **Parallelizable** with 4.4 (both touch different parts of iterative flow).

### 4.8 Unify duration estimators (S × Med, parallelizable)

**What**: Route `planning-harness.ts:80-96 estimateReadableSeconds`, `planning-harness.ts:175` density check, `consistency.ts:255`, and `assets.ts:438-463` pace logic through `src/lib/duration-estimator.ts`. Harmonize density threshold to a single `MAX_CHARS_PER_SEC` constant. Closes 2.8. Extract shared `SceneRole` type into `voiceover-limits.ts` (canonical) — closes 2.9. **Parallelizable**.

### 4.9 Extract `enrichPlanWithDefaults(plan, ctx)` from producer.ts (S × Med, sequences before 4.10)

**What**: Lift the identical 34-line block at `src/lib/producer.ts:340-373` and `src/lib/producer.ts:996-1034` into one function that both call paths invoke. Closes 2.20 and makes 4.10 safe.

### 4.10 Delete legacy `prepareVideoDraft`, keep only V2 (M × High, sequences after 4.9)

**What**: Once 4.9 has eliminated the duplicated enrichment, `prepareVideoDraft` is 500 lines of mostly-redundant sequential code — every dependency runs through `AgentOrchestrator` in V2 anyway. Delete; drop the `USE_LEGACY_PIPELINE` env flag from `src/lib/producer.ts:1064`. Closes 2.7. **Critical path** — blocks further V2 simplification.

### 4.11 Split `src/lib/assets.ts` into four files (M × Med, sequences after 4.2)

**What**: As described in 2.11. Target files each under 250 lines with single responsibility. **Depends on 4.2** because `image-providers.ts` should use the unified llm-client pattern. **Parallelizable** with 4.10.

### 4.12 Add Zod refinements to `subtitleSegments` (S × Med, parallelizable)

**What**: Add at `src/schema.ts:89`:

```ts
.refine((seg) => seg.endMs > seg.startMs, "endMs must exceed startMs")
```

and at the array level:

```ts
.refine((arr) => arr.every((s, i, a) => i === 0 || s.startMs >= a[i-1].startMs), "segments must be ordered")
```

Closes 2.15. **Parallelizable**.

---

## Section 5 — Non-refactor Wins

### Test gaps worth filling (top 5)

| Module | Specific function | Why |
|---|---|---|
| `src/lib/openai.ts` | `consumeArkSseStream` (lines 433-468) | SSE parsing is the 2026-04 regression surface; no test coverage. |
| `src/lib/consistency.ts` | `assessSceneConsistency` (lines 164-276) | Core quality-gate scoring; silent regressions will affect every video. |
| `src/lib/planning-harness.ts` | `assessVideoPlan` (lines 141-207) | 11 distinct issue checks, zero test coverage. |
| `src/lib/duration-estimator.ts` | `estimateSpeechDuration`, `checkPacingFit` | Core timing math feeding asset merge logic; zero tests. |
| `src/lib/tts-engine.ts` | `synthesizeSpeechWithFallback` (lines 245-274) | Silent-failure surface from issue 2.12; test with mocked engine failures. |

Adding these 5 suites would lift test coverage meaningfully (currently 8 test files for 80+ modules ≈ <10%).

### Docs gaps

| Doc | Content |
|---|---|
| `docs/pipeline.md` | High-level walk of plan → assets → render → post-render (cover/description), linking each step to the relevant module. |
| `docs/env-vars.md` | Complete list of env vars (21+ today) with valid ranges and default. Currently scattered in CLAUDE.md and module doc-comments. |
| `docs/agent-framework.md` | How to add a new agent, dependency rules, shouldRun semantics, state-merge contract. |
| `docs/lineage-schema.md` | What each `generationLineage` field means and which entry point populates it (currently inconsistent — issue 2.16). |
| `docs/testing-strategy.md` | Vitest config, fixture plans, which modules need what kind of coverage. |

### Observability gaps

Pipeline steps currently **without** a structured telemetry event (not trace, which is semi-structured):

- UI-initiated runs (none emit `createRunLogger` events — see 2.5).
- `renderPlanToVideo` — no per-render telemetry.
- `composeCoverImage` + `generateVideoDescription` — no telemetry.
- `assessGeneratedAssets` (opt-in quality gate) — no telemetry.
- Seedance fallbacks (assets.ts:614-620) — no event counting fallback rate.
- TTS fallback cascades (tts-engine.ts:258-270) — no counting which engine eventually succeeded.
- `enrichVoiceovers` success/failure (iterative-plan-agent.ts:503-521) — only TraceWriter, not structured.

### Tool / infrastructure wins

1. **Golden-plan fixtures**: check in 5 canonical `plan.json` files (one per content preset) in `src/lib/__tests__/fixtures/`. Lets duration/consistency/hook tests snapshot against real structure without running LLMs.
2. **Benchmark harness**: a `src/scripts/bench-pipeline.ts` that runs `produceVideo` against a fixture idea with fake LLM/TTS/image mocks, emitting wall-clock per-step. Would let 4.5/4.10 be measured instead of asserted.
3. **CI enforcement of file size**: add a `vitest` test or pre-commit hook that fails when any `src/lib/*.ts` > 800 lines. Catches regressions of 2.11.
4. **Unused export detector**: `ts-prune` or `knip` run against `src/` — would have caught dead modules (2.3) + unused exports (2.6, `generateVideoPlan`).
5. **SBOM / dep audit**: `package.json` has zero lock audit hooks; add `npm audit` to CI.

---

## Section 6 — What NOT to Refactor

1. **`src/lib/agent-framework/`**. The Kahn's-algorithm orchestrator (orchestrator.ts), adapter pattern, and registry split are well-designed, already power the V2 default path, and adding/removing agents is clean. Leave alone — this is the target architecture; legacy producer should converge toward it (issue 2.7 / refactor 4.10) not the other way around.

2. **`src/lib/preset-resolver.ts` + `src/lib/preset-ids.ts`**. Together they solve the "stable IDs for lineage" problem well. 26 lines each, zero dependencies, generic enough to reuse. `preset-ids.ts` is the right aggregation point and the `normalize*` validators are used correctly. Only tweak needed is 2.10 (have voice-presets use createPresetResolver).

3. **`src/lib/hook-variants.ts` scoring + CTA strategy catalogs**. The Phase-1-attributed heuristics in `scoreHook` (scoreHook lines 109-184) and `CTA_STRATEGIES` registry (cta-strategies.ts:33-114) are data-grounded, deterministic, and well-tested (`cta-strategies.test.ts` covers anti-pattern detection). The catalogs are stable enough that they should be versioned and attributed, not refactored.

---

## Summary — Three most-impactful refactors

1. **Delete legacy `prepareVideoDraft` (producer.ts:233-551) and the `USE_LEGACY_PIPELINE` switch** — ROI **M × High**. Reason: 500+ lines of duplicated orchestration drift with V2 as a silent env-gated fallback; consolidating onto the agent framework halves the pipeline maintenance surface. (Refactor 4.9 → 4.10.)

2. **Wire `CTA_STRATEGIES` into `runIterativePlanAgent`'s default prompt** — ROI **M × High**. Reason: Phase 1 flagged share-rate as the #1 broken lever; the strategy registry exists and is tested, but the default generation path skips it entirely (issue 2.17), so the fix is still gated behind manual voiceover-rewrite. (Refactor 4.4.)

3. **Centralize env-var config and normalize duplicated defaults** — ROI **S × High**. Reason: three env vars (`VIDEO_HTTP_TIMEOUT_MS`, `ASSET_CONCURRENCY`, `VOLC_VIDEO_SCENE_LIMIT`) have materially different defaults in different files, and `ARK_BASE_URL` is duplicated across 8+ sites — any upstream change is an 8-file edit with latent correctness risk. One frozen `CONFIG` object eliminates the whole class. (Refactor 4.1.)
