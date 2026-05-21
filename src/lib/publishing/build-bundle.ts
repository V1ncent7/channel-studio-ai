/**
 * Build a publishable bundle from a rendered DraftVideoResult.
 *
 * Extracted from produce.ts so the UI's runRenderJob path can produce the
 * same `out/publish/<runId>/manifest.json + video.mp4 + cover.png + ...`
 * shape that CLI produces. Before this extraction, UI jobs stopped at
 * `renderVideoDraft` and never created a real bundle — which is why every
 * Kanban entry's "ready" state pointed at a garbage bundleDir.
 */
import {copyFile, mkdir, writeFile} from "node:fs/promises";
import {existsSync} from "node:fs";
import path from "node:path";
import type {DraftVideoResult} from "../producer";
import {buildPublishManifest} from "./manifest-builder";
import {validateBundle} from "./bundle-validator";
import {splitTitle} from "./title-splitter";

export interface BuildBundleInput {
  result: DraftVideoResult;
  runId: string;
  /** Original topic text — shown in README. */
  idea: string;
  /** Optional telemetry JSONL path to embed as reference. */
  telemetryPath?: string;
}

export interface BuildBundleOutput {
  bundleDir: string;
  manifestPath: string;
  bundlePaths: Record<string, string>;
}

export const buildPublishBundle = async (input: BuildBundleInput): Promise<BuildBundleOutput> => {
  const {result, runId, idea, telemetryPath} = input;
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
  await safeCopy(result.coverImagePath, "cover.png");

  const altPaths = result.coverAlternatePaths ?? [];
  for (let i = 0; i < altPaths.length; i++) {
    await safeCopy(altPaths[i], `cover-alt-${i + 1}.png`);
  }

  const thumbnailCandidate = result.videoPath?.replace(/\.mp4$/i, "-thumb.jpg");
  await safeCopy(thumbnailCandidate, "thumbnail.jpg");
  if (telemetryPath) await safeCopy(telemetryPath, "telemetry.jsonl");

  if (result.description) {
    const descPath = path.join(bundleDir, "description.txt");
    await writeFile(descPath, `${result.description}\n`, "utf8");
    bundlePaths["description.txt"] = descPath;
  }

  const bundleSplitTitle = result.splitTitle ?? splitTitle(result.draft.plan.title);
  const primaryCover = result.coverScoring?.primary ?? null;
  const alternateCovers = result.coverScoring?.alternates ?? [];

  const validation = validateBundle({
    videoPath: bundlePaths["video.mp4"],
    thumbnailPath: bundlePaths["thumbnail.jpg"],
    primaryCover:
      primaryCover && bundlePaths["cover.png"]
        ? {...primaryCover, path: bundlePaths["cover.png"]}
        : null,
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
    primaryCover:
      primaryCover && bundlePaths["cover.png"]
        ? {...primaryCover, path: bundlePaths["cover.png"]}
        : null,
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

  // Simple title files for manual copy-paste into WeChat backend
  await writeFile(path.join(bundleDir, "displayTitle.txt"), `${bundleSplitTitle.displayTitle}\n`, "utf8");
  await writeFile(path.join(bundleDir, "fullTitle.txt"), `${bundleSplitTitle.fullTitle}\n`, "utf8");
  if (bundleSplitTitle.hashtags.length > 0) {
    await writeFile(path.join(bundleDir, "hashtags.txt"), `${bundleSplitTitle.hashtags.join(" ")}\n`, "utf8");
    bundlePaths["hashtags.txt"] = path.join(bundleDir, "hashtags.txt");
  }
  bundlePaths["displayTitle.txt"] = path.join(bundleDir, "displayTitle.txt");
  bundlePaths["fullTitle.txt"] = path.join(bundleDir, "fullTitle.txt");

  // Short README for manual uploaders
  const readme = [
    `# 视频发布包 — ${idea}`,
    "",
    `**runId**: \`${runId}\``,
    `**生成时间**: ${new Date().toLocaleString("zh-CN")}`,
    "",
    "## 上传步骤",
    "1. video.mp4 上传到视频号后台",
    "2. cover.png 作为自定义封面",
    "3. displayTitle.txt 复制到信息流前 15 字位",
    "4. fullTitle.txt 复制到发布页标题字段",
    "5. hashtags.txt 内容粘贴到标签栏",
    "",
    "## 标题与钩子",
    `- 完整标题: ${result.draft.plan.title}`,
    `- 开场钩子: ${result.draft.plan.hook}`,
    "",
  ].join("\n");
  const readmePath = path.join(bundleDir, "README.md");
  await writeFile(readmePath, readme, "utf8");
  bundlePaths["README.md"] = readmePath;

  return {bundleDir, manifestPath, bundlePaths};
};
