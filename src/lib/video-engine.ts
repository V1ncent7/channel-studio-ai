/**
 * Multi-engine video generation abstraction layer.
 *
 * Supports Volcengine Seedance (primary), Kling (Kuaishou), and MiniMax Video.
 * Engine selection is driven by environment variables and per-scene override.
 */

import {mkdir, readFile, writeFile} from "node:fs/promises";
import path from "node:path";
import {getMediaDurationInSeconds} from "./media";
import type {RenderFormat} from "../types";
import type {TraceWriter} from "./trace";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type VideoEngine = "seedance" | "kling" | "minimax";

export type VideoGenerationResult = {
  videoPath: string;
  durationInSeconds: number;
  engine: VideoEngine;
};

type VideoGenerationOptions = {
  prompt: string;
  referenceImagePath?: string;
  format: RenderFormat;
  outputPath: string;
  engine?: VideoEngine;
  trace?: TraceWriter;
};

// ---------------------------------------------------------------------------
// Engine detection
// ---------------------------------------------------------------------------

const isSeedanceAvailable = (): boolean => {
  return Boolean(process.env.VOLC_CONTENT_API_KEY ?? process.env.ARK_API_KEY);
};

const isKlingAvailable = (): boolean => {
  return Boolean(process.env.KLING_API_KEY);
};

const isMiniMaxVideoAvailable = (): boolean => {
  return Boolean(process.env.MINIMAX_API_KEY && process.env.MINIMAX_GROUP_ID);
};

export const getAvailableVideoEngines = (): VideoEngine[] => {
  const engines: VideoEngine[] = [];
  if (isSeedanceAvailable()) engines.push("seedance");
  if (isKlingAvailable()) engines.push("kling");
  if (isMiniMaxVideoAvailable()) engines.push("minimax");
  return engines;
};

const getPreferredVideoEngine = (): VideoEngine => {
  const explicit = process.env.VIDEO_ENGINE as VideoEngine | undefined;
  if (explicit && getAvailableVideoEngines().includes(explicit)) {
    return explicit;
  }

  if (isSeedanceAvailable()) return "seedance";
  if (isKlingAvailable()) return "kling";
  if (isMiniMaxVideoAvailable()) return "minimax";
  throw new Error("未配置任何视频生成引擎。请在 .env 中设置 Seedance、Kling 或 MiniMax 的 API 密钥。");
};

// ---------------------------------------------------------------------------
// Polling utility
// ---------------------------------------------------------------------------

const sleep = async (ms: number): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, ms));
};

// ---------------------------------------------------------------------------
// Kling (Kuaishou) implementation
// ---------------------------------------------------------------------------

const generateWithKling = async (options: VideoGenerationOptions): Promise<VideoGenerationResult> => {
  const apiKey = process.env.KLING_API_KEY!;
  const baseUrl = process.env.KLING_BASE_URL ?? "https://api.klingai.com/v1";
  await mkdir(path.dirname(options.outputPath), {recursive: true});

  await options.trace?.log("video.request", "Submitting Kling video generation request.", {
    engine: "kling",
    prompt: options.prompt.slice(0, 100),
    format: options.format
  });

  const body: Record<string, unknown> = {
    model_name: process.env.KLING_MODEL ?? "kling-v2",
    prompt: options.prompt,
    aspect_ratio: options.format === "portrait" ? "9:16" : "16:9",
    duration: "5",
    mode: "std"
  };

  if (options.referenceImagePath) {
    const imageBuffer = await readFile(options.referenceImagePath);
    const ext = path.extname(options.referenceImagePath).toLowerCase();
    const mime = ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/png";
    body.image = `data:${mime};base64,${imageBuffer.toString("base64")}`;
  }

  const createResponse = await fetch(`${baseUrl}/videos/image2video`, {
    method: "POST",
    signal: AbortSignal.timeout(60_000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify(body)
  });

  if (!createResponse.ok) {
    const errorText = await createResponse.text();
    throw new Error(`Kling task creation failed (${createResponse.status}): ${errorText}`);
  }

  const created = (await createResponse.json()) as {data?: {task_id?: string}};
  const taskId = created.data?.task_id;
  if (!taskId) {
    throw new Error("Kling did not return a task ID.");
  }

  // Poll for completion
  const timeoutAt = Date.now() + 10 * 60 * 1000;
  while (Date.now() < timeoutAt) {
    await sleep(8_000);

    const statusResponse = await fetch(`${baseUrl}/videos/image2video/${taskId}`, {
      signal: AbortSignal.timeout(30_000),
      headers: {Authorization: `Bearer ${apiKey}`}
    });

    if (!statusResponse.ok) {
      throw new Error(`Kling poll failed (${statusResponse.status})`);
    }

    const task = (await statusResponse.json()) as {
      data?: {task_status?: string; task_result?: {videos?: Array<{url?: string}>}};
    };

    if (task.data?.task_status === "succeed" && task.data.task_result?.videos?.[0]?.url) {
      const videoUrl = task.data.task_result.videos[0].url;
      const videoResponse = await fetch(videoUrl, {signal: AbortSignal.timeout(120_000)});
      if (!videoResponse.ok) {
        throw new Error(`Failed to download Kling video (${videoResponse.status}).`);
      }

      await writeFile(options.outputPath, Buffer.from(await videoResponse.arrayBuffer()));
      return {
        videoPath: options.outputPath,
        durationInSeconds: getMediaDurationInSeconds(options.outputPath),
        engine: "kling"
      };
    }

    if (task.data?.task_status === "failed") {
      throw new Error("Kling video generation failed.");
    }
  }

  throw new Error("Kling task timed out.");
};

// ---------------------------------------------------------------------------
// MiniMax Video implementation
// ---------------------------------------------------------------------------

const generateWithMiniMax = async (options: VideoGenerationOptions): Promise<VideoGenerationResult> => {
  const apiKey = process.env.MINIMAX_API_KEY!;
  const baseUrl = process.env.MINIMAX_VIDEO_BASE_URL ?? "https://api.minimax.chat/v1";
  await mkdir(path.dirname(options.outputPath), {recursive: true});

  await options.trace?.log("video.request", "Submitting MiniMax video generation request.", {
    engine: "minimax",
    prompt: options.prompt.slice(0, 100),
    format: options.format
  });

  const body: Record<string, unknown> = {
    model: process.env.MINIMAX_VIDEO_MODEL ?? "video-01",
    prompt: options.prompt
  };

  if (options.referenceImagePath) {
    const imageBuffer = await readFile(options.referenceImagePath);
    const ext = path.extname(options.referenceImagePath).toLowerCase();
    const mime = ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "image/png";
    body.first_frame_image = `data:${mime};base64,${imageBuffer.toString("base64")}`;
  }

  const createResponse = await fetch(`${baseUrl}/video_generation`, {
    method: "POST",
    signal: AbortSignal.timeout(60_000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify(body)
  });

  if (!createResponse.ok) {
    const errorText = await createResponse.text();
    throw new Error(`MiniMax video creation failed (${createResponse.status}): ${errorText}`);
  }

  const created = (await createResponse.json()) as {task_id?: string};
  if (!created.task_id) {
    throw new Error("MiniMax did not return a task ID.");
  }

  const timeoutAt = Date.now() + 10 * 60 * 1000;
  while (Date.now() < timeoutAt) {
    await sleep(8_000);

    const statusResponse = await fetch(`${baseUrl}/query/video_generation?task_id=${created.task_id}`, {
      signal: AbortSignal.timeout(30_000),
      headers: {Authorization: `Bearer ${apiKey}`}
    });

    if (!statusResponse.ok) {
      throw new Error(`MiniMax poll failed (${statusResponse.status})`);
    }

    const task = (await statusResponse.json()) as {
      status?: string;
      file_id?: string;
      base_resp?: {status_msg?: string};
    };

    if (task.status === "Success" && task.file_id) {
      // Retrieve the file
      const fileResponse = await fetch(`${baseUrl}/files/retrieve?file_id=${task.file_id}`, {
        signal: AbortSignal.timeout(120_000),
        headers: {Authorization: `Bearer ${apiKey}`}
      });

      if (!fileResponse.ok) {
        throw new Error(`Failed to download MiniMax video (${fileResponse.status}).`);
      }

      const fileInfo = (await fileResponse.json()) as {file?: {download_url?: string}};
      if (!fileInfo.file?.download_url) {
        throw new Error("MiniMax did not return a download URL.");
      }

      const downloadResponse = await fetch(fileInfo.file.download_url, {signal: AbortSignal.timeout(120_000)});
      await writeFile(options.outputPath, Buffer.from(await downloadResponse.arrayBuffer()));

      return {
        videoPath: options.outputPath,
        durationInSeconds: getMediaDurationInSeconds(options.outputPath),
        engine: "minimax"
      };
    }

    if (task.status === "Fail") {
      throw new Error(`MiniMax video failed: ${task.base_resp?.status_msg ?? "Unknown"}`);
    }
  }

  throw new Error("MiniMax video task timed out.");
};

// ---------------------------------------------------------------------------
// Seedance proxy (delegates to existing implementation)
// ---------------------------------------------------------------------------

const generateWithSeedance = async (options: VideoGenerationOptions): Promise<VideoGenerationResult> => {
  // Dynamic import to avoid circular dependency
  const {generateSeedanceVideo} = await import("./seedance");
  const result = await generateSeedanceVideo({
    prompt: options.prompt,
    referenceImagePath: options.referenceImagePath,
    format: options.format,
    outputPath: options.outputPath
  });
  return {...result, engine: "seedance"};
};

// ---------------------------------------------------------------------------
// Unified generation function
// ---------------------------------------------------------------------------

export const generateVideo = async (options: VideoGenerationOptions): Promise<VideoGenerationResult> => {
  const engine = options.engine ?? getPreferredVideoEngine();

  await options.trace?.log("video.engine", `使用 ${engine} 引擎生成视频。`, {engine});

  switch (engine) {
    case "seedance":
      return generateWithSeedance(options);
    case "kling":
      return generateWithKling(options);
    case "minimax":
      return generateWithMiniMax(options);
    default:
      throw new Error(`不支持的视频生成引擎：${engine}`);
  }
};

// ---------------------------------------------------------------------------
// Fallback-aware generation
// ---------------------------------------------------------------------------

export const generateVideoWithFallback = async (options: VideoGenerationOptions): Promise<VideoGenerationResult> => {
  const engines = getAvailableVideoEngines();
  const preferred = options.engine ?? (engines[0] as VideoEngine | undefined);
  if (!preferred || engines.length === 0) {
    throw new Error("未配置任何视频生成引擎。");
  }

  try {
    return await generateVideo({...options, engine: preferred});
  } catch (primaryError) {
    const fallbacks = engines.filter((e) => e !== preferred);
    for (const fallbackEngine of fallbacks) {
      try {
        await options.trace?.log(
          "video.fallback",
          `${preferred} 引擎失败，尝试切换到 ${fallbackEngine}。`,
          {error: primaryError instanceof Error ? primaryError.message : String(primaryError)}
        );
        return await generateVideo({...options, engine: fallbackEngine});
      } catch {
        // Continue to next fallback
      }
    }
    throw primaryError;
  }
};
