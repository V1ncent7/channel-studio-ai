import {mkdir, writeFile} from "node:fs/promises";
import path from "node:path";
import {spawn} from "node:child_process";
import type {TraceWriter} from "./trace";
import {getTotalFrames} from "./video-plan";
import {generateThumbnail} from "./thumbnail";
import type {RenderFormat, VideoPlan} from "../types";

const runCommand = (
  command: string,
  args: string[],
  options: {cwd: string}
): Promise<number> => {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      stdio: "inherit"
    });
    child.on("error", reject);
    child.on("close", (code) => resolve(code ?? 1));
  });
};

export const renderPlanToVideo = async (
  plan: VideoPlan,
  format: RenderFormat,
  outputPathArg?: string,
  trace?: TraceWriter
): Promise<string> => {
  const outputPath = path.resolve(outputPathArg ?? path.join("out", "video.mp4"));
  await mkdir(path.dirname(outputPath), {recursive: true});

  const serializedPlanPath = path.resolve("out", "last-plan.json");
  await writeFile(serializedPlanPath, `${JSON.stringify(plan, null, 2)}\n`, "utf8");

  const durationInFrames = getTotalFrames(plan);
  await trace?.log("render.start", "Starting Remotion render.", {
    outputPath,
    fps: plan.fps,
    durationInFrames
  });

  const exitCode = await runCommand(
    "npx",
    [
      "remotion",
      "render",
      "src/index.ts",
      "Video",
      outputPath,
      "--props",
      serializedPlanPath,
      "--fps",
      String(plan.fps),
      "--duration",
      String(durationInFrames),
      "--codec",
      "h264",
      "--crf",
      "22",
      "--x264-preset",
      "medium",
      "--audio-codec",
      "aac",
      "--audio-bitrate",
      "320k",
      "--pixel-format",
      "yuv420p"
    ],
    {
      cwd: path.resolve(".")
    }
  );

  if (exitCode !== 0) {
    throw new Error(`Remotion render failed with exit code ${exitCode}.`);
  }

  await trace?.log("render.complete", "Remotion render completed.", {outputPath});

  const thumbnailPath = outputPath.replace(/\.mp4$/i, "-thumb.jpg");
  const thumbResult = await generateThumbnail({
    videoPath: outputPath,
    outputPath: thumbnailPath,
    title: plan.title,
    timestampSeconds: 3.8,
    width: 1080,
    height: 1920
  });
  if (thumbResult) {
    await trace?.log("render.thumbnail", "Thumbnail generated.", {thumbnailPath});
  }

  return outputPath;
};
