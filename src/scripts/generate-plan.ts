import "../lib/env";
import {mkdir, writeFile} from "node:fs/promises";
import path from "node:path";
import {generateVideoPlan} from "../lib/openai";
import {createRunLogger, newRunId} from "../lib/generation-logger";
import {
  normalizeContentPresetId,
  normalizeTopicTemplateId,
  normalizeVisualStyleId,
  PROMPT_VERSIONS
} from "../lib/preset-ids";
import {pickHookVariant, type HookVariantId} from "../lib/hook-variants";
import {enrichVoiceovers} from "../lib/voiceover-rewriter";
import type {GenerationLineage, SceneLineage} from "../schema";

const args = process.argv.slice(2);
const idea = args.filter((arg) => !arg.startsWith("--")).join(" ").trim();

if (!idea) {
  console.error("Usage: npm run plan -- <your idea>");
  process.exit(1);
}

const outputIndex = args.findIndex((arg) => arg === "--output");
const outputPath =
  outputIndex >= 0 && args[outputIndex + 1]
    ? path.resolve(args[outputIndex + 1])
    : path.resolve("out", "video-plan.json");

const runId = newRunId();
const log = createRunLogger(runId);

// Deterministic hook-variant pick for lineage stamping. Picking up-front (before
// plan LLM call) means the runId, topic, and variant are all reproducible from
// telemetry alone — a future harness can re-run with a forced variant ID.
const contentPresetId = normalizeContentPresetId(process.env.CONTENT_PRESET_ID);
const hookVariantId: HookVariantId = pickHookVariant(idea, contentPresetId ?? "");

log.event({
  step: "topic.resolved",
  status: "completed",
  input: {idea},
  meta: {hookVariantId, contentPresetId}
});

await mkdir(path.dirname(outputPath), {recursive: true});
let plan = await log.timed("plan.generating", {idea}, () => generateVideoPlan(idea));

log.event({
  step: "plan.completed",
  status: "completed",
  output: {title: plan.title, sceneCount: plan.scenes.length}
});

// Share-Value Agent CTA rewrite. Text-only — no TTS, no file writes. Runs its
// own Ark call; treat failure as non-fatal so lineage still gets stamped.
try {
  await import("../domains/bootstrap");
  const {resolveDomainProfile: resolveDomainForEnrich} = await import("../domains");
  const enrichDomain = resolveDomainForEnrich(process.env.DOMAIN_ID);
  plan = await log.timed(
    "voiceover.enriching",
    {contentPreset: contentPresetId, domain: enrichDomain.id},
    () => enrichVoiceovers(plan, idea, undefined, {contentPreset: contentPresetId ?? "", domain: enrichDomain})
  );
} catch (err) {
  log.event({
    step: "voiceover.enriching",
    status: "failed",
    error: err instanceof Error ? err.message : String(err)
  });
}

// Hook Agent lineage stamp: attach hookStyle to scene[0].sceneLineage.
// enrichVoiceovers may have already tagged scene[-1].sceneLineage.ctaStyle;
// merge rather than overwrite.
if (plan.scenes.length > 0) {
  const firstScene = plan.scenes[0];
  const existingLineage =
    (firstScene.sceneLineage as SceneLineage | undefined) ?? {};
  plan.scenes[0] = {
    ...firstScene,
    sceneLineage: {...existingLineage, hookStyle: hookVariantId, roleHint: "hook"}
  };
}

for (let i = 0; i < plan.scenes.length; i++) {
  const scene = plan.scenes[i];
  log.event({
    step: "plan.scene.generated",
    status: "completed",
    meta: {
      sceneIndex: i,
      sceneId: scene.id,
      durationInSeconds: scene.durationInSeconds,
      voiceoverLength: scene.voiceover.length,
      hookStyle: scene.sceneLineage?.hookStyle,
      ctaStyle: scene.sceneLineage?.ctaStyle
    }
  });
}

// Populate plan-level lineage so the plan.json cross-references its telemetry.
const lineage: GenerationLineage = {
  runId,
  contentPresetId,
  topicTemplateId: normalizeTopicTemplateId(process.env.TOPIC_TEMPLATE_ID),
  visualStyleId: normalizeVisualStyleId(plan.visualStyle),
  hookVariantId,
  modelUsed: {
    planLLM:
      process.env.VIDEO_SCRIPT_PROVIDER === "openai"
        ? (process.env.OPENAI_MODEL ?? "gpt-5-mini")
        : (process.env.ARK_MODEL ?? "doubao-seed-2-0-pro-260215")
  },
  promptVersions: {
    "plan.system": PROMPT_VERSIONS["plan.system"],
    "plan.user": PROMPT_VERSIONS["plan.user"]
  },
  generatedAt: new Date().toISOString()
};

plan.generationLineage = lineage;

await writeFile(outputPath, `${JSON.stringify(plan, null, 2)}\n`, "utf8");

log.finalize({totalSteps: plan.scenes.length + 3, totalLatencyMs: 0, failed: 0});

console.log(`Saved plan to ${outputPath}`);
console.log(`Telemetry: ${log.filePath}`);
