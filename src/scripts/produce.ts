import "../lib/env";
import {copyFile, mkdir, writeFile} from "node:fs/promises";
import {existsSync} from "node:fs";
import path from "node:path";
import {getArgValue, getPlainTextArg} from "../lib/args";
import {produceVideo} from "../lib/producer";
import {createRunLogger, newRunId} from "../lib/generation-logger";
import {validateBundle, renderValidationSummary} from "../lib/publishing/bundle-validator";
import {buildPublishManifest} from "../lib/publishing/manifest-builder";
import {splitTitle} from "../lib/publishing/title-splitter";
import {
  normalizeContentPresetId,
  normalizePresenterPresetId,
  normalizeTopicTemplateId,
  normalizeVisualStyleId,
  normalizeVoicePresetId,
  PROMPT_VERSIONS
} from "../lib/preset-ids";
import type {GenerationLineage} from "../schema";
import type {RenderFormat, VisualStyle} from "../types";

// Eagerly register every Channel Studio domain so CLI lookups by --domain id
// resolve without each entry point having to import the bootstrap manually.
await import("../domains/bootstrap");
const {resolveDomainProfile, hasDomain, listDomains} = await import("../domains");

const args = process.argv.slice(2);
const format = (getArgValue(args, "--format") ?? "portrait") as RenderFormat;
const outputArg = getArgValue(args, "--output");
const visualStyle = (getArgValue(args, "--style") ?? "realistic") as VisualStyle;
const domainId = getArgValue(args, "--domain") ?? "senior-life";
const plainIdea = getPlainTextArg(args, [
  "--format", "--output", "--video-scenes", "--style", "--domain"
]);
const disableAssets = args.includes("--no-assets");
const enableVideo = args.includes("--with-seedance");
const videoSceneLimit = Number(getArgValue(args, "--video-scenes") ?? "2");

if (!plainIdea) {
  console.error(
    "Usage: npm run produce -- <idea> [--domain senior-life|family-cooking|retirement-life|mobile-tutor|anti-scam] [--format portrait] [--output out/video.mp4] [--style realistic|ink-painting]"
  );
  process.exit(1);
}

if (!hasDomain(domainId)) {
  const available = listDomains().map((d) => d.id).join(", ");
  console.error(
    `[channel-studio] Unknown domain "${domainId}". Available: ${available}`
  );
  process.exit(1);
}

const activeDomain = resolveDomainProfile(domainId);
console.log(`[channel-studio] domain=${activeDomain.id} (${activeDomain.label})`);

const runId = newRunId();
const log = createRunLogger(runId);
const startMs = Date.now();

log.event({
  step: "topic.resolved",
  status: "completed",
  input: {idea: plainIdea, format, visualStyle, enableVideo, disableAssets}
});

let failed = 0;
try {
  const result = await log.timed(
    "pipeline.produce",
    {format, visualStyle},
    () =>
      produceVideo({
        idea: plainIdea,
        format,
        outputPath: outputArg,
        visualStyle,
        disableAssets,
        enableVideo,
        videoSceneLimit,
        domainId: activeDomain.id,
        onProgress: (message) => {
          // Forward producer progress messages into telemetry so each
          // major step (plan/assets/render) gets a marker event.
          log.event({
            step: "producer.progress",
            status: "started",
            meta: {message}
          });
          console.log(message);
        }
      })
  );

  // Attach lineage to the finalized plan.json so it cross-references telemetry.
  const lineage: GenerationLineage = {
    runId,
    contentPresetId: normalizeContentPresetId(process.env.CONTENT_PRESET_ID),
    topicTemplateId: normalizeTopicTemplateId(process.env.TOPIC_TEMPLATE_ID),
    presenterPresetId: normalizePresenterPresetId(process.env.PRESENTER_PRESET_ID),
    voicePresetId: normalizeVoicePresetId(process.env.VOICE_PRESET_ID),
    visualStyleId: normalizeVisualStyleId(visualStyle),
    modelUsed: {
      planLLM:
        process.env.VIDEO_SCRIPT_PROVIDER === "openai"
          ? (process.env.OPENAI_MODEL ?? "gpt-5-mini")
          : (process.env.ARK_MODEL ?? "doubao-seed-2-0-pro-260215"),
      imageModel: process.env.VIDEO_IMAGE_MODEL,
      ttsEngine: process.env.VIDEO_TTS_ENGINE
    },
    promptVersions: {
      "plan.system": PROMPT_VERSIONS["plan.system"],
      "plan.user": PROMPT_VERSIONS["plan.user"],
      "visual.director": PROMPT_VERSIONS["visual.director"],
      "motion.brief": PROMPT_VERSIONS["motion.brief"]
    },
    generatedAt: new Date().toISOString()
  };

  result.draft.plan.generationLineage = lineage;
  await writeFile(result.planPath, `${JSON.stringify(result.draft.plan, null, 2)}\n`, "utf8");
  if (result.enrichedPlanPath) {
    await writeFile(result.enrichedPlanPath, `${JSON.stringify(result.draft.plan, null, 2)}\n`, "utf8");
  }

  // ── Publishable bundle ──────────────────────────────────────
  // Copy every artifact required to post the video to WeChat Video Channels
  // into a single runId-scoped folder. The /out root is a working scratch
  // area with historical noise; the bundle folder is what the user (or an
  // automated uploader) should actually hand off to the platform.
  const bundleDir = path.resolve("out", "publish", runId);
  await mkdir(bundleDir, {recursive: true});
  const bundlePaths: Record<string, string> = {};
  const safeCopy = async (src: string | undefined, destName: string): Promise<void> => {
    if (!src || !existsSync(src)) return;
    const dest = path.join(bundleDir, destName);
    await copyFile(src, dest);
    bundlePaths[destName] = dest;
  };
  await safeCopy(result.planPath, "plan.json");
  await safeCopy(result.videoPath, "video.mp4");
  await safeCopy(result.manifestPath, "assets-manifest.json");
  const coverCandidate = result.coverImagePath;
  await safeCopy(coverCandidate, "cover.png");
  // Alternate covers for A/B or fallback upload — named cover-alt-1, cover-alt-2.
  const altPaths = result.coverAlternatePaths ?? [];
  for (let i = 0; i < altPaths.length; i++) {
    await safeCopy(altPaths[i], `cover-alt-${i + 1}.png`);
  }
  // Thumbnail is derived from videoPath by render.ts (<video>-thumb.jpg).
  const thumbnailCandidate = result.videoPath?.replace(/\.mp4$/i, "-thumb.jpg");
  await safeCopy(thumbnailCandidate, "thumbnail.jpg");
  await safeCopy(log.filePath, "telemetry.jsonl");

  if (result.description) {
    const descPath = path.join(bundleDir, "description.txt");
    await writeFile(descPath, `${result.description}\n`, "utf8");
    bundlePaths["description.txt"] = descPath;
  }

  // ── Publish manifest + title split + validation ──────────────
  const bundleSplitTitle = result.splitTitle ?? splitTitle(result.draft.plan.title);
  const primaryCover = result.coverScoring?.primary ?? null;
  const alternateCovers = result.coverScoring?.alternates ?? [];
  const validation = validateBundle({
    videoPath: bundlePaths["video.mp4"],
    thumbnailPath: bundlePaths["thumbnail.jpg"],
    primaryCover: primaryCover && bundlePaths["cover.png"] ? {...primaryCover, path: bundlePaths["cover.png"]} : null,
    alternateCovers: alternateCovers.map((c, i) => ({
      ...c,
      path: bundlePaths[`cover-alt-${i + 1}.png`] ?? c.path,
    })),
    coverScore: result.coverScoring ?? null,
    splitTitle: bundleSplitTitle,
    description: result.description,
  });

  const manifest = buildPublishManifest({
    runId,
    bundleDir,
    plan: result.draft.plan,
    videoPath: bundlePaths["video.mp4"],
    thumbnailPath: bundlePaths["thumbnail.jpg"],
    primaryCover: primaryCover && bundlePaths["cover.png"] ? {...primaryCover, path: bundlePaths["cover.png"]} : null,
    alternateCovers: alternateCovers.map((c, i) => ({
      ...c,
      path: bundlePaths[`cover-alt-${i + 1}.png`] ?? c.path,
    })),
    coverScore: result.coverScoring ?? null,
    splitTitle: bundleSplitTitle,
    description: result.description ?? "",
    validation,
  });

  const manifestPath = path.join(bundleDir, "manifest.json");
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  bundlePaths["manifest.json"] = manifestPath;

  // Title files — displayTitle.txt is what you paste in the feed-exposure
  // 15-char slot; fullTitle.txt is the full post body; hashtags.txt is the
  // tag list. Kept as separate files for easy copy-paste during upload.
  await writeFile(path.join(bundleDir, "displayTitle.txt"), `${bundleSplitTitle.displayTitle}\n`, "utf8");
  await writeFile(path.join(bundleDir, "fullTitle.txt"), `${bundleSplitTitle.fullTitle}\n`, "utf8");
  if (bundleSplitTitle.hashtags.length > 0) {
    await writeFile(path.join(bundleDir, "hashtags.txt"), `${bundleSplitTitle.hashtags.join(" ")}\n`, "utf8");
    bundlePaths["hashtags.txt"] = path.join(bundleDir, "hashtags.txt");
  }
  bundlePaths["displayTitle.txt"] = path.join(bundleDir, "displayTitle.txt");
  bundlePaths["fullTitle.txt"] = path.join(bundleDir, "fullTitle.txt");

  // README so a non-technical uploader knows exactly what goes where.
  const readme = [
    `# 视频发布包 — ${plainIdea}`,
    "",
    `**生成时间**：${new Date().toLocaleString("zh-CN")}`,
    `**runId**：\`${runId}\`（可在 telemetry.jsonl 与 plan.json 的 generationLineage 里对照）`,
    `**格式**：${format} (${visualStyle})`,
    "",
    "## 上传到视频号后台",
    "",
    bundlePaths["video.mp4"] ? "- `video.mp4` — 主视频，直接上传。" : "- ⚠️ video.mp4 未生成（可能跳过了素材或渲染阶段）。",
    bundlePaths["cover.png"] ? "- `cover.png` — 主封面（视觉评分最高），直接用作自定义封面。" : "- ⚠️ cover.png 未生成。",
    bundlePaths["cover-alt-1.png"] ? "- `cover-alt-*.png` — 备用封面（A/B 测试或首选封面被拒时用）。" : "",
    bundlePaths["displayTitle.txt"] ? "- `displayTitle.txt` — 信息流前 15 字显示用（真正的点击钩子）。" : "",
    bundlePaths["fullTitle.txt"] ? "- `fullTitle.txt` — 发布页完整标题（已剥离 hashtags）。" : "",
    bundlePaths["hashtags.txt"] ? "- `hashtags.txt` — 话题标签，发布时粘贴到 tag 栏。" : "",
    bundlePaths["description.txt"] ? "- `description.txt` — 简介文案（60–100 字，已按话题 + 钩子 + CTA 结构生成）。" : "- ⚠️ description.txt 未生成。",
    bundlePaths["manifest.json"] ? "- `manifest.json` — 机器可读发布清单（Task 3 自动投放入口）。" : "",
    bundlePaths["thumbnail.jpg"] ? "- `thumbnail.jpg` — 视频缩略图备份，一般不用上传（视频号会自己抽帧），仅供存档。" : "",
    "",
    "## 归档 / 追溯",
    "",
    bundlePaths["plan.json"] ? "- `plan.json` — 完整剧本 + 场景结构 + generationLineage（hook 变体 / CTA 策略 / 角色 archetype 全部可追溯）。" : "",
    bundlePaths["assets-manifest.json"] ? "- `assets-manifest.json` — 图片 / 音频 / 视频素材清单与路径。" : "",
    bundlePaths["telemetry.jsonl"] ? "- `telemetry.jsonl` — 本次生成的事件时间线（plan.generating → cta-strategy → run.completed），便于后续归因分析。" : "",
    "",
    "## 快速预览",
    "",
    `- 标题：${result.draft.plan.title}`,
    `- Hook：${result.draft.plan.hook}`,
    `- CTA：${result.draft.plan.scenes[result.draft.plan.scenes.length - 1]?.voiceover ?? ""}`,
    `- 场景数：${result.draft.plan.scenes.length}`,
    ""
  ].filter((line) => line !== "").join("\n");
  const readmePath = path.join(bundleDir, "README.md");
  await writeFile(readmePath, readme, "utf8");
  bundlePaths["README.md"] = readmePath;

  console.log(`\n✅ 发布包已就绪：${bundleDir}`);
  Object.entries(bundlePaths).forEach(([name, p]) => {
    console.log(`  ${name.padEnd(22)} ${p}`);
  });

  console.log(`\n${renderValidationSummary(validation)}\n`);

  console.log(`\n原始生成产物:`);
  console.log(`  Plan: ${result.planPath}`);
  if (result.manifestPath) {
    console.log(`  Assets: ${result.manifestPath}`);
  }
  if (result.enrichedPlanPath) {
    console.log(`  Enriched plan: ${result.enrichedPlanPath}`);
  }
  console.log(`  Trace: ${result.tracePath}`);
  console.log(`  Video: ${result.videoPath}`);
  console.log(`  Telemetry: ${log.filePath}`);
} catch (err) {
  failed = 1;
  throw err;
} finally {
  log.finalize({
    totalSteps: 2,
    totalLatencyMs: Date.now() - startMs,
    failed
  });
}
