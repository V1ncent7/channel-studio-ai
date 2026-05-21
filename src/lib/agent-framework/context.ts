/**
 * Agent Framework — AgentContext factory.
 *
 * Centralizes all parameter resolution (content preset, topic template,
 * voice preset, presenter preset) into a single readonly context object.
 * Extracted from the resolution logic in producer.ts prepareVideoDraft().
 */

import {canGenerateAssetPack} from "../assets";
import {createTraceWriter, type TraceWriter} from "../trace";
import type {RenderFormat, VisualStyle} from "../../types";
import type {ScriptProvider} from "../openai";
import type {AgentContext} from "./types";
import type {DomainProfile} from "../../domains/types";

export type CreateAgentContextOptions = {
  idea: string;
  format?: RenderFormat;
  provider?: ScriptProvider;
  qualityMode?: "fast" | "pro";
  contentPresetId?: string;
  topicTemplateId?: string;
  presenterPresetId?: string;
  voicePresetId?: string;
  visualStyle?: VisualStyle;
  enableVideo?: boolean;
  videoSceneLimit?: number;
  disableAssets?: boolean;
  assetOutputDir?: string;
  trace?: TraceWriter;
  onProgress?: (message: string) => void | Promise<void>;
  /** Channel Studio — domain id to resolve into AgentContext.domain. When
   *  omitted, context.domain is undefined and legacy senior-life defaults
   *  apply to every resolver below. */
  domainId?: string;
};


export const createAgentContext = async (
  options: CreateAgentContextOptions
): Promise<AgentContext> => {
  const format = options.format ?? "portrait";
  const provider: ScriptProvider =
    options.provider ?? (process.env.VIDEO_SCRIPT_PROVIDER === "openai" ? "openai" : "ark");
  const qualityMode =
    options.qualityMode ?? (process.env.VIDEO_SCRIPT_QUALITY === "fast" ? "fast" : "pro");

  // Channel Studio: domain is REQUIRED — every run resolves to a concrete
  // DomainProfile. When the caller omits domainId we fall back to the
  // default domain (senior-life) but the returned context still carries a
  // fully-hydrated profile, so downstream agents never branch on
  // `domain === undefined`.
  await import("../../domains/bootstrap");
  const {resolveDomainProfile} = await import("../../domains");
  const domain: DomainProfile = resolveDomainProfile(options.domainId);

  // Content preset / topic template / presenter / voice all resolve from
  // the active domain's own catalog. When the caller provides an explicit
  // id that IS in the domain's allowed list we honour it; otherwise we
  // snap to the domain's default. No legacy senior-life fallback path.
  const contentPresetId =
    options.contentPresetId && domain.contentPresets.some((p) => p.id === options.contentPresetId)
      ? options.contentPresetId
      : domain.defaultContentPresetId;

  const topicTemplateId =
    options.topicTemplateId && domain.topicTemplates.some((t) => t.id === options.topicTemplateId)
      ? options.topicTemplateId
      : domain.defaultTopicTemplateId;

  const presenterPresetId =
    options.presenterPresetId && domain.presenterConstraint.allowedPersonaIds.includes(options.presenterPresetId)
      ? options.presenterPresetId
      : domain.presenterConstraint.defaultPersonaId;

  // Auto-select ink painting narrator voice when visual style is ink-painting and no explicit voice
  const effectiveVoicePresetId = (!options.voicePresetId && options.visualStyle === "ink-painting")
    ? "ink_painting_narrator"
    : options.voicePresetId;

  const voicePresetId =
    effectiveVoicePresetId && domain.voiceConstraint.allowedVoiceIds.includes(effectiveVoicePresetId)
      ? effectiveVoicePresetId
      : domain.voiceConstraint.defaultVoiceId;

  const generateAssets = !(options.disableAssets ?? false) && canGenerateAssetPack();
  const trace = options.trace ?? (await createTraceWriter(format));

  const wrappedOnProgress = options.onProgress
    ? async (msg: string) => {
        await options.onProgress!(msg);
      }
    : undefined;

  return {
    idea: options.idea,
    format,
    provider,
    qualityMode,
    contentPresetId,
    topicTemplateId,
    presenterPresetId,
    voicePresetId,
    visualStyle: options.visualStyle,
    enableVideo: options.enableVideo ?? false,
    videoSceneLimit: options.videoSceneLimit ?? 2,
    generateAssets,
    assetOutputDir: options.assetOutputDir,
    trace,
    onProgress: wrappedOnProgress,
    domain
  };
};
