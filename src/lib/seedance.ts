import {mkdir, readFile, writeFile} from "node:fs/promises";
import path from "node:path";
import {getMediaDurationInSeconds} from "./media";
import type {RenderFormat} from "../types";

type SeedanceTaskResponse = {
  id?: string;
};

type SeedanceTaskStatus = {
  id?: string;
  status?: string;
  content?: {
    video_url?: string;
    last_frame_url?: string;
    file_url?: string | null;
  };
  error?: {
    message?: string;
  };
};

const sleep = async (ms: number): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, ms));
};

const getContentApiKey = (): string => {
  const apiKey = process.env.VOLC_CONTENT_API_KEY ?? process.env.ARK_API_KEY;
  if (!apiKey) {
    throw new Error("Missing VOLC_CONTENT_API_KEY or ARK_API_KEY for Seedance generation.");
  }

  return apiKey;
};

export const isSeedanceConfigured = (): boolean => {
  return Boolean(process.env.VOLC_CONTENT_API_KEY ?? process.env.ARK_API_KEY);
};

const getContentBaseUrl = (): string => {
  return process.env.VOLC_CONTENT_BASE_URL ?? "https://operator.las.cn-beijing.volces.com/api/v1";
};

export const generateSeedanceVideo = async ({
  prompt,
  referenceImagePath,
  format,
  outputPath
}: {
  prompt: string;
  referenceImagePath?: string;
  format: RenderFormat;
  outputPath: string;
}): Promise<{videoPath: string; durationInSeconds: number}> => {
  await mkdir(path.dirname(outputPath), {recursive: true});

  const model = process.env.ARK_VIDEO_MODEL ?? "doubao-seedance-1-5-pro-250528";
  const apiKey = getContentApiKey();
  const baseUrl = getContentBaseUrl().replace(/\/$/, "");

  let content:
    | Array<
        | {
            type: "text";
            text: string;
          }
        | {
            type: "image_url";
            image_url: {
              url: string;
            };
          }
      >
    | undefined;

  if (referenceImagePath) {
    const imageBuffer = await readFile(referenceImagePath);
    const extension = path.extname(referenceImagePath).toLowerCase();
    const mimeType =
      extension === ".jpg" || extension === ".jpeg"
        ? "image/jpeg"
        : extension === ".webp"
          ? "image/webp"
          : "image/png";
    const dataUrl = `data:${mimeType};base64,${imageBuffer.toString("base64")}`;

    // Inference from Volcengine's multimodal content format: image-conditioned
    // generation accepts image blocks alongside text blocks.
    content = [
      {
        type: "image_url",
        image_url: {
          url: dataUrl
        }
      },
      {
        type: "text",
        text: prompt
      }
    ];
  } else {
    content = [
      {
        type: "text",
        text: prompt
      }
    ];
  }

  const createResponse = await fetch(`${baseUrl}/contents/generations/tasks`, {
    method: "POST",
    signal: AbortSignal.timeout(60_000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      content,
      ratio: format === "portrait" ? "9:16" : "16:9",
      duration: 5,
      resolution: "1080p",
      generate_audio: false,
      watermark: false
    })
  });

  if (!createResponse.ok) {
    const errorText = await createResponse.text();
    throw new Error(`Seedance task creation failed (${createResponse.status}): ${errorText}`);
  }

  const created = (await createResponse.json()) as SeedanceTaskResponse;
  if (!created.id) {
    throw new Error("Seedance task creation returned no task id.");
  }

  const timeoutAt = Date.now() + 12 * 60 * 1000;
  while (Date.now() < timeoutAt) {
    await sleep(10000);

    const statusResponse = await fetch(`${baseUrl}/contents/generations/tasks/${created.id}`, {
      signal: AbortSignal.timeout(30_000),
      headers: {
        Authorization: `Bearer ${apiKey}`
      }
    });

    if (!statusResponse.ok) {
      const errorText = await statusResponse.text();
      throw new Error(`Seedance task poll failed (${statusResponse.status}): ${errorText}`);
    }

    const task = (await statusResponse.json()) as SeedanceTaskStatus;
    if (task.status === "succeeded" && task.content?.video_url) {
      const videoResponse = await fetch(task.content.video_url, {signal: AbortSignal.timeout(120_000)});
      if (!videoResponse.ok) {
        throw new Error(`Failed to download Seedance video (${videoResponse.status}).`);
      }

      await writeFile(outputPath, Buffer.from(await videoResponse.arrayBuffer()));
      return {
        videoPath: outputPath,
        durationInSeconds: getMediaDurationInSeconds(outputPath)
      };
    }

    if (task.status === "failed") {
      throw new Error(`Seedance task failed: ${task.error?.message ?? "Unknown failure"}`);
    }
  }

  throw new Error("Seedance task timed out.");
};
