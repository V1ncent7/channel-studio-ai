import "../lib/env";
import {createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync} from "node:fs";
import {mkdir, readFile, stat, writeFile} from "node:fs/promises";
import {execFile, spawn} from "node:child_process";
import {createServer, type IncomingMessage, type ServerResponse} from "node:http";
import path from "node:path";
import {URL} from "node:url";
import {canGenerateAssetPack, canGenerateAudioAssets, canGenerateImageAssets} from "../lib/assets";
import {CONFIG} from "../lib/config";
import {
  DEFAULT_ELDER_CONTENT_PRESET_ID,
  ELDER_CONTENT_PRESETS
} from "../lib/elder-content";
import {slugify} from "../lib/paths";
import {DEFAULT_PRESENTER_PRESET_ID, PRESENTER_PRESETS} from "../lib/presenter-presets";
import {
  updateDraftScene,
  type DraftVideoResult,
  type ScenePatch
} from "../lib/producer";
import {isSeedanceConfigured} from "../lib/seedance";
import {DEFAULT_TOPIC_TEMPLATE_ID, TOPIC_TEMPLATES} from "../lib/topic-templates";
import type {TraceWriter} from "../lib/trace";
import {isVolcTtsConfigured} from "../lib/volcengine";
import {DEFAULT_VOICE_PRESET_ID, VOICE_PRESETS} from "../lib/voice-presets";
import {type ScriptQualityMode, SYSTEM_PROMPT_DEFAULT} from "../lib/openai";
import {getAllContentTypeOptions} from "../lib/content-type-classifier";
import {loadStrategyOverrides, saveStrategyOverrides, listStrategyHistory, loadStrategyHistoryEntry, type StrategyOverrides} from "../lib/strategy-overrides";
import {VISUAL_STYLES} from "../lib/visual-style";
import {getUpcomingEvents, getEventsForMonth, getNextSolarTerm} from "../lib/solar-term-calendar";
import {listCachedImages} from "../lib/image-cache";
import {importPerformanceCsvContent} from "../lib/performance-import";
import {generateTrendSuggestions, loadLatestTrendSnapshot, saveTrendSnapshot, addManualTrend} from "../lib/trending-monitor";
import {getPublishingQueue, addToPublishingQueue, updatePublishStatus, suggestNextPostingTime} from "../lib/publishing-queue";
import {getAllAccounts, createAccount, updateAccount, deleteAccount} from "../lib/account-manager";
import {generatePerformanceSummary, correlateContentPerformance, generateInsights} from "../lib/analytics-engine";
import {listAllSeries} from "../lib/series-memory";
import {scoreReadability} from "../lib/readability-scorer";
import type {RenderFormat, VisualStyle} from "../types";
import {
  classifyProgressMessage,
  createJobSnapshot,
  deleteJobSnapshot,
  listPersistedJobs,
  loadJobSnapshot,
  persistJobSnapshot,
  PIPELINE_STAGES,
  summarize,
  withArtifacts,
  withLog as snapshotWithLog,
  withStage,
  withStatus,
  type JobSnapshot,
  type JobStatus as SnapshotJobStatus,
  type PipelineStage
} from "../lib/job-state";
import {attachSSEClient, bus, type BusEvent} from "../lib/event-bus";
import {
  loadRejectedTrendIds,
  loadTopicDecisions,
  recordTopicDecision,
  scoreTopics,
  type ScoredTopic
} from "../lib/topic-scoring";
import {computeHoldoutSnapshot, listAvailableDimensions} from "../lib/holdout-ledger";
import {getLastSyncInfo, syncPerformanceFromPhase1} from "../lib/performance-sync";
import {patchBundleManifest} from "../lib/publishing/manifest-patch";
import {buildPublishBundle} from "../lib/publishing/build-bundle";

import type {
  BatchJobPayload,
  CreateJobPayload,
  JobLog,
  JobRecord,
  JobStatus,
  PersistedJob,
  ScenePatchPayload
} from "./ui-server/types";
import {createPersistence} from "./ui-server/persistence";
import {createPipelineRunners} from "./ui-server/pipeline";
import type {Milestone as CheckpointMilestone} from "../lib/job-checkpoint";
import {createLifecycle} from "./ui-server/lifecycle";
import {handleStaticPageRoutes} from "./ui-server/routes/static-pages";
import {handleSpaAppRoutes} from "./ui-server/routes/spa-app";
import {handleWechatLoginRoutes} from "./ui-server/routes/wechat-login";
import {handleAccountRoutes} from "./ui-server/routes/accounts";

const projectRoot = path.resolve(".");
const webRoot = path.resolve("web");
const outRoot = path.resolve("out");
const publicRoot = path.resolve("public");
const port = Number(process.env.PORT ?? process.env.VIDEO_UI_PORT ?? "3210");
const MAX_JOB_HISTORY = 100;
// Default was 3 — too low for real throughput. Raised to 20 so the operator
// can batch-generate a full day's lineup in parallel. Override via env var
// MAX_CONCURRENT_JOBS (e.g. set to 1 for single-threaded debugging, or 50 if
// your Ark quota + local CPU can handle it). Real bottleneck is typically
// LLM rate limits, not this cap.
const MAX_CONCURRENT_JOBS = Number(process.env.MAX_CONCURRENT_JOBS ?? "20");
const jobs = new Map<string, JobRecord>();
// Single-flight guard for analytics:diagnose — prevents concurrent child
// spawns when the operator clicks "重新拉取" twice quickly.
let analyticsDiagnoseInFlight = false;

const contentTypes = new Map<string, string>([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "application/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".mp3", "audio/mpeg"],
  [".mp4", "video/mp4"],
  [".svg", "image/svg+xml"]
]);

const nowIso = (): string => new Date().toISOString();

/** RFC 4180 CSV 单元格转义: 含逗号/引号/换行时用双引号包,内部引号翻倍。 */
const csvCell = (v: unknown): string => {
  const s = v == null ? "" : String(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
};

const sendJson = (response: ServerResponse, statusCode: number, payload: unknown): void => {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  response.end(JSON.stringify(payload));
};

const sendText = (response: ServerResponse, statusCode: number, message: string): void => {
  response.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8"
  });
  response.end(message);
};

const getJobSummaries = (): JobRecord[] => {
  return [...jobs.values()].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
};

const getRunningJobCount = (): number =>
  [...jobs.values()].filter((j) => j.status === "queued" || j.status === "running").length;

const isJobRunning = (jobId: string): boolean => {
  const job = jobs.get(jobId);
  return job?.status === "queued" || job?.status === "running";
};

/** Throws if the job has been cancelled via its AbortController. */
const throwIfCancelled = (job: JobRecord): void => {
  if (job.abortController?.signal.aborted) {
    throw new Error("任务已被用户取消。");
  }
};

const makeJobId = (): string => {
  return `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
};

const toRelativeArtifactUrl = (filePath?: string): string | undefined => {
  if (!filePath) {
    return undefined;
  }

  const absolutePath = path.resolve(filePath);
  if (!absolutePath.startsWith(outRoot) && !absolutePath.startsWith(publicRoot)) {
    return undefined;
  }

  const relative = path.relative(projectRoot, absolutePath).replaceAll(path.sep, "/");
  return `/files/${relative}`;
};

/**
 * Converts a scene-level asset path (relative to public/) to a browser-accessible URL.
 * Scene imageSrc/audioSrc/videoSrc are stored as paths relative to public/ by toPublicRelative().
 */
const toSceneAssetUrl = (relativePath?: string): string | undefined => {
  if (!relativePath) return undefined;
  const absolutePath = path.resolve(publicRoot, relativePath);
  return toRelativeArtifactUrl(absolutePath);
};

const toClientJob = (job: JobRecord) => {
  const {trace: _trace, abortController: _ac, ...serializableJob} = job;
  const result = serializableJob.result;

  if (!result) {
    return {...serializableJob, result: undefined};
  }

  // Convert scene-level asset paths to browser-accessible /files/ URLs
  const draft = result.draft
    ? {
        ...result.draft,
        plan: result.draft.plan
          ? {
              ...result.draft.plan,
              scenes: result.draft.plan.scenes.map((scene) => ({
                ...scene,
                imageSrc: toSceneAssetUrl(scene.imageSrc) ?? scene.imageSrc,
                audioSrc: toSceneAssetUrl(scene.audioSrc) ?? scene.audioSrc,
                videoSrc: toSceneAssetUrl(scene.videoSrc) ?? scene.videoSrc
              }))
            }
          : result.draft.plan
      }
    : result.draft;

  return {
    ...serializableJob,
    snapshot: job.snapshot,
    result: {
      ...result,
      draft,
      planUrl: toRelativeArtifactUrl(result.planPath),
      manifestUrl: toRelativeArtifactUrl(result.manifestPath),
      enrichedPlanUrl: toRelativeArtifactUrl(result.enrichedPlanPath),
      draftUrl: toRelativeArtifactUrl(result.draftPath),
      videoUrl: toRelativeArtifactUrl(result.videoPath),
      coverImageUrl: toRelativeArtifactUrl(result.coverImagePath),
      description: result.description,
      traceUrl: toRelativeArtifactUrl(result.tracePath)
    }
  };
};

const trimJobHistory = (): void => {
  if (jobs.size <= MAX_JOB_HISTORY) return;
  const finished = [...jobs.entries()]
    .filter(([, j]) => j.status !== "running" && j.status !== "queued")
    .sort(([, a], [, b]) => a.createdAt.localeCompare(b.createdAt));
  for (const [id] of finished.slice(0, jobs.size - MAX_JOB_HISTORY)) {
    jobs.delete(id);
  }
};

// ── Job persistence ────────────────────────────────────────
// Save completed/failed jobs to disk so they survive server restarts.
// Implementation lives in ./ui-server/persistence — see that module for
// the three responsibilities (persistJobs / restoreJobs / reconcile).

// Late-bound resume hook — `runJob` is created later in this file
// (after createPipelineRunners). We pass a thunk so the closure resolves
// at call-time, not at creation-time. This avoids the chicken-and-egg
// ordering (persistence wants to invoke runJob; runJob's factory wants
// the lifecycle deps; lifecycle wants persistence). BP-1 完整修复.
let resumeJob:
  | ((job: JobRecord, resumeFrom: CheckpointMilestone) => void)
  | undefined;

const {JOB_CACHE_PATH, persistJobs, restoreJobs, reconcileAndBackfill} =
  createPersistence({
    jobs,
    outRoot,
    onResume: (job, milestone) => {
      if (resumeJob) {
        resumeJob(job, milestone);
      }
    }
  });

// ── Job lifecycle ──────────────────────────────────────────
// Owns setJobStatus / appendLog / finalizeAsBundle / syncEntryForJob etc.
// Implementation lives in ./ui-server/lifecycle. See that module for the
// state-machine contract. Injected deps bind the cross-cutting pieces
// (shared `bus`, the previously-created `persistJobs`, the local
// `toClientJob` serializer) so lifecycle has no module-level state of its own.
const {
  setJobStatus,
  appendLog,
  finalizeAsBundle,
  emitJobSnapshot,
  snapshotWithArtifacts,
  stageForStatus,
  syncEntryForJob
} = createLifecycle({jobs, bus, persistJobs, toClientJob, buildPublishBundle});

// Restore jobs on startup. Reconcile is deferred until AFTER
// pipelineRunners + resumeJob are wired (further down) — see the
// `void reconcileAndBackfill()` near `resumeJob = ...`. We can't call
// it here because checkpoint resume needs `runJob` to exist.
restoreJobs();

let cachedConfig: ReturnType<typeof getConfig> | undefined;

const getConfig = () => {
  return {
    defaults: {
      format: "portrait",
      qualityMode: (process.env.VIDEO_SCRIPT_QUALITY === "fast" ? "fast" : "pro") as ScriptQualityMode,
      generateAssets: true,
      enableVideo: process.env.VOLC_VIDEO_ENABLED === "true",
      videoSceneLimit: CONFIG.volcVideoSceneLimit,
      voicePresetId: DEFAULT_VOICE_PRESET_ID,
      contentPresetId: DEFAULT_ELDER_CONTENT_PRESET_ID,
      topicTemplateId: DEFAULT_TOPIC_TEMPLATE_ID,
      presenterPresetId: DEFAULT_PRESENTER_PRESET_ID
    },
    providers: {
      script: process.env.VIDEO_SCRIPT_PROVIDER === "openai" ? "openai" : "ark",
      imageReady: canGenerateImageAssets(),
      audioReady: canGenerateAudioAssets(),
      assetPackReady: canGenerateAssetPack(),
      videoReady: isSeedanceConfigured(),
      volcTtsReady: isVolcTtsConfigured()
    },
    voicePresets: VOICE_PRESETS,
    contentPresets: ELDER_CONTENT_PRESETS,
    topicTemplates: TOPIC_TEMPLATES,
    presenterPresets: PRESENTER_PRESETS,
    contentTypeOptions: getAllContentTypeOptions()
  };
};

const getConfigCached = (): ReturnType<typeof getConfig> => {
  cachedConfig ??= getConfig();
  return cachedConfig;
};

const readRequestBody = async (request: IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.length;
    if (totalBytes > 1024 * 1024) {
      throw new Error("请求体过大。");
    }
    chunks.push(buffer);
  }

  return Buffer.concat(chunks).toString("utf8");
};

const sanitizeOutputName = (outputName: string | undefined, jobId: string): string => {
  const raw = outputName?.trim();
  if (!raw) {
    return `ui-${jobId}`;
  }

  return slugify(path.basename(raw, path.extname(raw))) || `ui-${jobId}`;
};

const resolveSafeFile = (relativePath: string): string | null => {
  const targetPath = path.resolve(projectRoot, relativePath);
  if (!targetPath.startsWith(outRoot) && !targetPath.startsWith(publicRoot)) {
    return null;
  }

  return targetPath;
};

const serveStaticFile = async (
  request: IncomingMessage,
  response: ServerResponse,
  filePath: string
): Promise<void> => {
  try {
    const fileStat = await stat(filePath);
    const extension = path.extname(filePath).toLowerCase();
    const contentType = contentTypes.get(extension) ?? "application/octet-stream";
    const rangeHeader = request.headers.range;

    if (rangeHeader && contentType.startsWith("video/")) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader);
      if (match) {
        const start = Number(match[1]);
        const end = match[2] ? Number(match[2]) : fileStat.size - 1;
        if (start <= end && end < fileStat.size) {
          response.writeHead(206, {
            "Content-Type": contentType,
            "Content-Length": end - start + 1,
            "Content-Range": `bytes ${start}-${end}/${fileStat.size}`,
            "Accept-Ranges": "bytes",
            "Cache-Control": "no-store"
          });
          createReadStream(filePath, {start, end}).pipe(response);
          return;
        }
      }
    }

    response.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": fileStat.size,
      "Cache-Control": "no-store",
      "Accept-Ranges": "bytes"
    });
    createReadStream(filePath).pipe(response);
  } catch (error) {
    sendText(
      response,
      404,
      error instanceof Error ? `文件未找到：${error.message}` : "文件未找到。"
    );
  }
};

const maybeOpenBrowser = (url: string): void => {
  if (process.env.NO_OPEN_BROWSER === "true") {
    return;
  }

  const platform = process.platform;
  if (platform === "darwin") {
    execFile("open", [url], () => undefined);
    return;
  }

  if (platform === "win32") {
    execFile("cmd", ["/c", "start", "", url], () => undefined);
    return;
  }

  execFile("xdg-open", [url], () => undefined);
};

const createJobRecord = (payload: CreateJobPayload): JobRecord => {
  const id = makeJobId();
  const request: JobRecord["request"] = {
    idea: payload.idea.trim(),
    format: payload.format ?? "portrait",
    qualityMode: payload.qualityMode ?? getConfigCached().defaults.qualityMode,
    generateAssets: payload.generateAssets ?? true,
    enableVideo: payload.enableVideo ?? false,
    videoSceneLimit: Math.max(1, Math.min(4, Number(payload.videoSceneLimit ?? 2))),
    outputName: sanitizeOutputName(payload.outputName, id),
    voicePresetId: payload.voicePresetId ?? getConfigCached().defaults.voicePresetId,
    contentPresetId: payload.contentPresetId ?? getConfigCached().defaults.contentPresetId,
    topicTemplateId: payload.topicTemplateId ?? getConfigCached().defaults.topicTemplateId,
    presenterPresetId: payload.presenterPresetId ?? getConfigCached().defaults.presenterPresetId,
    visualStyle: payload.visualStyle,
    domainId: payload.domainId && payload.domainId.length > 0 ? payload.domainId : "senior-life"
  };

  const snapshot = createJobSnapshot({id, request: request as unknown as Record<string, unknown>, initialStatus: "queued"});
  persistJobSnapshot(snapshot);

  return {
    id,
    createdAt: snapshot.createdAt,
    updatedAt: snapshot.updatedAt,
    status: "queued",
    request,
    logs: [],
    snapshot
  };
};

// ── Pipeline runners ──────────────────────────────────────
// Implementation in ./ui-server/pipeline. Deps passed in so the runners
// don't close over module-level state directly — easier to reason about
// and trivially swappable in tests.

const {runJob, runGenerateAssets, runRenderJob, runRegenerateScene, runRewriteVoiceover} =
  createPipelineRunners({setJobStatus, appendLog, finalizeAsBundle, throwIfCancelled, trimJobHistory});

// Bind the resume thunk now that `runJob` exists. Reconcile is then
// kicked off below — its checkpoint scan will invoke this thunk when
// an INFRASTRUCTURE-failed job has a checkpoint on disk; the job
// re-runs from the next milestone instead of from scratch, and the
// retry budget is preserved.
resumeJob = (job, milestone) => {
  void runJob(job, milestone);
};

// Reconcile mid-flight jobs from prior runs + scan checkpoint files
// for resumable infra failures. Lazy/async so ui-server boot is never
// blocked. BP-1 完整修复.
void reconcileAndBackfill();

const requireDraftJob = (jobId: string): JobRecord => {
  const job = jobs.get(jobId);
  if (!job) {
    throw new Error("任务未找到。");
  }

  if (!job.result) {
    throw new Error("当前任务还没有可复核草稿。");
  }

  return job;
};

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? `localhost:${port}`}`);

  // Route clusters — see src/scripts/ui-server/routes/*. Each returns true
  // when it handled the request, false otherwise. The dispatcher short-
  // circuits on the first truthy return so clusters can be reordered
  // without affecting matching semantics.
  // /app/* serves the new Vite-built SPA shell from web/dist/. Order matters:
  // sits before handleStaticPageRoutes so the legacy whitelist regex
  // /^\/[a-zA-Z0-9_-]+\.(css|js)$/ never tries to match /app/* paths.
  if (await handleSpaAppRoutes(request, response, url, {webRoot, serveStaticFile, sendText})) {
    return;
  }
  if (await handleStaticPageRoutes(request, response, url, {webRoot, serveStaticFile, resolveSafeFile, sendText})) {
    return;
  }
  if (await handleWechatLoginRoutes(request, response, url, {sendJson})) {
    return;
  }
  if (await handleAccountRoutes(request, response, url, {sendJson, readRequestBody})) {
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/schedule") {
    const {createScheduleRepo} = await import("../lib/schedule/schedule-repo");
    const repo = createScheduleRepo();
    const filterDomainId = url.searchParams.get("domainId") ?? undefined;

    // Channel Studio: topic carries metadata.domainId; entries inherit it
    // via topic_id. Legacy records without a domainId fall back to
    // senior-life so pre-repositioning data keeps showing up for the
    // default domain.
    const resolveTopicDomain = (t: {metadata: unknown}): string => {
      const md = t.metadata as Record<string, unknown> | null;
      return typeof md?.domainId === "string" ? (md.domainId as string) : "senior-life";
    };

    const allTopicsIncludingConsumed = repo.listTopics();
    // Track topics with EXPLICIT domainId metadata separately from those
    // falling back to "senior-life" — we want linked-job domain to win over
    // the fallback, but lose to an explicit topic domain.
    const explicitTopicDomainById = new Map<string, string>();
    for (const t of allTopicsIncludingConsumed) {
      const md = (t.metadata as Record<string, unknown> | null) ?? null;
      const dom = typeof md?.domainId === "string" ? (md.domainId as string) : null;
      if (dom) explicitTopicDomainById.set(t.id, dom);
    }

    let topics = repo.listTopics({consumed: false});
    let entries = repo.listEntries();

    // D2 (Case 2): entry domain resolution precedence:
    //   1. explicit topic.metadata.domainId
    //   2. linked job's request.domainId (authoritative for legacy topics
    //      whose metadata is null — prevents entry/job split across domains)
    //   3. "senior-life" fallback
    const resolveEntryDomain = (e: {topicId: string; runId?: string | null}): string => {
      const fromTopic = explicitTopicDomainById.get(e.topicId);
      if (fromTopic) return fromTopic;
      const linkedJob = e.runId ? jobs.get(e.runId) : null;
      if (linkedJob?.request.domainId) return linkedJob.request.domainId;
      return "senior-life";
    };

    // `__all__` is the unified overview — skip domain filtering so all
    // verticals' topics/entries merge into one Kanban view.
    if (filterDomainId && filterDomainId !== "__all__") {
      topics = topics.filter((t) => resolveTopicDomain(t) === filterDomainId);
      entries = entries.filter((e) => resolveEntryDomain(e) === filterDomainId);
    }

    sendJson(response, 200, {
      entries,
      topics,
      domainId: filterDomainId
    });
    return;
  }

  // AI topic suggestion (surfaces topic-queue.ts logic to the UI).
  // Default path: LLM-generated with current 节气 + top/bottom performers.
  // Fallback: rule-based templates (patterns + body-part × number) if the
  // LLM call fails (quota / network / schema drift).
  // Query `?mode=rule` forces rule-based for deterministic tests.
  if (request.method === "POST" && url.pathname === "/api/topics/suggest-ai") {
    const body = await readRequestBody(request);
    try {
      const payload = body
        ? (JSON.parse(body) as {limit?: number; mode?: "llm" | "rule"; domainId?: string})
        : {};
      const limit = Math.max(1, Math.min(20, payload.limit ?? 10));
      const mode = payload.mode ?? "llm";
      const domainId = typeof payload.domainId === "string" && payload.domainId.length > 0
        ? payload.domainId
        : "senior-life";

      // Ensure domain registry is populated so topic-queue.ts can resolve it
      await import("../domains/bootstrap");

      // M3-D4: gate AI 建议 on `capabilities.aiTopicSuggestion`. Tier-2
      // domains get a structured skip (not a 400 — the button is already
      // disabled client-side; this is a defense-in-depth check).
      const {resolveDomainProfile: resolveDomForSuggest, hasDomain: hasDom} = await import("../domains");
      if (hasDom(domainId)) {
        const dom = resolveDomForSuggest(domainId);
        if (!dom.capabilities?.aiTopicSuggestion) {
          sendJson(response, 200, {
            created: [],
            count: 0,
            mode: "skipped",
            domainId,
            skipReason: `"${dom.label}"（${dom.id}）尚未开启 AI 建议能力（capabilities.aiTopicSuggestion）。请手动输入主题。`
          });
          return;
        }
      }

      const {createScheduleRepo} = await import("../lib/schedule/schedule-repo");
      const {suggestAiTopics, suggestAiTopicsViaLLM} = await import("../lib/schedule/topic-queue");
      const repo = createScheduleRepo();

      let created: Awaited<ReturnType<typeof suggestAiTopicsViaLLM>> = [];
      let usedFallback = false;
      let fallbackReason: string | null = null;

      if (mode === "llm") {
        try {
          created = await suggestAiTopicsViaLLM(repo, limit, "ark", domainId);
        } catch (llmErr) {
          usedFallback = true;
          fallbackReason = llmErr instanceof Error ? llmErr.message : String(llmErr);
          console.warn("[suggest-ai] LLM failed, falling back to rules:", fallbackReason);
        }
      }
      if (mode === "rule" || created.length === 0) {
        const ruleCreated = suggestAiTopics(repo, limit, domainId);
        if (created.length === 0) created = ruleCreated;
      }

      sendJson(response, 200, {
        created,
        count: created.length,
        mode: usedFallback ? "rule-fallback" : mode,
        domainId,
        fallbackReason
      });
    } catch (err) {
      sendJson(response, 400, {error: err instanceof Error ? err.message : String(err)});
    }
    return;
  }

  // Redo-from-data: for each Bottom-3 video with critical hook failure,
  // propose a reworked topic targeting the same subject with a stronger hook.
  // Gated on `domain.capabilities.redoFromData` — a domain without enough
  // accumulated analytics gets a structured skip (not a 400) so the UI
  // can treat it as a no-op.
  if (request.method === "POST" && url.pathname === "/api/topics/redo-from-data") {
    try {
      const body = await readRequestBody(request);
      const payload = body ? (JSON.parse(body) as {domainId?: string}) : {};
      const domainId = typeof payload.domainId === "string" && payload.domainId.length > 0
        ? payload.domainId
        : "senior-life";

      await import("../domains/bootstrap");
      const {resolveDomainProfile, hasDomain} = await import("../domains");
      if (!hasDomain(domainId)) {
        sendJson(response, 400, {error: `Unknown domain "${domainId}"`});
        return;
      }
      const domain = resolveDomainProfile(domainId);
      if (!domain.capabilities?.redoFromData) {
        sendJson(response, 200, {
          created: [],
          count: 0,
          domainId,
          skippedReason:
            `redo-from-data 需要该垂类的历史分析语料；当前 "${domain.label}"（${domainId}）尚未开启 capabilities.redoFromData。`
        });
        return;
      }

      const {createScheduleRepo} = await import("../lib/schedule/schedule-repo");
      const {proposeRedoFromData} = await import("../lib/schedule/topic-queue");
      const repo = createScheduleRepo();
      const created = proposeRedoFromData(repo);
      sendJson(response, 200, {created, count: created.length, domainId});
    } catch (err) {
      sendJson(response, 400, {error: err instanceof Error ? err.message : String(err)});
    }
    return;
  }

  // ── Delete a topic from 热点池 ──────────────────────────────
  // DELETE /api/topics/:id — removes a topic from the pool. Refuses when a
  // non-final schedule entry still references it (schedule-repo.deleteTopic
  // enforces that invariant) so we never strand an in-flight pipeline.
  if (request.method === "DELETE" && /^\/api\/topics\/[^/]+$/.test(url.pathname)) {
    const topicId = url.pathname.split("/")[3];
    try {
      const {createScheduleRepo} = await import("../lib/schedule/schedule-repo");
      const repo = createScheduleRepo();
      const topic = repo.getTopic(topicId);
      if (!topic) {
        sendJson(response, 404, {error: "选题未找到。"});
        return;
      }
      repo.deleteTopic(topicId);
      sendJson(response, 200, {ok: true});
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // `Cannot delete topic …` from the repo guard → 409 so the UI can show a
      // precise "先删除关联的排期条目" toast instead of a generic 500.
      const conflict = msg.startsWith("Cannot delete topic");
      sendJson(response, conflict ? 409 : 500, {error: msg});
    }
    return;
  }

  // ── Delete a schedule entry ─────────────────────────────────
  // DELETE /api/schedule/:id — hard-deletes the entry row and its state log.
  // `repo.deleteEntry` refuses in-flight statuses (generating/publishing) so
  // we surface that as 409. For `pending/ready/scheduled/failed/published` we
  // delete immediately; any still-running linked job is untouched (operator
  // can delete that separately via DELETE /api/jobs/:id).
  if (request.method === "DELETE" && /^\/api\/schedule\/[^/]+$/.test(url.pathname)) {
    const entryId = url.pathname.split("/")[3];
    try {
      const {createScheduleRepo} = await import("../lib/schedule/schedule-repo");
      const repo = createScheduleRepo();
      const entry = repo.getEntry(entryId);
      if (!entry) {
        sendJson(response, 404, {error: "排期条目未找到。"});
        return;
      }
      repo.deleteEntry(entryId);
      sendJson(response, 200, {ok: true});
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const conflict = msg.startsWith("Cannot delete in-flight entry");
      sendJson(response, conflict ? 409 : 500, {error: msg});
    }
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/schedule/add") {
    const body = await readRequestBody(request);
    const {createScheduleRepo} = await import("../lib/schedule/schedule-repo");
    const {addManualTopic} = await import("../lib/schedule/topic-queue");
    const repo = createScheduleRepo();
    try {
      const payload = JSON.parse(body) as {
        idea?: string; at?: string; slot?: string;
        priority?: number; tier?: string | null;
      };
      if (!payload.idea || !payload.at) {
        sendJson(response, 400, {error: "missing idea or at"});
        return;
      }
      const topic = addManualTopic(repo, payload.idea, {
        priority: payload.priority ?? 5,
        tier: (payload.tier as "S" | "A" | "B" | null) ?? null,
      });
      const entry = repo.createEntry({
        topicId: topic.id,
        idea: payload.idea,
        scheduledAt: new Date(payload.at).toISOString(),
        timeslot: (payload.slot as "morning" | "noon" | "evening" | "custom") ?? "custom",
      });
      sendJson(response, 200, {topic, entry});
    } catch (err) {
      sendJson(response, 400, {error: err instanceof Error ? err.message : String(err)});
    }
    return;
  }

  // Housekeeping: delete `failed` entries older than 24h so 异常 column doesn't
  // accumulate forever. Only entries in final `failed` state are touched.
  if (request.method === "POST" && url.pathname === "/api/schedule/purge-stale-failed") {
    try {
      const {createScheduleRepo} = await import("../lib/schedule/schedule-repo");
      const repo = createScheduleRepo();
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const failed = repo.listEntries({status: "failed"}).filter((e) => e.updatedAt < cutoff);
      let purgedEntries = 0;
      for (const e of failed) {
        try {
          repo.deleteEntry(e.id);
          purgedEntries += 1;
        } catch (err) {
          console.warn(`purge-stale-failed skip ${e.id}:`, err instanceof Error ? err.message : err);
        }
      }
      sendJson(response, 200, {purgedEntries, cutoff});
    } catch (err) {
      sendJson(response, 500, {error: err instanceof Error ? err.message : String(err)});
    }
    return;
  }

  // Review-drawer approval: ready → scheduled. Metadata edits (displayTitle /
  // fullTitle / hashtags / description) are persisted to the bundle manifest
  // if one exists, so the eventual publisher picks up the approved values.
  if (request.method === "POST" && /^\/api\/schedule\/[^/]+\/approve$/.test(url.pathname)) {
    const entryId = url.pathname.split("/")[3];
    const body = await readRequestBody(request);
    const {createScheduleRepo} = await import("../lib/schedule/schedule-repo");
    const repo = createScheduleRepo();
    try {
      const payload = body
        ? (JSON.parse(body) as {
            displayTitle?: string;
            fullTitle?: string;
            hashtags?: string[];
            description?: string;
            wechatTitle?: string;
            /** A6: publish window (ISO-8601). When set, overrides entry.scheduledAt. */
            scheduledAt?: string;
          })
        : {};
      const entry = repo.getEntry(entryId);
      if (!entry) { sendJson(response, 404, {error: "entry not found"}); return; }
      if (entry.bundleDir && (payload.displayTitle || payload.fullTitle || payload.hashtags || payload.description)) {
        await patchBundleManifest(entry.bundleDir, payload).catch((err) => {
          console.warn("patchBundleManifest failed:", err);
        });
      }
      const wechatTitle = payload.wechatTitle ?? payload.displayTitle ?? payload.fullTitle ?? entry.wechatTitle;
      const patch: Record<string, unknown> = {wechatTitle: wechatTitle ?? null};
      if (payload.scheduledAt) {
        const parsed = new Date(payload.scheduledAt);
        if (Number.isNaN(parsed.getTime())) {
          sendJson(response, 400, {error: `invalid scheduledAt: ${payload.scheduledAt}`});
          return;
        }
        patch.scheduledAt = parsed.toISOString();
      }
      const updated = repo.transition(entryId, "scheduled", patch, "ui review approve");
      sendJson(response, 200, {entry: updated});
    } catch (err) {
      sendJson(response, 400, {error: err instanceof Error ? err.message : String(err)});
    }
    return;
  }

  // Assist-upload (D5): launches the WeChat desktop publish page in a
  // persistent Playwright context, pre-fills the form from the bundle
  // manifest, and STOPS before the publish button so the operator can
  // eyeball + click manually. Never clicks publish itself. Risk = 0.
  //
  // Server transitions entry to "publishing" synchronously so the UI
  // reflects state immediately, then fires driveUpload() fire-and-forget.
  // If the driver fails to launch we roll back to the previous status.
  if (request.method === "POST" && /^\/api\/schedule\/[^/]+\/assist-upload$/.test(url.pathname)) {
    const entryId = url.pathname.split("/")[3];
    const {createScheduleRepo} = await import("../lib/schedule/schedule-repo");
    const repo = createScheduleRepo();
    try {
      const entry = repo.getEntry(entryId);
      if (!entry) { sendJson(response, 404, {error: "entry not found"}); return; }
      if (!["ready", "scheduled", "publishing"].includes(entry.status)) {
        sendJson(response, 400, {error: `entry status "${entry.status}" cannot be uploaded (expect ready/scheduled/publishing)`});
        return;
      }

      // Resolve bundle dir: prefer entry.bundleDir, else derive from job
      // manifest. Only honor job.result.manifestPath if it actually points
      // at a publish bundle (manifest.json) — legacy jobs stored the assets
      // json path under the same field, which would resolve to /out and
      // make the UI look up the nonexistent /out/manifest.json.
      let bundleDir = entry.bundleDir;
      if (!bundleDir && entry.runId) {
        const job = jobs.get(entry.runId);
        const manifestPath = job?.result?.manifestPath;
        if (manifestPath && path.basename(manifestPath) === "manifest.json") {
          bundleDir = path.dirname(manifestPath);
        }
      }
      if (!bundleDir) {
        sendJson(response, 400, {
          error: "此条目没有完整的发布包（publish bundle）。请先用 CLI 生成成片：npm run produce -- \"" + entry.idea + "\" --format portrait"
        });
        return;
      }
      const manifestPath = path.join(bundleDir, "manifest.json");
      let manifest: {files?: {video?: string; coverPrimary?: string}; publish?: {displayTitle?: string; fullTitle?: string; description?: string; hashtags?: string[]}};
      try {
        manifest = JSON.parse(await readFile(manifestPath, "utf8"));
      } catch {
        sendJson(response, 400, {
          error: `发布包残缺：${bundleDir} 下缺少 manifest.json。请重新运行 npm run produce 生成完整发布包。`
        });
        return;
      }
      const videoRel = manifest.files?.video;
      const coverRel = manifest.files?.coverPrimary;
      if (!videoRel || !coverRel) {
        sendJson(response, 400, {error: "manifest missing video or coverPrimary"});
        return;
      }
      const bundle = {
        videoPath: path.resolve(bundleDir, videoRel),
        coverPath: path.resolve(bundleDir, coverRel),
        displayTitle: manifest.publish?.displayTitle ?? entry.wechatTitle ?? entry.idea,
        fullTitle: manifest.publish?.fullTitle ?? entry.wechatTitle ?? entry.idea,
        description: manifest.publish?.description ?? "",
        hashtags: manifest.publish?.hashtags ?? [],
        // Pass scheduled time through so driver can switch to 定时发表 + fill
        // datetime. Driver silently skips if time is within 10 min (WeChat rule).
        scheduledAt: entry.scheduledAt,
      };

      // Transition to publishing now so UI flips immediately.
      const prevStatus = entry.status;
      if (prevStatus !== "publishing") {
        repo.transition(entryId, "publishing", {}, "assist-upload started");
      }

      // Fire driveUpload async. Never block the HTTP response.
      void (async () => {
        try {
          const {driveUpload} = await import("../lib/wechat/upload-driver");
          // Pipe debug screenshots into the bundleDir so the next selector
          // drift is trivial to diagnose (no need to re-run the pipeline).
          const result = await driveUpload(bundle, {autoSubmit: false, debugDumpDir: entry.bundleDir ?? undefined});

          // B-B: driver returned failure (e.g. cookie expired, DOM selector
          // stale, video upload 500'd inside WeChat). The previous code only
          // did `console.warn`, leaving the entry rotting in `publishing`
          // forever — user-visible symptom of "投放不了". Flip it to failed
          // so 总览 surfaces a retry action and the reason shows in the card.
          if (!result.success) {
            console.warn(`[assist-upload ${entryId}] driver reported failure:`, result.error);
            try {
              const latest = repo.getEntry(entryId);
              if (latest?.status === "publishing") {
                repo.transition(entryId, "failed", {
                  failureReason: `发布助手失败：${result.error ?? "unknown driver error"}`,
                }, "assist-upload failed");
                bus.emit({type: "stats", totals: summarize([...jobs.values()].map((j) => j.snapshot))});
              }
            } catch (dbErr) {
              console.error(`[assist-upload ${entryId}] could not mark failed:`, dbErr);
            }
            return;
          }

          // B-C: driver succeeded but form was only pre-filled (autoSubmit=false,
          // the default risk-0 mode). The browser window is still open waiting
          // for the operator to click 发布 in WeChat. There is no further code
          // that moves this entry — the user closes the loop from 总览 via the
          // "标记已发布" button. Emit an SSE breadcrumb + console line so the
          // dashboard can refresh + optionally show a guidance toast.
          if (result.success && !result.submitted) {
            console.log(`[assist-upload ${entryId}] form pre-filled; awaiting manual 发布 click + 标记已发布 on 总览`);
            // Fire a stats tick so dashboard.js's scheduleRefresh() picks up
            // the next poll and redraws the publishing card with the new CTA.
            bus.emit({type: "stats", totals: summarize([...jobs.values()].map((j) => j.snapshot))});
          }
        } catch (err) {
          console.error(`[assist-upload ${entryId}] driver crashed:`, err);
          try {
            const latest = repo.getEntry(entryId);
            if (latest?.status === "publishing") {
              repo.transition(entryId, "failed", {
                failureReason: `assist-upload crashed: ${err instanceof Error ? err.message : String(err)}`,
              }, "assist-upload crashed");
              bus.emit({type: "stats", totals: summarize([...jobs.values()].map((j) => j.snapshot))});
            }
          } catch {}
        }
      })();

      sendJson(response, 202, {started: true, bundleDir, prevStatus});
    } catch (err) {
      sendJson(response, 400, {error: err instanceof Error ? err.message : String(err)});
    }
    return;
  }

  // Review-drawer rejection: ready → pending with a reason that encodes the
  // user's intent (rewrite-script / regenerate-visuals). The pipeline will read
  // this reason on next generation to decide which stages to re-run.
  if (request.method === "POST" && /^\/api\/schedule\/[^/]+\/reject$/.test(url.pathname)) {
    const entryId = url.pathname.split("/")[3];
    const body = await readRequestBody(request);
    const {createScheduleRepo} = await import("../lib/schedule/schedule-repo");
    const repo = createScheduleRepo();
    try {
      const payload = body
        ? (JSON.parse(body) as {mode?: "rewrite-script" | "regenerate-visuals"; reason?: string})
        : {};
      const mode = payload.mode ?? "rewrite-script";
      const reason = payload.reason ? `${mode}: ${payload.reason}` : `review rejected: ${mode}`;
      const updated = repo.transition(entryId, "pending", {failureReason: reason}, reason);
      sendJson(response, 200, {entry: updated});
    } catch (err) {
      sendJson(response, 400, {error: err instanceof Error ? err.message : String(err)});
    }
    return;
  }

  // WeChat login routes served by handleWechatLoginRoutes (above).

  // BP-8 急救 sprint — operator-driven revival of exhausted (retry=3) failed
  // entries. UI surfaces this as a "再给 3 次重试" button on every failed
  // card. The repo resets retry_count to 0 and transitions failed → pending,
  // letting AutoScheduler pick it up afresh.
  {
    const reviveMatch = /^\/api\/schedule\/([^/]+)\/revive$/.exec(url.pathname);
    if (request.method === "POST" && reviveMatch) {
      const entryId = decodeURIComponent(reviveMatch[1] ?? "");
      if (!entryId) {
        sendJson(response, 400, {error: "missing entry id"});
        return;
      }
      try {
        const {createScheduleRepo} = await import("../lib/schedule/schedule-repo");
        const repo = createScheduleRepo();
        const entry = repo.reviveEntry(entryId, "operator clicked 再给 3 次重试");
        sendJson(response, 200, {entry, message: "已重置重试次数 → 待生成"});
      } catch (err) {
        sendJson(response, 400, {
          error: err instanceof Error ? err.message : "revive failed"
        });
      }
      return;
    }

    const abandonMatch = /^\/api\/schedule\/([^/]+)\/abandon$/.exec(url.pathname);
    if (request.method === "POST" && abandonMatch) {
      const entryId = decodeURIComponent(abandonMatch[1] ?? "");
      if (!entryId) {
        sendJson(response, 400, {error: "missing entry id"});
        return;
      }
      try {
        const {createScheduleRepo} = await import("../lib/schedule/schedule-repo");
        const repo = createScheduleRepo();
        const entry = repo.abandonEntry(entryId, "operator clicked 永久放弃");
        sendJson(response, 200, {entry, message: "已永久放弃，自动重试已禁用"});
      } catch (err) {
        sendJson(response, 400, {
          error: err instanceof Error ? err.message : "abandon failed"
        });
      }
      return;
    }
  }

  if (request.method === "POST" && url.pathname === "/api/schedule/publish") {
    const body = await readRequestBody(request);
    const {createScheduleRepo} = await import("../lib/schedule/schedule-repo");
    const repo = createScheduleRepo();
    try {
      const payload = JSON.parse(body) as {id?: string; feedId?: string; wechatTitle?: string; fail?: string};
      if (!payload.id) {
        sendJson(response, 400, {error: "missing id"});
        return;
      }
      if (payload.fail) {
        const u = repo.transition(payload.id, "failed", {failureReason: payload.fail}, "ui manual fail");
        sendJson(response, 200, {entry: u});
        return;
      }
      if (!payload.feedId) {
        sendJson(response, 400, {error: "missing feedId or fail"});
        return;
      }
      // Fix #4: validate feedId format. WeChat 视频号 feedIds are 15-20 digits
      // of hex-like content (e.g. 14902195528250296492). The dashboard.js
      // prompt already validates 15-20 digits client-side, but the API was
      // accepting arbitrary strings — leading to silent analytics failures
      // when a typo'd feedId got stored and later used to pull stats.
      // Accept pure digits (WeChat standard) OR hex-ish 15-64 char IDs for
      // compatibility with other channel IDs the system might receive.
      const fidTrim = payload.feedId.trim();
      const fidPattern = /^[0-9a-zA-Z_-]{5,64}$/;
      if (!fidPattern.test(fidTrim)) {
        sendJson(response, 400, {
          error: `feedId 格式不合法："${fidTrim.slice(0, 80)}"。应为 5-64 位的字母/数字/下划线/短横线（WeChat feedId 通常是 15-20 位纯数字）。`,
        });
        return;
      }
      const u = repo.transition(
        payload.id,
        "published",
        {feedId: fidTrim, wechatTitle: payload.wechatTitle ?? null, publishedAt: new Date().toISOString()},
        "ui manual publish"
      );
      sendJson(response, 200, {entry: u});
    } catch (err) {
      sendJson(response, 400, {error: err instanceof Error ? err.message : String(err)});
    }
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/config") {
    sendJson(response, 200, {
      ...getConfigCached(),
      // upcomingEvents is dynamic (changes daily) — always compute fresh
      upcomingEvents: getUpcomingEvents(5),
      isBusy: getRunningJobCount() >= MAX_CONCURRENT_JOBS,
      runningJobCount: getRunningJobCount(),
      maxConcurrentJobs: MAX_CONCURRENT_JOBS
    });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/jobs") {
    const filterDomainId = url.searchParams.get("domainId") ?? undefined;
    let jobSummaries = getJobSummaries();
    // `__all__` is the unified overview — bypass domain filtering so every
    // vertical's jobs appear side-by-side in one Kanban view.
    if (filterDomainId && filterDomainId !== "__all__") {
      // D2 (Case 2): align job domain with the linked topic/entry so job
      // and entry cards end up in the SAME Kanban column. Without this, a
      // job whose topic was inferred to retirement-life but whose stale
      // request.domainId says senior-life would split across two domains —
      // the 审核 button would show under senior-life but the reviewable
      // entry lives under retirement-life, so `resolveReviewItem` can never
      // find it. Precedence: linked topic metadata > job.request.domainId.
      const {createScheduleRepo} = await import("../lib/schedule/schedule-repo");
      const repo = createScheduleRepo();
      const allTopics = repo.listTopics();
      const topicDomainById = new Map<string, string>();
      for (const t of allTopics) {
        const md = t.metadata as Record<string, unknown> | null;
        const dom = typeof md?.domainId === "string" ? (md.domainId as string) : null;
        if (dom) topicDomainById.set(t.id, dom);
      }
      const allEntries = repo.listEntries();
      const entryTopicByRunId = new Map<string, string>();
      for (const e of allEntries) {
        if (e.runId) entryTopicByRunId.set(e.runId, e.topicId);
      }
      const resolveJobDomain = (job: (typeof jobSummaries)[number]): string => {
        const linkedTopicId = entryTopicByRunId.get(job.id);
        const fromTopic = linkedTopicId ? topicDomainById.get(linkedTopicId) : undefined;
        return fromTopic ?? job.request.domainId ?? "senior-life";
      };
      jobSummaries = jobSummaries.filter((job) => resolveJobDomain(job) === filterDomainId);
    }
    sendJson(response, 200, {
      jobs: jobSummaries.map((job) => toClientJob(job)),
      domainId: filterDomainId
    });
    return;
  }

  // ── Channel Studio domain registry ────────────────────────
  // Exposes the list of installed DomainProfiles so the UI can drive its
  // domain selector and scope plan-generation requests. The response
  // intentionally omits heavy structures (compliance rule bodies, full
  // hook dictionaries) — clients that need them can call /api/domains/:id.
  if (request.method === "GET" && url.pathname === "/api/domains") {
    const {listDomains} = await import("../domains");
    await import("../domains/bootstrap");
    const domains = listDomains().map((d) => ({
      id: d.id,
      label: d.label,
      englishLabel: d.englishLabel,
      description: d.description,
      topicTemplateCount: d.topicTemplates.length,
      safeTopicCount: d.topicTemplates.filter((t) => t.riskLevel === "safe").length,
      blockedTopicCount: d.topicTemplates.filter((t) => t.riskLevel === "blocked").length,
      complianceRuleCount: d.complianceProfile.rules.length,
      hashtagExamples: d.hashtagExamples,
      defaultTopicTemplateId: d.defaultTopicTemplateId,
      capabilities: {
        redoFromData: d.capabilities?.redoFromData ?? false,
        hasAnalyticsDashboard: d.capabilities?.hasAnalyticsDashboard ?? false,
        aiTopicSuggestion: d.capabilities?.aiTopicSuggestion ?? false,
        llmTopicClassifier: d.capabilities?.llmTopicClassifier ?? false,
        // BP-12 M3+ rollout (产品决定 ③): growth-path chip data for the
        // DomainSelector. Omit if neither is set (UI hides the chip).
        ...(d.capabilities?.publishedSampleCount !== undefined && {
          publishedSampleCount: d.capabilities.publishedSampleCount
        }),
        ...(d.capabilities?.growthTier !== undefined && {
          growthTier: d.capabilities.growthTier
        })
      }
    }));
    sendJson(response, 200, {domains});
    return;
  }

  // ── Analytics snapshot (Task 6 dashboard) ─────────────────
  if (request.method === "GET" && url.pathname === "/api/analytics") {
    const snapPath = path.resolve("data_analysis/analytics/snapshot-latest.json");
    try {
      const raw = await readFile(snapPath, "utf8");
      response.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      response.end(raw);
    } catch {
      sendJson(response, 200, {available: false, reason: "snapshot-latest.json 不存在，请先运行 `npm run analytics:diagnose`"});
    }
    return;
  }

  // ── Analytics data download ────────────────────────────────
  // 支持 4 种导出:
  //   snapshot.json       —— 完整三层快照(含 diagnoses + patterns + overlayActions)
  //   all-videos.csv     —— 19 条视频扁平表(phase1 已生成的 per-video.csv)
  //   brief.md           —— 当天运营简报
  //   video/<feedId>.json —— 单个视频的完整诊断(含 buckets/sceneAlignment/rootCauses)
  //   video/<feedId>.csv  —— 单个视频的扁平 CSV: 顶部 metrics 行 + 留存桶明细
  // 所有路径都走 Content-Disposition: attachment,浏览器直接触发下载。
  if (request.method === "GET" && url.pathname.startsWith("/api/analytics/download")) {
    const sendDownload = (content: string | Buffer, filename: string, mime: string): void => {
      response.writeHead(200, {
        "Content-Type": `${mime}; charset=utf-8`,
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      });
      response.end(content);
    };
    try {
      // /api/analytics/download/video/<feedId>[?format=csv]
      const videoMatch = url.pathname.match(/^\/api\/analytics\/download\/video\/([0-9]+)$/);
      if (videoMatch) {
        const feedId = videoMatch[1];
        const diagPath = path.resolve(`data_analysis/analytics/diagnoses/${feedId}.json`);
        const raw = await readFile(diagPath, "utf8").catch(() => null);
        if (!raw) { sendJson(response, 404, {error: `找不到视频 ${feedId} 的诊断文件`}); return; }
        const format = url.searchParams.get("format") ?? "json";
        if (format === "csv") {
          const diag = JSON.parse(raw) as {
            feedId: string; title: string; publishedAt: string; durationSec: number;
            views: number; completionRate: number; shareRate: number; skipRate: number;
            buckets?: Array<{sec: number; rate: number; dropFromPrev: number | null; attributedLayer: string | null}>;
          };
          // 第一段:主要 metrics(1 行)
          // 第二段:留存桶(一行一 bucket) —— Excel 能直接做成留存曲线
          const csvLines: string[] = [
            "section,feedId,title,publishedAt,durationSec,views,completionRate,shareRate,skipRate",
            [
              "metrics",
              csvCell(diag.feedId), csvCell(diag.title), csvCell(diag.publishedAt),
              String(diag.durationSec), String(diag.views),
              String(diag.completionRate), String(diag.shareRate), String(diag.skipRate)
            ].join(","),
            "",
            "bucket_index,bucket_sec,retention,drop_from_prev,attributed_layer"
          ];
          for (const [i, b] of (diag.buckets ?? []).entries()) {
            csvLines.push([
              String(i), String(b.sec), String(b.rate),
              b.dropFromPrev == null ? "" : String(b.dropFromPrev),
              b.attributedLayer ?? ""
            ].join(","));
          }
          sendDownload("\uFEFF" + csvLines.join("\n"), `video-${feedId}.csv`, "text/csv");
          return;
        }
        sendDownload(raw, `video-${feedId}.json`, "application/json");
        return;
      }
      // /api/analytics/download?type=snapshot|all-videos|brief&format=csv|json|md
      const type = url.searchParams.get("type") ?? "snapshot";
      const format = url.searchParams.get("format") ?? (type === "all-videos" ? "csv" : type === "brief" ? "md" : "json");
      if (type === "snapshot") {
        const raw = await readFile(path.resolve("data_analysis/analytics/snapshot-latest.json"), "utf8").catch(() => null);
        if (!raw) { sendJson(response, 404, {error: "snapshot-latest.json 不存在,请先跑分析"}); return; }
        const stamp = new Date().toISOString().slice(0, 10);
        sendDownload(raw, `analytics-snapshot-${stamp}.json`, "application/json");
        return;
      }
      if (type === "all-videos" && format === "csv") {
        const raw = await readFile(path.resolve("data_analysis/phase1/per-video.csv"), "utf8").catch(() => null);
        if (!raw) { sendJson(response, 404, {error: "per-video.csv 不存在,请先跑 phase1-report"}); return; }
        const stamp = new Date().toISOString().slice(0, 10);
        // 加 BOM 让 Excel 正确识别 UTF-8 中文
        sendDownload("\uFEFF" + raw, `all-videos-${stamp}.csv`, "text/csv");
        return;
      }
      if (type === "all-videos" && format === "json") {
        const raw = await readFile(path.resolve("data_analysis/phase1/per-video.json"), "utf8").catch(() => null);
        if (!raw) { sendJson(response, 404, {error: "per-video.json 不存在,请先跑 phase1-report"}); return; }
        const stamp = new Date().toISOString().slice(0, 10);
        sendDownload(raw, `all-videos-${stamp}.json`, "application/json");
        return;
      }
      if (type === "brief") {
        const raw = await readFile(path.resolve("data_analysis/analytics/brief-latest.md"), "utf8").catch(() => null);
        if (!raw) { sendJson(response, 404, {error: "brief-latest.md 不存在,请先跑 analytics:diagnose"}); return; }
        const stamp = new Date().toISOString().slice(0, 10);
        sendDownload(raw, `analytics-brief-${stamp}.md`, "text/markdown");
        return;
      }
      sendJson(response, 400, {error: `unknown type="${type}" format="${format}"`});
    } catch (err) {
      sendJson(response, 500, {error: err instanceof Error ? err.message : "导出失败"});
    }
    return;
  }

  // Closed-loop toggle: UI checkbox → writes overlay.json → overlay-reader
  // detects mtime change → scoreHook bias updates on next plan generation.
  if (request.method === "PATCH" && /^\/api\/analytics\/overlay\/[^/]+$/.test(url.pathname)) {
    const actionId = decodeURIComponent(url.pathname.split("/").pop() ?? "");
    const body = await readRequestBody(request);
    const overlayPath = path.resolve("data_analysis/analytics/optimization-overlay.json");
    try {
      const payload = JSON.parse(body || "{}") as {status?: "proposed" | "applied" | "dismissed"};
      const newStatus = payload.status;
      if (!newStatus || !["proposed", "applied", "dismissed"].includes(newStatus)) {
        sendJson(response, 400, {error: "status must be proposed / applied / dismissed"});
        return;
      }
      let doc: {actions?: Array<{id: string; status: string}>; [k: string]: unknown};
      try {
        doc = JSON.parse(await readFile(overlayPath, "utf8")) as typeof doc;
      } catch {
        sendJson(response, 404, {error: "optimization-overlay.json not found"});
        return;
      }
      const action = doc.actions?.find((a) => a.id === actionId);
      if (!action) { sendJson(response, 404, {error: `action not found: ${actionId}`}); return; }
      action.status = newStatus;
      await writeFile(overlayPath, JSON.stringify(doc, null, 2) + "\n", "utf8");
      sendJson(response, 200, {action});
    } catch (err) {
      sendJson(response, 400, {error: err instanceof Error ? err.message : String(err)});
    }
    return;
  }

  // ── Unified event stream (Command Center) ─────────────────
  // A single multiplexed SSE feed. On connect the server replays the
  // current snapshot of every job + a stats tick, so reconnecting or
  // reloading the page always boots with the full picture.
  if (request.method === "GET" && url.pathname === "/api/events") {
    attachSSEClient(request, response, {
      replay: (): BusEvent[] => {
        const records = getJobSummaries();
        records.forEach((job) => snapshotWithArtifacts(job));
        const events: BusEvent[] = records.map((job) => ({
          type: "job.snapshot",
          job: toClientJob(job) as Record<string, unknown>
        }));
        events.push({type: "stats", totals: summarize(records.map((j) => j.snapshot))});
        return events;
      }
    });
    return;
  }

  // ── Full snapshot replay (non-SSE fallback) ───────────────
  if (request.method === "GET" && url.pathname === "/api/snapshot") {
    const records = getJobSummaries();
    records.forEach((job) => snapshotWithArtifacts(job));
    sendJson(response, 200, {
      jobs: records.map((job) => toClientJob(job)),
      totals: summarize(records.map((j) => j.snapshot))
    });
    return;
  }

  // ── Persisted jobs index (includes ones purged from memory) ──
  if (request.method === "GET" && url.pathname === "/api/jobs/archive") {
    const all = await listPersistedJobs();
    sendJson(response, 200, {jobs: all});
    return;
  }

  if (request.method === "GET" && url.pathname.startsWith("/api/jobs/")) {
    const jobId = url.pathname.split("/").pop() ?? "";
    const job = jobs.get(jobId);
    if (!job) {
      sendJson(response, 404, {error: "任务未找到。"});
      return;
    }

    sendJson(response, 200, toClientJob(job));
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/jobs") {
    if (getRunningJobCount() >= MAX_CONCURRENT_JOBS) {
      sendJson(response, 409, {
        error: `已达到最大并行任务数 (${MAX_CONCURRENT_JOBS})，请等待后再提交。`
      });
      return;
    }

    try {
      const rawBody = await readRequestBody(request);
      const payload = JSON.parse(rawBody) as CreateJobPayload;

      if (!payload.idea?.trim()) {
        sendJson(response, 400, {error: "请输入视频主题或 prompt。"});
        return;
      }

      // D1 (Case 1): `__all__` is a READ-ONLY monitoring pseudo-domain.
      // Hero submissions (new topic → new job) from __all__ are rejected
      // server-side; the client also blocks them but we defend here too.
      // Topic-promotion (consumeTopicId) and entry-regeneration
      // (existingEntryId) paths are still allowed from __all__ because
      // those carry their own domain context.
      const isAllOverview = payload.domainId === "__all__";
      const isHeroSubmit = !payload.existingEntryId && !payload.consumeTopicId;
      if (isAllOverview && isHeroSubmit) {
        sendJson(response, 400, {
          error: "「全部垂类」为只读监控模式，无法直接创作。请先切换到具体垂类。",
          code: "READONLY_OVERVIEW"
        });
        return;
      }

      // Domain inference: if no domainId (or "__all__" on a topic-promotion
      // path), infer from the idea. When the caller supplies an explicit
      // domainId we honour it but attach a mismatch warning if it
      // contradicts a high-confidence inference.
      await import("../domains/bootstrap");
      const {listDomains, DEFAULT_DOMAIN_ID} = await import("../domains");
      const {inferDomainFromIdea} = await import("../lib/domain-inference");
      const inference = inferDomainFromIdea(payload.idea, listDomains(), DEFAULT_DOMAIN_ID);

      const explicitDomain = payload.domainId && payload.domainId !== "__all__" ? payload.domainId : undefined;
      const resolvedDomainId = explicitDomain ?? inference.domainId;
      payload.domainId = resolvedDomainId;

      const mismatchWarning = explicitDomain && explicitDomain !== inference.domainId && inference.confidence >= 0.5
        ? {
            userPicked: explicitDomain,
            suggested: inference.domainId,
            confidence: inference.confidence,
            reason: inference.topReason
          }
        : null;

      const job = createJobRecord(payload);
      jobs.set(job.id, job);

      // A4: Unify Hero → Entry. Every POST /api/jobs now ensures a ScheduleEntry
      // exists and is linked via runId. Branches:
      //   existingEntryId → reuse entry, just attach runId
      //   consumeTopicId  → mark topic consumed, reuse-or-create entry for it
      //   otherwise       → auto-create manual topic + entry (the Hero path)
      // All repo errors are warnings — jobs still run even if the DB is down.
      try {
        const {createScheduleRepo} = await import("../lib/schedule/schedule-repo");
        const repo = createScheduleRepo();
        const scheduledAtIso = payload.scheduledAt ?? nowIso();

        if (payload.existingEntryId) {
          const existing = repo.getEntry(payload.existingEntryId);
          if (existing && existing.status !== "published") {
            // Regeneration path: if the entry already reached ready/scheduled,
            // roll it back to pending so the syncEntryForJob mirror can walk
            // pending → generating → ready again. Also clear the stale
            // bundleDir so the produced bundle doesn't get overwritten in
            // place by a half-failure.
            if (existing.status === "ready" || existing.status === "scheduled") {
              try {
                repo.transition(existing.id, "pending", {bundleDir: null}, `regenerate for job ${job.id}`);
              } catch (err) {
                console.warn("regenerate transition failed (non-fatal):", err instanceof Error ? err.message : err);
              }
            }
            repo.setEntryRunId(existing.id, job.id);
            job.entryId = existing.id;
          }
        } else if (payload.consumeTopicId) {
          repo.markTopicConsumed(payload.consumeTopicId);
          const existing = repo.findActiveEntryByTopicId(payload.consumeTopicId);
          if (existing) {
            repo.setEntryRunId(existing.id, job.id);
            job.entryId = existing.id;
          } else {
            const entry = repo.createEntry({
              topicId: payload.consumeTopicId,
              idea: payload.idea.trim(),
              scheduledAt: scheduledAtIso
            });
            repo.setEntryRunId(entry.id, job.id);
            job.entryId = entry.id;
          }
        } else {
          const topic = repo.createTopic({idea: payload.idea.trim(), source: "manual"});
          repo.markTopicConsumed(topic.id);
          const entry = repo.createEntry({
            topicId: topic.id,
            idea: payload.idea.trim(),
            scheduledAt: scheduledAtIso
          });
          repo.setEntryRunId(entry.id, job.id);
          job.entryId = entry.id;
        }
      } catch (err) {
        console.warn("ensureEntryForJob failed (non-fatal):", err instanceof Error ? err.message : err);
      }

      void runJob(job);

      sendJson(response, 202, {
        job: toClientJob(job),
        domainInference: {
          used: resolvedDomainId,
          inferred: inference.domainId,
          confidence: Number(inference.confidence.toFixed(3)),
          reason: inference.topReason,
          ranking: inference.ranking.slice(0, 3)
        },
        domainMismatch: mismatchWarning
      });
      return;
    } catch (error) {
      sendJson(response, 400, {
        error: error instanceof Error ? error.message : "无效的请求体。"
      });
      return;
    }
  }

  const sceneMatch = /^\/api\/jobs\/([^/]+)\/scenes\/([^/]+)$/.exec(url.pathname);
  if (sceneMatch && request.method === "PATCH") {
    try {
      const [, jobId, sceneId] = sceneMatch;
      const job = requireDraftJob(jobId);
      const rawBody = await readRequestBody(request);
      const payload = JSON.parse(rawBody) as ScenePatchPayload;
      const currentResult = job.result;
      if (!currentResult) {
        throw new Error("当前任务还没有可复核草稿。");
      }

      job.result = await updateDraftScene(currentResult, decodeURIComponent(sceneId), payload, job.trace);
      job.result.videoPath = undefined;
      setJobStatus(job, "review_ready");
      job.error = undefined;
      appendLog(job, `已保存场景修改：${decodeURIComponent(sceneId)}`);

      sendJson(response, 200, {
        job: toClientJob(job)
      });
      return;
    } catch (error) {
      sendJson(response, 400, {
        error: error instanceof Error ? error.message : "无效的请求体。"
      });
      return;
    }
  }

  const regenerateMatch = /^\/api\/jobs\/([^/]+)\/scenes\/([^/]+)\/regenerate$/.exec(url.pathname);
  if (regenerateMatch && request.method === "POST") {
    if (isJobRunning(regenerateMatch[1])) {
      sendJson(response, 409, {
        error: "该任务正在执行中，请等待完成后再重生成场景。"
      });
      return;
    }

    try {
      const [, jobId, sceneId] = regenerateMatch;
      const job = requireDraftJob(jobId);
      const currentResult = job.result;
      if (!currentResult) {
        throw new Error("当前任务还没有可复核草稿。");
      }
      const rawBody = await readRequestBody(request);
      if (rawBody.trim()) {
        const payload = JSON.parse(rawBody) as ScenePatchPayload;
        job.result = await updateDraftScene(currentResult, decodeURIComponent(sceneId), payload, job.trace);
        appendLog(job, `已保存场景修改，准备重新生成：${decodeURIComponent(sceneId)}`);
      }

      void runRegenerateScene(job, decodeURIComponent(sceneId));
      sendJson(response, 202, {
        job: toClientJob(job)
      });
      return;
    } catch (error) {
      sendJson(response, 400, {
        error: error instanceof Error ? error.message : "无效的请求体。"
      });
      return;
    }
  }

  const planPatchMatch = /^\/api\/jobs\/([^/]+)\/plan$/.exec(url.pathname);
  if (planPatchMatch && request.method === "PATCH") {
    try {
      const [, jobId] = planPatchMatch;
      const job = requireDraftJob(jobId);
      const currentResult = job.result;
      if (!currentResult) {
        throw new Error("当前任务还没有可复核草稿。");
      }

      const rawBody = await readRequestBody(request);
      const payload = JSON.parse(rawBody) as {title?: string; subtitle?: string; hook?: string; cta?: string; commentHookQuestion?: string};
      const plan = currentResult.draft.plan;

      if (payload.title?.trim()) plan.title = payload.title.trim();
      if (payload.subtitle?.trim()) plan.subtitle = payload.subtitle.trim();
      if (payload.hook?.trim()) plan.hook = payload.hook.trim();
      if (payload.cta?.trim()) plan.callToAction = payload.cta.trim();
      if (payload.commentHookQuestion?.trim()) plan.commentHookQuestion = payload.commentHookQuestion.trim();

      currentResult.videoPath = undefined;
      setJobStatus(job, "review_ready");
      job.error = undefined;
      appendLog(job, "已保存视频脚本元信息修改。");

      sendJson(response, 200, {
        job: toClientJob(job)
      });
      return;
    } catch (error) {
      sendJson(response, 400, {
        error: error instanceof Error ? error.message : "无效的请求体。"
      });
      return;
    }
  }

  const assetsMatch = /^\/api\/jobs\/([^/]+)\/assets$/.exec(url.pathname);
  if (assetsMatch && request.method === "POST") {
    if (isJobRunning(assetsMatch[1])) {
      sendJson(response, 409, {
        error: "该任务正在执行中，请等待完成后再生成素材。"
      });
      return;
    }

    try {
      const [, jobId] = assetsMatch;
      const job = requireDraftJob(jobId);
      void runGenerateAssets(job);
      sendJson(response, 202, {
        job: toClientJob(job)
      });
      return;
    } catch (error) {
      sendJson(response, 400, {
        error: error instanceof Error ? error.message : "生成素材请求失败。"
      });
      return;
    }
  }

  const renderMatch = /^\/api\/jobs\/([^/]+)\/render$/.exec(url.pathname);
  if (renderMatch && request.method === "POST") {
    if (isJobRunning(renderMatch[1])) {
      sendJson(response, 409, {
        error: "该任务正在执行中，请等待完成后再渲染成片。"
      });
      return;
    }

    try {
      const [, jobId] = renderMatch;
      const job = requireDraftJob(jobId);
      void runRenderJob(job);
      sendJson(response, 202, {
        job: toClientJob(job)
      });
      return;
    } catch (error) {
      sendJson(response, 400, {
        error: error instanceof Error ? error.message : "渲染请求失败。"
      });
      return;
    }
  }

  // ── Rewrite voiceovers (keep images, regenerate text + audio + BGM + video) ──
  const rewriteMatch = /^\/api\/jobs\/([^/]+)\/rewrite-voiceover$/.exec(url.pathname);
  if (rewriteMatch && request.method === "POST") {
    if (isJobRunning(rewriteMatch[1])) {
      sendJson(response, 409, {
        error: "该任务正在执行中，请等待完成后再重写文案。"
      });
      return;
    }

    try {
      const [, jobId] = rewriteMatch;
      const job = requireDraftJob(jobId);
      void runRewriteVoiceover(job);
      sendJson(response, 202, {
        job: toClientJob(job)
      });
      return;
    } catch (error) {
      sendJson(response, 400, {
        error: error instanceof Error ? error.message : "文案重写请求失败。"
      });
      return;
    }
  }

  // ── Cancel a running job ─────────────────────────────────────
  const cancelMatch = /^\/api\/jobs\/([^/]+)\/cancel$/.exec(url.pathname);
  if (cancelMatch && request.method === "POST") {
    const [, jobId] = cancelMatch;
    const job = jobs.get(jobId);
    if (!job) {
      sendJson(response, 404, {error: "任务未找到。"});
      return;
    }
    if (job.status !== "queued" && job.status !== "running") {
      sendJson(response, 409, {error: "该任务不在执行中，无法取消。"});
      return;
    }
    job.abortController?.abort();
    // If the job is still queued (hasn't started running yet), mark cancelled immediately
    if (job.status === "queued") {
      setJobStatus(job, "cancelled");
      job.updatedAt = nowIso();
      appendLog(job, "任务已取消（尚未开始执行）。");
    }
    sendJson(response, 200, {job: toClientJob(job)});
    return;
  }

  // ── Delete a job ────────────────────────────────────────────────
  const deleteMatch = /^\/api\/jobs\/([^/]+)$/.exec(url.pathname);
  if (deleteMatch && request.method === "DELETE") {
    const [, jobId] = deleteMatch;
    const job = jobs.get(jobId);
    if (!job) {
      sendJson(response, 404, {error: "任务未找到。"});
      return;
    }
    if (job.status === "queued" || job.status === "running") {
      sendJson(response, 409, {error: "任务正在执行中，请先取消后再删除。"});
      return;
    }
    jobs.delete(jobId);
    // Fix #3: previously only the in-memory Map was mutated. On restart,
    // restoreJobs() read `out/ui-jobs-cache.json` AND reconcileInterruptedJobs
    // re-hydrated from `out/jobs/<id>/state.json`, both resurrecting the
    // deleted job — "我删了它但下次开起来又回来了" bug. Now we nuke both
    // sources synchronously before responding 200.
    deleteJobSnapshot(jobId);
    void persistJobs(); // rewrites ui-jobs-cache.json without this job
    sendJson(response, 200, {ok: true});
    return;
  }

  // ── Batch plan endpoint ────────────────────────────────────────
  // POST /api/batch — accepts an array of ideas and queues them as plan-only jobs.
  // Jobs run sequentially (one at a time). Returns all job IDs immediately.
  if (request.method === "POST" && url.pathname === "/api/batch") {
    try {
      const rawBody = await readRequestBody(request);
      const payload = JSON.parse(rawBody) as BatchJobPayload;

      if (!Array.isArray(payload.ideas) || payload.ideas.length === 0) {
        sendJson(response, 400, {error: "请提供至少一个视频主题（ideas数组）。"});
        return;
      }

      if (payload.ideas.length > 10) {
        sendJson(response, 400, {error: "单次批量最多10个主题。"});
        return;
      }

      const batchJobs: JobRecord[] = [];
      for (const idea of payload.ideas) {
        const trimmed = idea?.trim();
        if (!trimmed) continue;

        const job = createJobRecord({
          idea: trimmed,
          format: payload.format ?? "portrait",
          qualityMode: payload.qualityMode,
          generateAssets: payload.generateAssets ?? false,
          voicePresetId: payload.voicePresetId,
          contentPresetId: payload.contentPresetId,
          topicTemplateId: payload.topicTemplateId,
          presenterPresetId: payload.presenterPresetId,
          visualStyle: payload.visualStyle
        });
        jobs.set(job.id, job);
        batchJobs.push(job);
      }

      // Run jobs sequentially in background
      const runBatchSequentially = async (batchItems: JobRecord[]): Promise<void> => {
        for (const job of batchItems) {
          await runJob(job);
        }
      };

      if (batchJobs.length > 0) {
        void runBatchSequentially(batchJobs);
      }

      sendJson(response, 202, {
        batchSize: batchJobs.length,
        jobs: batchJobs.map((job) => toClientJob(job))
      });
      return;
    } catch (error) {
      sendJson(response, 400, {
        error: error instanceof Error ? error.message : "无效的请求体。"
      });
      return;
    }
  }

  // ── Strategy editor endpoints ─────────────────────────────────────
  // /editor and /editor.js are served by handleStaticPageRoutes (above).
  if (request.method === "GET" && url.pathname === "/api/strategy") {
    const overrides = loadStrategyOverrides();
    const defaults = {
      systemPrompt: SYSTEM_PROMPT_DEFAULT,
      visualStyles: Object.fromEntries(
        Object.values(VISUAL_STYLES).map((s) => [
          s.id,
          {
            imagePromptAnchor: s.imagePromptAnchor,
            imagePromptFormat: s.imagePromptFormat,
            visualRules: s.visualRules,
            copywritingDirectives: s.copywritingDirectives
          }
        ])
      )
    };
    sendJson(response, 200, {defaults, overrides});
    return;
  }

  if (request.method === "PATCH" && url.pathname === "/api/strategy") {
    try {
      const rawBody = await readRequestBody(request);
      const payload = JSON.parse(rawBody) as StrategyOverrides;
      saveStrategyOverrides(payload);
      sendJson(response, 200, {ok: true});
    } catch (error) {
      sendJson(response, 400, {error: error instanceof Error ? error.message : "保存失败。"});
    }
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/strategy/history") {
    sendJson(response, 200, {history: listStrategyHistory()});
    return;
  }

  if (request.method === "GET" && url.pathname.startsWith("/api/strategy/history/")) {
    const filename = decodeURIComponent(url.pathname.split("/").pop() ?? "");
    const entry = loadStrategyHistoryEntry(filename);
    if (!entry) {
      sendJson(response, 404, {error: "历史版本未找到。"});
      return;
    }
    sendJson(response, 200, entry);
    return;
  }

  // ── Solar term scheduler endpoints ──────────────────────────

  if (request.method === "GET" && url.pathname === "/api/calendar") {
    const monthParam = url.searchParams.get("month");
    if (monthParam) {
      const month = Number(monthParam);
      if (month >= 1 && month <= 12) {
        sendJson(response, 200, {events: getEventsForMonth(month)});
        return;
      }
    }
    // Default: upcoming events + next solar term
    sendJson(response, 200, {
      upcoming: getUpcomingEvents(8),
      nextSolarTerm: getNextSolarTerm()
    });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/scheduler/generate") {
    try {
      const rawBody = await readRequestBody(request);
      const payload = JSON.parse(rawBody) as {eventIds?: string[]; format?: RenderFormat};
      const upcoming = getUpcomingEvents(30);
      const targetEvents = payload.eventIds
        ? upcoming.filter((e) => payload.eventIds!.includes(e.id))
        : upcoming.filter((e) => e.daysUntil >= 0 && e.daysUntil <= 7);

      if (targetEvents.length === 0) {
        sendJson(response, 400, {error: "没有找到符合条件的日历事件。"});
        return;
      }

      // Queue each event as a separate job using the existing job system
      const jobIds: string[] = [];
      for (const event of targetEvents) {
        const job = createJobRecord({
          idea: event.suggestedTopic,
          format: payload.format ?? "portrait",
          generateAssets: true,
          topicTemplateId: "seasonal_health"
        });
        appendLog(job, `[调度] 基于节气日历自动生成: ${event.name} (${event.dateLabel})`);
        jobs.set(job.id, job);
        jobIds.push(job.id);
        void runJob(job);
      }

      sendJson(response, 200, {
        ok: true,
        message: `已排队 ${targetEvents.length} 个节气内容生成任务。`,
        jobIds,
        events: targetEvents.map((e) => ({id: e.id, name: e.name, topic: e.suggestedTopic}))
      });
    } catch (error) {
      sendJson(response, 400, {error: error instanceof Error ? error.message : "调度失败。"});
    }
    return;
  }

  // ── Performance data import endpoint ───────────────────────

  if (request.method === "POST" && url.pathname === "/api/performance/import") {
    try {
      const csvContent = await readRequestBody(request);
      const result = importPerformanceCsvContent(csvContent);
      sendJson(response, 200, {
        imported: result.records.length,
        errors: result.errors,
        importedAt: result.importedAt
      });
    } catch (error) {
      sendJson(response, 400, {error: error instanceof Error ? error.message : "导入失败。"});
    }
    return;
  }

  // ── Image library browser endpoint ─────────────────────────

  if (request.method === "GET" && url.pathname === "/api/image-library") {
    const entries = listCachedImages();
    sendJson(response, 200, {
      count: entries.length,
      images: entries.map((entry) => ({
        key: entry.key,
        promptPreview: entry.promptPreview,
        format: entry.format,
        createdAt: entry.createdAt,
        hitCount: entry.hitCount,
        thumbnailUrl: `/files/out/image-cache/${entry.key}${entry.imageExtension}`
      }))
    });
    return;
  }

  // /files/* is served by handleStaticPageRoutes (above).

  // ── Trending topic endpoints ────────────────────────────────

  if (request.method === "GET" && url.pathname === "/api/trends") {
    const latest = loadLatestTrendSnapshot();
    if (latest && (Date.now() - new Date(latest.createdAt).getTime()) < 3600_000) {
      sendJson(response, 200, latest);
    } else {
      const trends = generateTrendSuggestions();
      const snapshot = saveTrendSnapshot(trends);
      sendJson(response, 200, snapshot);
    }
    return;
  }

  // ── Performance data refresh bridge ────────────────────────
  if (request.method === "GET" && url.pathname === "/api/performance/last-sync") {
    sendJson(response, 200, getLastSyncInfo());
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/performance/sync") {
    try {
      // Runs `npm run phase1-report` which now auto-invokes the sync
      // post-hook. We run it as a detached child and stream its exit
      // status back over SSE so the UI can show live progress without
      // blocking the HTTP response.
      const syncId = `sync-${Date.now()}`;
      bus.emit({type: "job.log", jobId: syncId, stage: "system", at: nowIso(), message: "开始执行 phase1-report + 同步..."});

      const child = spawn("npm", ["run", "phase1-report"], {
        cwd: projectRoot,
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"]
      });

      child.stdout?.on("data", (chunk: Buffer) => {
        const lines = chunk.toString("utf8").split("\n").map((l) => l.trim()).filter(Boolean);
        for (const line of lines) {
          bus.emit({type: "job.log", jobId: syncId, stage: "system", at: nowIso(), message: line});
        }
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        bus.emit({type: "job.log", jobId: syncId, stage: "system", at: nowIso(), message: `ERR ${chunk.toString("utf8").slice(0, 500)}`});
      });
      child.on("exit", (code) => {
        const info = getLastSyncInfo();
        bus.emit({
          type: "job.log",
          jobId: syncId,
          stage: "system",
          at: nowIso(),
          message: `同步结束 (code=${code ?? "null"})；tracked=${info.trackedVideos} records=${info.importedRecords}`
        });
      });

      sendJson(response, 202, {accepted: true, syncId});
    } catch (error) {
      sendJson(response, 500, {error: error instanceof Error ? error.message : "启动同步失败。"});
    }
    return;
  }

  // Trigger the interactive scraper. It requires QR-code login in a
  // visible Chrome window, so we spawn it detached and stream stdout
  // over SSE. The operator still needs to be at the machine to scan.
  if (request.method === "POST" && url.pathname === "/api/performance/scrape") {
    try {
      const scrapeId = `scrape-${Date.now()}`;
      // 同时落盘 —— SSE-only 日志在 panel 关掉后就没了,下次挂人人手撕。
      // 这里每次 scrape 都 append 一个独立 log 文件,失败后 tail 就能查。
      const logsDir = path.resolve("out/logs");
      if (!existsSync(logsDir)) mkdirSync(logsDir, {recursive: true});
      const logFilePath = path.join(logsDir, `${scrapeId}.log`);
      const logStream = createWriteStream(logFilePath, {flags: "a"});
      const writeLog = (line: string): void => {
        try { logStream.write(`[${nowIso()}] ${line}\n`); } catch { /* disk full / closed — ignore */ }
      };
      const emit = (message: string): void => {
        bus.emit({type: "job.log", jobId: scrapeId, stage: "system", at: nowIso(), message});
        writeLog(message);
      };

      // 串行跑 3 步：fetch-stats → phase1-report → analytics:diagnose。
      // 任一非 0 退出就停，前端看到最后那条 "抓取结束 (code=非0)"。
      // fetch-stats 内部已经把 scrape-detail-deep 的工作并掉了，所以这里
      // 不再单独跑 scrape-detail-deep —— 同一 Chrome 会话一次搞定列表 + 深抓。
      const steps: Array<{label: string; npmScript: string}> = [
        {label: "Step 1/3 · 抓取列表 + 逐条深抓", npmScript: "fetch-stats"},
        {label: "Step 2/3 · Phase1 归因", npmScript: "phase1-report"},
        {label: "Step 3/3 · 三层诊断", npmScript: "analytics:diagnose"},
      ];

      emit(`启动微信视频号抓取（${steps.length} 步管线，需要扫码登录）日志: ${logFilePath}`);

      const runStep = (step: typeof steps[number]): Promise<number> =>
        new Promise<number>((resolve) => {
          emit(`──── ${step.label} ────`);
          const child = spawn("npm", ["run", step.npmScript], {
            cwd: projectRoot,
            env: process.env,
            stdio: ["ignore", "pipe", "pipe"],
          });

          child.stdout?.on("data", (chunk: Buffer) => {
            const lines = chunk.toString("utf8").split("\n").map((l) => l.trim()).filter(Boolean);
            for (const line of lines) emit(line);
          });
          child.stderr?.on("data", (chunk: Buffer) => {
            // 完整 stderr 进日志文件(不截断),前端 SSE 截到 500 够肉眼扫
            const full = chunk.toString("utf8");
            for (const line of full.split("\n").filter(Boolean)) writeLog(`STDERR ${line}`);
            emit(`ERR ${full.slice(0, 500)}`);
          });
          child.on("exit", (code) => resolve(code ?? -1));
          child.on("error", (err) => {
            emit(`子进程启动失败: ${err.message}`);
            resolve(-1);
          });
        });

      // 并行响应客户端 + 后台串行执行管线
      sendJson(response, 202, {accepted: true, scrapeId, pipelineSteps: steps.length, logFile: logFilePath});

      void (async () => {
        let finalCode = 0;
        for (const step of steps) {
          const code = await runStep(step);
          if (code !== 0) {
            emit(`❌ ${step.label} 失败 (code=${code})，终止管线 — 完整日志: ${logFilePath}`);
            finalCode = code;
            break;
          }
          emit(`✓ ${step.label} 完成`);
        }
        emit(`抓取结束 (code=${finalCode})`);
        logStream.end();
      })();
    } catch (error) {
      sendJson(response, 500, {error: error instanceof Error ? error.message : "启动抓取失败。"});
    }
    return;
  }

  // Synchronous sync (no child process). Used when the operator just
  // wants to re-process existing per-video.json without re-running
  // phase1-report or the scraper.
  if (request.method === "POST" && url.pathname === "/api/performance/sync-only") {
    try {
      const summary = syncPerformanceFromPhase1();
      sendJson(response, summary.ok ? 200 : 400, summary);
    } catch (error) {
      sendJson(response, 500, {error: error instanceof Error ? error.message : "同步失败。"});
    }
    return;
  }

  // Run analytics:diagnose child process and wait for it to produce a fresh
  // snapshot. Blocking on purpose — the UI shows a spinner + disables the
  // button, so the round-trip completes before the next "重新拉取" click.
  // Single-flight guard prevents concurrent invocations.
  if (request.method === "POST" && url.pathname === "/api/analytics/diagnose") {
    if (analyticsDiagnoseInFlight) {
      sendJson(response, 409, {error: "analytics:diagnose 正在运行中，请稍候。"});
      return;
    }
    analyticsDiagnoseInFlight = true;
    try {
      const {spawn} = await import("node:child_process");
      const started = Date.now();
      const result = await new Promise<{code: number | null; stdout: string; stderr: string}>((resolve) => {
        const child = spawn("npx", ["tsx", "src/scripts/analytics-diagnose.ts"], {cwd: projectRoot});
        let stdout = ""; let stderr = "";
        child.stdout.on("data", (b) => { stdout += b.toString("utf8"); });
        child.stderr.on("data", (b) => { stderr += b.toString("utf8"); });
        child.on("close", (code) => resolve({code, stdout, stderr}));
        child.on("error", (err) => resolve({code: -1, stdout, stderr: stderr + "\n" + String(err)}));
      });
      const durationMs = Date.now() - started;
      if (result.code === 0) {
        sendJson(response, 200, {ok: true, durationMs, stdoutTail: result.stdout.slice(-2000)});
      } else {
        sendJson(response, 500, {ok: false, code: result.code, durationMs, stderrTail: result.stderr.slice(-2000)});
      }
    } finally {
      analyticsDiagnoseInFlight = false;
    }
    return;
  }

  // ── Holdout Ledger ──────────────────────────────────────────
  if (request.method === "GET" && url.pathname === "/api/holdout") {
    try {
      const dimension = url.searchParams.get("dimension") ?? "topicTemplateId";
      const snapshot = computeHoldoutSnapshot(dimension);
      sendJson(response, 200, {
        dimensions: listAvailableDimensions(),
        activeDimension: dimension,
        snapshot
      });
    } catch (error) {
      sendJson(response, 500, {error: error instanceof Error ? error.message : "Holdout 计算失败。"});
    }
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/holdout/strategies") {
    try {
      const dimension = url.searchParams.get("dimension") ?? "topicTemplateId";
      const variantA = url.searchParams.get("a");
      const variantB = url.searchParams.get("b");
      if (!variantA || !variantB) {
        sendJson(response, 400, {error: "a 与 b 查询参数必填。"});
        return;
      }

      // Resolve concrete strategy descriptions. For `topicTemplateId` we
      // hand back the template prompt/visual rules; for others we return a
      // minimal descriptor for the diff view.
      const describe = (key: string): Record<string, unknown> => {
        if (dimension === "topicTemplateId") {
          const tpl = TOPIC_TEMPLATES.find((t) => t.id === key);
          if (!tpl) return {id: key};
          return {
            id: tpl.id,
            label: tpl.label,
            headline: tpl.headline,
            whyItWorks: tpl.whyItWorks,
            sceneFormula: tpl.sceneFormula
          };
        }
        if (dimension === "visualStyle") {
          const style = (VISUAL_STYLES as Record<string, unknown>)[key];
          return style ? {id: key, ...style} : {id: key};
        }
        if (dimension === "voicePresetId") {
          const vp = VOICE_PRESETS.find((v) => v.id === key);
          return vp ? {id: vp.id, label: vp.label, description: vp.description} : {id: key};
        }
        return {id: key};
      };

      sendJson(response, 200, {
        dimension,
        a: describe(variantA),
        b: describe(variantB)
      });
    } catch (error) {
      sendJson(response, 500, {error: error instanceof Error ? error.message : "策略对比失败。"});
    }
    return;
  }

  // ── Topic Funnel (scored + decision log) ────────────────────
  if (request.method === "GET" && url.pathname === "/api/topic-funnel") {
    try {
      const latest = loadLatestTrendSnapshot();
      const trends = latest && (Date.now() - new Date(latest.createdAt).getTime()) < 3600_000
        ? latest.trends
        : (() => {
            const fresh = generateTrendSuggestions();
            saveTrendSnapshot(fresh);
            return fresh;
          })();

      const rejected = loadRejectedTrendIds();
      const scored = scoreTopics(trends).filter((t) => !rejected.has(t.id));
      const decisions = loadTopicDecisions(50);

      sendJson(response, 200, {
        topics: scored,
        recentDecisions: decisions
      });
    } catch (error) {
      sendJson(response, 500, {error: error instanceof Error ? error.message : "漏斗加载失败。"});
    }
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/topic-funnel/decision") {
    try {
      const rawBody = await readRequestBody(request);
      const payload = JSON.parse(rawBody) as {
        trendId: string;
        title: string;
        decision: "adopt" | "reject" | "edit";
        editedIdea?: string;
        potential?: number;
      };
      if (!payload.trendId || !payload.decision) {
        sendJson(response, 400, {error: "trendId 与 decision 必填。"});
        return;
      }
      const recorded = recordTopicDecision({
        trendId: payload.trendId,
        title: payload.title ?? "",
        decision: payload.decision,
        editedIdea: payload.editedIdea,
        potential: payload.potential ?? 0
      });

      // Adopt / edit → auto-create a job from the adopted idea.
      let createdJobId: string | undefined;
      if (payload.decision === "adopt" || payload.decision === "edit") {
        const idea = payload.editedIdea?.trim() || payload.title;
        if (idea && getRunningJobCount() < MAX_CONCURRENT_JOBS) {
          const job = createJobRecord({idea, generateAssets: true, format: "portrait"});
          jobs.set(job.id, job);
          void runJob(job);
          createdJobId = job.id;
        }
      }

      sendJson(response, 200, {decision: recorded, createdJobId});
    } catch (error) {
      sendJson(response, 400, {error: error instanceof Error ? error.message : "决策失败。"});
    }
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/trends") {
    try {
      const rawBody = await readRequestBody(request);
      const payload = JSON.parse(rawBody) as {title: string; category: string; heatScore?: number; suggestedVideoIdea: string; keywords?: string[]};
      const trend = addManualTrend({
        title: payload.title,
        category: payload.category,
        heatScore: payload.heatScore ?? 70,
        suggestedVideoIdea: payload.suggestedVideoIdea,
        keywords: payload.keywords ?? []
      });
      sendJson(response, 200, trend);
    } catch (error) {
      sendJson(response, 400, {error: error instanceof Error ? error.message : "添加失败。"});
    }
    return;
  }

  // ── Publishing queue endpoints ────────────────────────────

  if (request.method === "GET" && url.pathname === "/api/publishing") {
    const queue = getPublishingQueue();
    sendJson(response, 200, queue);
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/publishing") {
    try {
      const rawBody = await readRequestBody(request);
      const payload = JSON.parse(rawBody) as Parameters<typeof addToPublishingQueue>[0];
      const item = addToPublishingQueue(payload);
      sendJson(response, 200, item);
    } catch (error) {
      sendJson(response, 400, {error: error instanceof Error ? error.message : "添加失败。"});
    }
    return;
  }

  if (request.method === "PATCH" && url.pathname.startsWith("/api/publishing/")) {
    try {
      const itemId = decodeURIComponent(url.pathname.split("/").pop() ?? "");
      const rawBody = await readRequestBody(request);
      const payload = JSON.parse(rawBody) as {status: Parameters<typeof updatePublishStatus>[1]; publishedUrl?: string; notes?: string};
      const updated = updatePublishStatus(itemId, payload.status, {publishedUrl: payload.publishedUrl, notes: payload.notes});
      if (!updated) {
        sendJson(response, 404, {error: "发布项未找到。"});
        return;
      }
      sendJson(response, 200, updated);
    } catch (error) {
      sendJson(response, 400, {error: error instanceof Error ? error.message : "更新失败。"});
    }
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/publishing/suggest-time") {
    const platform = (url.searchParams.get("platform") ?? "wechat") as Parameters<typeof suggestNextPostingTime>[0];
    sendJson(response, 200, {suggestedTime: suggestNextPostingTime(platform)});
    return;
  }

  // Account CRUD served by handleAccountRoutes (above).

  // ── Analytics endpoints ───────────────────────────────────

  if (request.method === "GET" && url.pathname === "/api/analytics/summary") {
    sendJson(response, 200, generatePerformanceSummary());
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/analytics/correlations") {
    sendJson(response, 200, {correlations: correlateContentPerformance()});
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/analytics/insights") {
    sendJson(response, 200, {insights: generateInsights()});
    return;
  }

  // ── Series memory endpoints ───────────────────────────────

  if (request.method === "GET" && url.pathname === "/api/series") {
    sendJson(response, 200, {series: listAllSeries()});
    return;
  }

  // ── Readability scoring endpoint ──────────────────────────

  if (request.method === "POST" && url.pathname === "/api/readability") {
    try {
      const rawBody = await readRequestBody(request);
      const plan = JSON.parse(rawBody) as import("../types").VideoPlan;
      const report = scoreReadability(plan);
      sendJson(response, 200, report);
    } catch (error) {
      sendJson(response, 400, {error: error instanceof Error ? error.message : "评分失败。"});
    }
    return;
  }

  sendText(response, 404, "未找到。");
});

await mkdir(outRoot, {recursive: true});

server.listen(port, () => {
  const url = `http://localhost:${port}`;
  console.log(`视频 UI 已就绪：${url}`);
  maybeOpenBrowser(url);
});

// A1: AutoScheduler — auto-spawns jobs for `pending` + `runId==null` entries
// that have reached their scheduledAt. Shares the concurrency counter with
// manual POST /api/jobs so the cap holds across both entry points.
// A3: Run crash-recovery sweep first so any mid-flight entries from the
// previous process get surfaced before the loop starts spawning new work.
{
  const {startAutoScheduler, recoverStaleEntries, reconcileFakeReady} = await import("../lib/schedule/auto-scheduler");
  try {
    const recovered = recoverStaleEntries();
    if (recovered.resetGenerating > 0 || recovered.resetPublishing > 0 || recovered.adoptedBundles > 0) {
      console.log(
        `[crash-recovery] reset ${recovered.resetGenerating} generating + ${recovered.resetPublishing} publishing, adopted ${recovered.adoptedBundles} orphan bundle(s)`
      );
    }
  } catch (err) {
    console.warn("crash-recovery failed (non-fatal):", err instanceof Error ? err.message : err);
  }
  // Reality-check pass: any entry claiming ready/scheduled without a real
  // bundle on disk gets flipped to failed so the Kanban stops lying.
  try {
    const realityResult = reconcileFakeReady();
    if (realityResult.resetReady > 0 || realityResult.resetScheduled > 0) {
      console.log(
        `[reality-check] reset ${realityResult.resetReady} ready + ${realityResult.resetScheduled} scheduled entries (no real bundle on disk)`
      );
    }
  } catch (err) {
    console.warn("reality-check failed (non-fatal):", err instanceof Error ? err.message : err);
  }
  const scheduler = startAutoScheduler({
    maxConcurrent: MAX_CONCURRENT_JOBS,
    getRunningCount: getRunningJobCount,
    spawnJob: async (entry) => {
      if (getRunningJobCount() >= MAX_CONCURRENT_JOBS) return;
      const job = createJobRecord({idea: entry.idea, existingEntryId: entry.id, generateAssets: true});
      jobs.set(job.id, job);
      try {
        const {createScheduleRepo} = await import("../lib/schedule/schedule-repo");
        const repo = createScheduleRepo();
        repo.setEntryRunId(entry.id, job.id);
        job.entryId = entry.id;
      } catch (err) {
        console.warn("auto-scheduler: setEntryRunId failed:", err instanceof Error ? err.message : err);
      }
      void runJob(job);
    },
  });

  const shutdown = (): void => {
    scheduler.stop();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
