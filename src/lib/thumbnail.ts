import {mkdir} from "node:fs/promises";
import path from "node:path";
import {spawnSync} from "node:child_process";

/**
 * Extract a thumbnail frame from the rendered video and overlay title text.
 * Optimized for Douyin/WeChat Channels click-through: large title, gradient overlay,
 * face-safe text placement (lower third).
 */
export const generateThumbnail = async ({
  videoPath,
  outputPath,
  title,
  timestampSeconds = 3.8,
  width = 1080,
  height = 1920
}: {
  videoPath: string;
  outputPath: string;
  title: string;
  timestampSeconds?: number;
  width?: number;
  height?: number;
}): Promise<string> => {
  await mkdir(path.dirname(outputPath), {recursive: true});

  // Escape title for ffmpeg drawtext filter
  const safeTitle = title
    .replace(/'/g, "\u2019")
    .replace(/:/g, "\\:")
    .replace(/\\/g, "\\\\");

  // Font size scaled to output dimensions
  const fontSize = Math.round(height > width ? height * 0.042 : width * 0.035);
  const boxPad = Math.round(fontSize * 0.4);

  // Complex filtergraph:
  // 1. Extract frame at timestamp
  // 2. Scale to target dimensions
  // 3. Apply gradient overlay at bottom for text legibility
  // 4. Draw title text in lower-third zone
  const filterGraph = [
    `scale=${width}:${height}:force_original_aspect_ratio=increase`,
    `crop=${width}:${height}`,
    // Dark gradient at bottom 40% for text readability
    `drawbox=x=0:y=ih*0.6:w=iw:h=ih*0.4:color=black@0.55:t=fill`,
    // Title text — centered in lower third with text shadow
    `drawtext=text='${safeTitle}':fontsize=${fontSize}:fontcolor=white:` +
      `x=(w-text_w)/2:y=h*0.72:` +
      `borderw=3:bordercolor=black@0.7:` +
      `font=Noto Sans SC`,
    // Warm color grade overlay
    `colorbalance=rs=0.05:gs=0.02:bs=-0.03`
  ].join(",");

  const result = spawnSync("ffmpeg", [
    "-y",
    "-ss", String(timestampSeconds),
    "-i", videoPath,
    "-vframes", "1",
    "-vf", filterGraph,
    "-q:v", "2",
    outputPath
  ], {
    stdio: "pipe",
    encoding: "utf8"
  });

  if (result.status !== 0) {
    // Non-fatal: thumbnail generation failure shouldn't block the pipeline
    console.warn(`Thumbnail generation failed: ${result.stderr?.slice(0, 200)}`);
    return "";
  }

  return outputPath;
};

