import {createWriteStream} from "node:fs";
import {mkdir, rm, stat, writeFile} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import {Readable} from "node:stream";
import {pipeline} from "node:stream/promises";
import path from "node:path";
import {resolveElderContentPreset} from "./elder-content";
import {createOpenAIClient} from "./openai";
import {CONFIG} from "./config";
import {getOrGenerateBackgroundMusic} from "./bgm";
import {generateAudioAsset} from "./tts-asset";
import {getTimelineDurationInSeconds} from "./video-plan";
import {getImageSize, publicDir, slugify} from "./paths";
import {generateSeedanceVideo, isSeedanceConfigured} from "./seedance";
import {resolveTopicTemplate} from "./topic-templates";
import {deriveScenePaddingConfig, resolveVoiceProfile, type ScenePaddingConfig} from "./voice-presets";
import {resolveVisualStyle} from "./visual-style";
import {getAvailableTtsEngines} from "./tts-engine";
import {humanizeVoiceoverText} from "./tts-humanizer";
import {getCachedImage, getCachedImageAsync, setCachedImage} from "./image-cache";
import type {
  AssetGenerationOptions,
  AssetManifest,
  RenderFormat,
  SceneAsset,
  VideoPlan
} from "../types";

const ensurePublicDir = async (): Promise<void> => {
  await mkdir(publicDir, {recursive: true});
};

const toPublicRelative = (absolutePath: string): string => {
  return path.relative(publicDir, absolutePath).replaceAll(path.sep, "/");
};

const getImageStyleSuffix = (plan: VideoPlan): string => {
  const style = resolveVisualStyle(plan.visualStyle);
  if (plan.visualStyle === "ink-painting") {
    return "Create a traditional Chinese ink wash painting (水墨画) on rice paper. Use monochrome ink with optional muted earth-tone accents. Generous negative space (留白). Visible brush texture. No text, no logos, no watermarks, no modern objects. High resolution for Ken Burns zoom/pan.";
  }
  if (plan.visualStyle === "warm-illustration") {
    return "Create a warm-toned soft digital illustration with rounded shapes, pastel warm palette (peach, cream, soft orange). Cozy friendly atmosphere. Characters are stylized elderly Chinese people with warm expressions. No text, no logos, no watermarks. High resolution for Ken Burns zoom/pan.";
  }
  // Realistic and other styles — photographic realism
  return `Professional portrait photography for elderly Chinese viewers. ${style.imagePromptAnchor}. Natural skin texture with visible pores and subtle imperfections. No text, no logos, no watermarks, no illustration style, no painting effect. Clean uncluttered composition.`;
};

const getVideoStyleSuffix = (plan: VideoPlan): string => {
  if (plan.visualStyle === "ink-painting") {
    return "Create a gentle animated ink wash painting sequence with subtle brush-stroke motion, ink bleeding effects, and slow camera drift. No modern elements, text, logos, or watermarks.";
  }
  if (plan.visualStyle === "warm-illustration") {
    return "Create a gentle animated illustration sequence with soft color transitions, subtle parallax movement, and warm floating particles. Cozy atmosphere with soft lighting. No text, logos, or watermarks.";
  }
  return "Create a polished commercial-style live-action shot with subtle camera motion, clean subject separation, stable framing, and premium lighting. Avoid fast cuts, text, logos, or watermarks.";
};

const normalizePrompt = (text: string): string => {
  return text.replace(/\s+/g, " ").trim();
};

const getHttpTimeoutMs = (): number => CONFIG.httpTimeoutMs;

const getFormatCompositionHint = (_format: RenderFormat): string => {
  return "Compose for a vertical 9:16 short video frame with a clear focal subject, safe margins for subtitles, and uncluttered upper and lower thirds.";
};

const getShotDirection = (scene: VideoPlan["scenes"][number]): string => {
  const context = `${scene.title} ${scene.summary} ${scene.voiceover}`.toLowerCase();

  if (/(步骤|操作|设置|点击|语音|按钮|手机|界面|screen|app|功能)/.test(context)) {
    return "Use an over-the-shoulder or close-up demonstration shot that clearly shows hands, device interaction, and one main action.";
  }

  if (/(家人|父母|长辈|老人|陪伴|生活|日常|家庭)/.test(context)) {
    return "Use a warm lifestyle medium shot with natural expressions, gentle gestures, and relatable home-life context.";
  }

  if (/(安心|放心|安全|提醒|保障|守护)/.test(context)) {
    return "Use a reassuring hero shot with calm eye lines, stable framing, and visual cues of safety, reliability, and ease.";
  }

  return "Use a calm commercial hero shot with one clear subject, premium realism, and a simple visual story.";
};

const buildStyleAnchor = (plan: VideoPlan, contentPresetId?: string, topicTemplateId?: string): string => {
  const preset = resolveElderContentPreset(contentPresetId);
  const topicTemplate = resolveTopicTemplate(topicTemplateId);
  const style = resolveVisualStyle(plan.visualStyle);
  const subtitle = normalizePrompt(plan.subtitle);
  const hook = normalizePrompt(plan.hook);

  const visualLanguage = plan.visualStyle === "ink-painting"
    ? "Visual language: traditional Chinese ink wash painting (水墨画), monochrome ink on rice paper, classical composition with generous negative space, brush-stroke texture."
    : `Visual language: ${style.imagePromptAnchor}. Premium Chinese visual style, readable compositions, and emotionally reassuring expressions.`;

  return [
    `Campaign theme: ${normalizePrompt(plan.title)}.`,
    subtitle ? `Brand promise: ${subtitle}.` : "",
    hook ? `Opening emotional angle: ${hook}.` : "",
    "Audience: older Chinese viewers who value clarity, trust, warmth, and practicality.",
    `Content preset: ${preset.label}. ${preset.description}.`,
    `Topic route: ${topicTemplate.label}. ${topicTemplate.headline}`,
    `Visual guidance: ${preset.visualGuide}`,
    `High-yield visual checklist: ${topicTemplate.promptChecklist.join(" / ")}.`,
    visualLanguage
  ]
    .filter(Boolean)
    .join(" ");
};

/**
 * Extracts a short character anchor from the first scene's imagePrompt.
 * Takes the leading clause that typically describes the subject person
 * (age, appearance, setting) — used to keep characters visually consistent
 * across all generated scene images.
 */
export const extractCharacterAnchor = (firstSceneImagePrompt: string): string => {
  const normalized = normalizePrompt(firstSceneImagePrompt);
  // Take up to 120 chars of the first meaningful clause
  const clause = normalized.slice(0, 180).replace(/[,.，。]+$/, "").trim();
  return clause.length > 20 ? clause : "";
};

const buildImagePrompt = ({
  plan,
  scene,
  format,
  contentPresetId,
  topicTemplateId,
  characterAnchor,
  settingAnchor,
  composedPrompt
}: {
  plan: VideoPlan;
  scene: VideoPlan["scenes"][number];
  format: RenderFormat;
  contentPresetId?: string;
  topicTemplateId?: string;
  characterAnchor?: string;
  settingAnchor?: string;
  composedPrompt?: string;
}): string => {
  // When Visual Director provides a composedPrompt, use it as the primary
  // image description instead of reconstructing from fragments. This produces
  // more coherent, natural-language prompts that image models handle better.
  if (composedPrompt && composedPrompt.length > 30) {
    return [
      normalizePrompt(composedPrompt),
      characterAnchor
        ? `CHARACTER CONSISTENCY: ${characterAnchor}.`
        : "",
      settingAnchor
        ? `SETTING CONSISTENCY: ${settingAnchor}`
        : "",
      getFormatCompositionHint(format),
      getImageStyleSuffix(plan)
    ]
      .filter(Boolean)
      .join(" ");
  }

  // Fallback: procedural prompt construction (legacy path)
  return [
    buildStyleAnchor(plan, contentPresetId, topicTemplateId),
    characterAnchor
      ? `CHARACTER CONSISTENCY (must match across all scenes): ${characterAnchor}. Keep the same person, approximate age, clothing style, and home environment throughout.`
      : "",
    settingAnchor
      ? `SETTING CONSISTENCY: ${settingAnchor}`
      : "",
    `Scene goal: ${normalizePrompt(scene.title)}. ${normalizePrompt(scene.summary)}`,
    normalizePrompt(scene.imagePrompt),
    `Voiceover context: ${normalizePrompt(scene.voiceover)}`,
    "Depict the same people, objects, and action described in the voiceover and summary.",
    getShotDirection(scene),
    getFormatCompositionHint(format),
    getImageStyleSuffix(plan)
  ]
    .filter(Boolean)
    .join(" ");
};

const buildVideoPrompt = ({
  plan,
  scene,
  format,
  contentPresetId,
  topicTemplateId,
  cachedStyleAnchor
}: {
  plan: VideoPlan;
  scene: VideoPlan["scenes"][number];
  format: RenderFormat;
  contentPresetId?: string;
  topicTemplateId?: string;
  /** Pre-built style anchor — avoids redundant rebuild (same as image prompt path). */
  cachedStyleAnchor?: string;
}): string => {
  const preset = resolveElderContentPreset(contentPresetId);
  const topicTemplate = resolveTopicTemplate(topicTemplateId);
  return [
    cachedStyleAnchor ?? buildStyleAnchor(plan, contentPresetId, topicTemplateId),
    "The reference image already defines the subject, wardrobe, props, and composition.",
    "Do not redesign the scene. Keep subject identity, age, outfit, room, and key objects consistent with the reference image.",
    `Motion goal: ${normalizePrompt(scene.summary)}`,
    `Voiceover action cue: ${normalizePrompt(scene.voiceover)}`,
    `Content preset motion guidance: ${preset.planningGuide}`,
    `High-yield story promise: ${topicTemplate.whyItWorks}`,
    getShotDirection(scene),
    getFormatCompositionHint(format),
    "Generate a single continuous 5-second shot. Focus almost entirely on motion, eye line, hand movement, and camera movement.",
    "Use gentle body language, slow confident pacing, and stable cinematic movement that remains easy for older audiences to follow.",
    getVideoStyleSuffix(plan)
  ]
    .filter(Boolean)
    .join(" ");
};

export const getAssetFolder = (plan: VideoPlan, format: RenderFormat): string => {
  const safeTitle = slugify(plan.title);
  return path.join(publicDir, "generated", safeTitle, format);
};

const getOutputDir = (
  plan: VideoPlan,
  format: RenderFormat,
  options: Pick<AssetGenerationOptions, "outputDir">
): string => {
  return options.outputDir ? path.resolve(options.outputDir) : getAssetFolder(plan, format);
};

const getSceneStem = (sceneIndex: number, sceneId: string): string => {
  return `${String(sceneIndex + 1).padStart(2, "0")}-${slugify(sceneId)}`;
};

const getSceneArtifactPaths = ({
  outputDir,
  sceneIndex,
  sceneId
}: {
  outputDir: string;
  sceneIndex: number;
  sceneId: string;
}) => {
  const sceneStem = getSceneStem(sceneIndex, sceneId);
  return {
    imagePath: path.join(outputDir, `${sceneStem}.png`),
    audioPath: path.join(outputDir, `${sceneStem}.mp3`),
    videoPath: path.join(outputDir, `${sceneStem}.mp4`)
  };
};

export const canGenerateImageAssets = (): boolean => {
  return Boolean(process.env.ARK_API_KEY || process.env.OPENAI_API_KEY);
};

export const canGenerateAudioAssets = (): boolean => {
  return getAvailableTtsEngines().length > 0 || Boolean(process.env.OPENAI_API_KEY);
};

export const canGenerateAssetPack = (): boolean => {
  return canGenerateImageAssets() && canGenerateAudioAssets();
};

const writeBase64File = async (filePath: string, base64Data: string): Promise<void> => {
  await writeFile(filePath, Buffer.from(base64Data, "base64"));
};

const writeFromUrl = async (filePath: string, url: string): Promise<void> => {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(getHttpTimeoutMs())
  });
  if (!response.ok) {
    throw new Error(`Failed to download generated media (${response.status}).`);
  }
  if (!response.body) {
    throw new Error("Failed to download generated media (empty response body).");
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await pipeline(Readable.fromWeb(response.body as any), createWriteStream(filePath));
};

const generateImageWithArk = async (prompt: string): Promise<{b64Json?: string; url?: string}> => {
  const apiKey = process.env.ARK_API_KEY;
  if (!apiKey) {
    throw new Error("Missing ARK_API_KEY for Ark image generation.");
  }

  const response = await fetch(`${CONFIG.arkBaseUrl}/images/generations`, {
    method: "POST",
    signal: AbortSignal.timeout(getHttpTimeoutMs()),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: process.env.ARK_IMAGE_MODEL ?? "doubao-seedream-5-0-260128",
      prompt,
      size: process.env.ARK_IMAGE_SIZE ?? "2K",
      output_format: process.env.ARK_IMAGE_OUTPUT_FORMAT ?? "png",
      watermark: (process.env.ARK_IMAGE_WATERMARK ?? "false") === "true"
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Ark image generation failed (${response.status}): ${errorText}`);
  }

  const payload = (await response.json()) as {
    data?: Array<{
      b64_json?: string;
      url?: string;
    }>;
  };

  const image = payload.data?.[0];
  if (!image?.b64_json && !image?.url) {
    throw new Error("Ark image generation returned no image payload.");
  }

  return {
    b64Json: image.b64_json,
    url: image.url
  };
};

const generateImageAsset = async ({
  prompt: rawPrompt,
  imagePath,
  client,
  format
}: {
  prompt: string;
  imagePath: string;
  client: ReturnType<typeof createOpenAIClient> | null;
  format: RenderFormat;
}): Promise<void> => {
  // Normalize prompt whitespace to maximize cache hit rate
  const prompt = normalizePrompt(rawPrompt);

  // Image cache: exact SHA-256 match (sync, no API call)
  if (getCachedImage(prompt, format, imagePath)) {
    return;
  }

  // Image cache: vector similarity match (async, uses embedding API)
  if (await getCachedImageAsync(prompt, format, imagePath)) {
    return;
  }

  const preferArkImage = Boolean(process.env.ARK_API_KEY && process.env.ARK_IMAGE_MODEL);

  if (preferArkImage) {
    try {
      const image = await generateImageWithArk(prompt);
      if (image.b64Json) {
        await writeBase64File(imagePath, image.b64Json);
      } else if (image.url) {
        await writeFromUrl(imagePath, image.url);
      }
      setCachedImage(prompt, format, imagePath);
      return;
    } catch (arkError) {
      if (!client) {
        throw arkError;
      }
      console.warn(`Ark image generation failed, falling back to OpenAI: ${arkError instanceof Error ? arkError.message : String(arkError)}`);
    }
  }

  if (!client) {
    throw new Error("No image provider is configured. Set Ark image env vars or OPENAI_API_KEY.");
  }

  const imageResponse = await client.images.generate({
    model: process.env.OPENAI_IMAGE_MODEL ?? "gpt-image-1",
    prompt,
    size: getImageSize(format),
    quality: "medium",
    output_format: "png"
  });

  const imageBase64 = imageResponse.data?.[0]?.b64_json;
  if (!imageBase64) {
    throw new Error("OpenAI image generation returned no image payload.");
  }

  await writeBase64File(imagePath, imageBase64);
  setCachedImage(prompt, format, imagePath);
};

// Elderly viewers read Chinese at roughly 5–6 characters per second.
// Each bullet needs enough on-screen time to be comfortably read.
const ELDER_CHARS_PER_SEC = 5.5;
const MIN_BULLET_HOLD_SEC = 1.4;

const getBulletReadingTime = (bullets: string[]): number => {
  return bullets.reduce((total, bullet) => {
    return total + Math.max(MIN_BULLET_HOLD_SEC, bullet.length / ELDER_CHARS_PER_SEC);
  }, 0);
};

export const mergeSceneWithAsset = (
  scene: VideoPlan["scenes"][number],
  asset: SceneAsset,
  paddingConfig?: ScenePaddingConfig
): VideoPlan["scenes"][number] => {
  const cfg = paddingConfig ?? deriveScenePaddingConfig();
  const audioTail = cfg.audioTailBufferSec;
  const subtitleTail = cfg.subtitleTailBufferSec;
  const maxPacePad = cfg.maxPacePaddingSec;

  const bulletReadingTime = getBulletReadingTime(scene.bullets) + 1.2; // 1.2s title read buffer

  // Speech pace adjustment — if TTS speaks faster than elderly comfortable pace,
  // add extra breathing room so viewers can absorb the content
  const voiceoverChars = scene.voiceover.replace(/\s+/g, "").length;
  const charsPerSec = voiceoverChars / Math.max(0.5, asset.actualAudioDurationInSeconds);
  const pacePadding = charsPerSec > 7.0 ? Math.min((charsPerSec - 7.0) * 0.3, maxPacePad) : 0;

  // Scene duration is driven by actual audio + reading time, not LLM estimate.
  // The LLM's durationInSeconds is capped at audio + 1.5s to prevent dead air.
  const audioDriven = Math.max(
    asset.actualAudioDurationInSeconds + audioTail + pacePadding,
    ((asset.subtitleSegments?.at(-1)?.endMs ?? 0) / 1000) + subtitleTail,
    asset.actualVideoDurationInSeconds ?? 0,
    bulletReadingTime
  );
  const maxLlmPadding = 0.5; // never let LLM estimate add more than 0.5s beyond audio-driven duration
  const softLlmFloor = Math.min(scene.durationInSeconds, audioDriven + maxLlmPadding);
  const paddedDuration = Math.max(audioDriven, softLlmFloor);

  return {
    ...scene,
    imageSrc: asset.imageSrc,
    videoSrc: asset.videoSrc,
    audioSrc: asset.audioSrc,
    actualAudioDurationInSeconds: asset.actualAudioDurationInSeconds,
    actualVideoDurationInSeconds: asset.actualVideoDurationInSeconds,
    subtitleSegments: asset.subtitleSegments,
    durationInSeconds: Number(paddedDuration.toFixed(2))
  };
};

export function mergePlanWithAssets(
  plan: VideoPlan,
  manifest: AssetManifest,
  paddingConfig?: ScenePaddingConfig
): VideoPlan {
  const assetMap = new Map(manifest.assets.map((asset) => [asset.sceneId, asset]));

  return {
    ...plan,
    bgmSrc: manifest.bgmSrc ?? plan.bgmSrc,
    scenes: plan.scenes.map((scene) => {
      const asset = assetMap.get(scene.id);
      if (!asset) {
        return scene;
      }

      return mergeSceneWithAsset(scene, asset, paddingConfig);
    })
  };
}

const generateSceneAudio = (
  scene: VideoPlan["scenes"][number],
  audioPath: string,
  {voicePresetId, trace}: AssetGenerationOptions
) => generateAudioAsset({
  text: humanizeVoiceoverText(scene.voiceover, {seed: scene.id.length + scene.id.charCodeAt(0)}),
  audioPath,
  voicePresetId,
  trace
});

/** Keep the previous revision playable until the replacement speech and timings are valid. */
export const regenerateSceneNarration = async (
  scene: VideoPlan["scenes"][number],
  sceneIndex: number,
  previous: SceneAsset,
  outputDir: string,
  options: AssetGenerationOptions
): Promise<SceneAsset> => {
  const visuals = previous.videoSrc ? [previous.imageSrc, previous.videoSrc] : [previous.imageSrc];
  for (const src of visuals) {
    const file = await stat(path.resolve(publicDir, src)).catch(() => undefined);
    if (!file?.isFile() || !file.size) throw new Error("保留的画面文件不可用，请先恢复或解除锁定。");
  }

  const audioPath = path.join(outputDir, `${getSceneStem(sceneIndex, scene.id)}-voice-${randomUUID()}.mp3`);
  try {
    const {durationInSeconds, subtitleSegments} = await generateSceneAudio(scene, audioPath, options);
    if (!Number.isFinite(durationInSeconds) || durationInSeconds <= 0 || !(await stat(audioPath)).size) {
      throw new Error("配音文件或时长无效，请重新生成。");
    }
    let lastStart = 0;
    let lastEnd = 0;
    for (const {startMs, endMs} of subtitleSegments ?? []) {
      if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs < lastStart ||
          endMs <= startMs || endMs < lastEnd || endMs > Math.ceil(durationInSeconds * 1000)) {
        throw new Error("字幕时间与新配音不匹配，请检查后重试。");
      }
      lastStart = startMs;
      lastEnd = endMs;
    }
    return {
      ...previous,
      audioSrc: toPublicRelative(audioPath),
      actualAudioDurationInSeconds: durationInSeconds,
      subtitleSegments
    };
  } catch (error) {
    await rm(audioPath, {force: true}).catch(() => undefined);
    throw error;
  }
};

export const generateSceneAsset = async ({
  plan,
  scene,
  sceneIndex,
  format,
  client,
  outputDir,
  options,
  characterAnchor,
  settingAnchor,
  composedPrompt,
  cachedStyleAnchor
}: {
  plan: VideoPlan;
  scene: VideoPlan["scenes"][number];
  sceneIndex: number;
  format: RenderFormat;
  client: ReturnType<typeof createOpenAIClient> | null;
  outputDir: string;
  options: AssetGenerationOptions;
  characterAnchor?: string;
  settingAnchor?: string;
  composedPrompt?: string;
  /** Pre-built style anchor shared across all scenes — avoids rebuilding per scene. */
  cachedStyleAnchor?: string;
}): Promise<SceneAsset> => {
  const enableVideo = options.enableVideo ?? process.env.VOLC_VIDEO_ENABLED === "true";
  const videoSceneLimit = options.videoSceneLimit ?? CONFIG.volcVideoSceneLimit;
  const trace = options.trace;
  const voiceProfile = resolveVoiceProfile(options.voicePresetId);
  const {imagePath, audioPath, videoPath} = getSceneArtifactPaths({
    outputDir,
    sceneIndex,
    sceneId: scene.id
  });

  const imagePrompt = buildImagePrompt({
    plan,
    scene,
    format,
    contentPresetId: options.contentPresetId,
    topicTemplateId: options.topicTemplateId,
    characterAnchor: sceneIndex > 0 ? characterAnchor : undefined,
    settingAnchor,
    composedPrompt
  });
  await trace?.log("assets.scene.start", "Generating scene image and audio in parallel.", {
    sceneId: scene.id,
    sceneTitle: scene.title,
    imagePrompt,
    voiceType: voiceProfile.voiceType
  });

  const [, audioResult] = await Promise.all([
    generateImageAsset({
      prompt: imagePrompt,
      imagePath,
      client,
      format
    }),
    generateSceneAudio(scene, audioPath, options)
  ]);

  await trace?.log("assets.scene.done", "Scene image and audio generated.", {
    sceneId: scene.id,
    durationInSeconds: audioResult.durationInSeconds,
    subtitleSegments: audioResult.subtitleSegments?.length ?? 0
  });

  let videoSrc: string | undefined;
  let actualVideoDurationInSeconds: number | undefined;
  if (enableVideo && sceneIndex < videoSceneLimit && isSeedanceConfigured()) {
    const videoPrompt = buildVideoPrompt({
      plan,
      scene,
      format,
      contentPresetId: options.contentPresetId,
      topicTemplateId: options.topicTemplateId,
      cachedStyleAnchor
    });
    await trace?.log("assets.video.request", "Generating Seedance shot.", {
      sceneId: scene.id,
      prompt: videoPrompt,
      referenceImagePath: imagePath
    });
    try {
      const generatedVideo = await generateSeedanceVideo({
        prompt: videoPrompt,
        referenceImagePath: imagePath,
        format,
        outputPath: videoPath
      });
      videoSrc = toPublicRelative(generatedVideo.videoPath);
      actualVideoDurationInSeconds = generatedVideo.durationInSeconds;
      await trace?.log("assets.video.result", "Seedance shot generated.", {
        sceneId: scene.id,
        durationInSeconds: actualVideoDurationInSeconds,
        videoPath: generatedVideo.videoPath
      });
    } catch (videoError) {
      // Graceful fallback: scene will use static image + Ken Burns instead
      await trace?.log("assets.video.fallback", "Seedance failed, falling back to static image + Ken Burns.", {
        sceneId: scene.id,
        error: videoError instanceof Error ? videoError.message : String(videoError)
      });
    }
  }

  return {
    sceneId: scene.id,
    imageSrc: toPublicRelative(imagePath),
    videoSrc,
    audioSrc: toPublicRelative(audioPath),
    actualAudioDurationInSeconds: audioResult.durationInSeconds,
    actualVideoDurationInSeconds,
    subtitleSegments: audioResult.subtitleSegments
  };
};

export const generateManifestBackgroundMusic = async ({
  plan,
  outputDir,
  trace
}: {
  plan: VideoPlan;
  outputDir: string;
  trace?: AssetGenerationOptions["trace"];
}): Promise<string> => {
  const bgmPath = path.join(outputDir, "_bgm.mp3");
  await getOrGenerateBackgroundMusic(getTimelineDurationInSeconds(plan), bgmPath);
  await trace?.log("assets.bgm", "Background music generated.", {
    bgmPath,
    durationInSeconds: getTimelineDurationInSeconds(plan)
  });
  return toPublicRelative(bgmPath);
};

export const generateAssetsForPlan = async (
  plan: VideoPlan,
  format: RenderFormat,
  options: AssetGenerationOptions = {}
): Promise<AssetManifest> => {
  await ensurePublicDir();
  const client = process.env.OPENAI_API_KEY ? createOpenAIClient() : null;
  const outputDir = getOutputDir(plan, format, options);
  await mkdir(outputDir, {recursive: true});

  const enableVideo = options.enableVideo ?? process.env.VOLC_VIDEO_ENABLED === "true";
  const videoSceneLimit = options.videoSceneLimit ?? CONFIG.volcVideoSceneLimit;
  const trace = options.trace;
  const voiceProfile = resolveVoiceProfile(options.voicePresetId);
  const assets: SceneAsset[] = [];

  await trace?.log("assets.start", "Starting parallel asset generation.", {
    format,
    enableVideo,
    videoSceneLimit,
    voiceType: voiceProfile.voiceType,
    sceneCount: plan.scenes.length
  });

  // Build character anchor from scene 0's imagePrompt for cross-scene consistency
  const characterAnchor = plan.scenes[0]
    ? extractCharacterAnchor(plan.scenes[0].imagePrompt)
    : "";

  // Build style anchor once — reused across all scenes for image + video prompts
  const styleAnchor = buildStyleAnchor(plan, options.contentPresetId, options.topicTemplateId);

  const concurrency = CONFIG.assetConcurrency;
  const maxRetries = Number(process.env.ASSET_MAX_RETRIES ?? "2");
  const sceneEntries = plan.scenes.map((scene, index) => ({scene, index}));

  const generateWithRetry = async (
    scene: typeof plan.scenes[number],
    index: number
  ): Promise<SceneAsset> => {
    let lastError: Error | null = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await generateSceneAsset({
          plan,
          scene,
          sceneIndex: index,
          format,
          client,
          outputDir,
          options,
          characterAnchor,
          settingAnchor: options.settingAnchor,
          composedPrompt: options.visualDirectivePrompts?.get(scene.id),
          cachedStyleAnchor: styleAnchor
        });
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        await trace?.log("assets.scene.retry", `Scene ${scene.id} attempt ${attempt + 1} failed, ${attempt < maxRetries ? "retrying..." : "giving up."}`, {
          sceneId: scene.id,
          attempt: attempt + 1,
          error: lastError.message
        });
        if (attempt < maxRetries) {
          await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)));
        }
      }
    }
    throw lastError ?? new Error(`Failed to generate assets for scene ${scene.id}`);
  };

  for (let batchStart = 0; batchStart < sceneEntries.length; batchStart += concurrency) {
    const batch = sceneEntries.slice(batchStart, batchStart + concurrency);
    const batchResults = await Promise.allSettled(
      batch.map(({scene, index}) => generateWithRetry(scene, index))
    );

    for (let i = 0; i < batchResults.length; i++) {
      const result = batchResults[i];
      if (result.status === "fulfilled") {
        assets.push(result.value);
      } else {
        const failedScene = batch[i];
        await trace?.log("assets.scene.failed", `Scene ${failedScene.scene.id} asset generation failed permanently.`, {
          sceneId: failedScene.scene.id,
          error: result.reason?.message ?? "Unknown error"
        });
        // Create a placeholder asset so the pipeline can continue
        assets.push({
          sceneId: failedScene.scene.id,
          imageSrc: "",
          audioSrc: "",
          actualAudioDurationInSeconds: failedScene.scene.durationInSeconds
        });
      }
    }
  }

  const manifest: AssetManifest = {
    format,
    generatedAt: new Date().toISOString(),
    assets
  };

  const enrichedPlan = mergePlanWithAssets(plan, manifest, deriveScenePaddingConfig(voiceProfile));
  const bgmSrc = await generateManifestBackgroundMusic({
    plan: enrichedPlan,
    outputDir,
    trace
  });
  await trace?.log("assets.complete", "Asset generation finished.", {
    bgmSrc,
    outputDir
  });

  return {
    ...manifest,
    bgmSrc
  };
};
