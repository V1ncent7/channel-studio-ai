/**
 * ui-server.ts — pipeline runners.
 *
 * The five long-running job executors that drive the generation
 * lifecycle:
 *
 *   runJob                 — plan → (optional) assets → review_ready
 *   runGenerateAssets      — assets from an existing plan → review_ready
 *   runRenderJob           — render final MP4 + build publish bundle
 *   runRegenerateScene     — re-do one scene's asset set after a rejection
 *   runRewriteVoiceover    — rewrite all voiceovers with the same images,
 *                            then auto-render
 *
 * Each runner has the same shape:
 *   1. Attach an AbortController
 *   2. setJobStatus(running)
 *   3. Do work, calling throwIfCancelled between steps
 *   4. On success: setJobStatus(succeeded / review_ready / plan_ready)
 *   5. On error: discriminate abort vs real failure, setJobStatus(cancelled/failed)
 *   6. trimJobHistory() so the in-memory Map doesn't grow unbounded
 *
 * Dependencies that were module-level in ui-server.ts (setJobStatus,
 * appendLog, etc.) are injected via `createPipelineRunners({...})` so
 * this file owns no shared state.
 */

import path from "node:path";
import {
  generateAssetsForDraft,
  prepareVideoDraft,
  regenerateDraftSceneAssets,
  renderVideoDraft
} from "../../lib/producer";
import {createTraceWriter} from "../../lib/trace";
import {rewriteVoiceover} from "../../lib/voiceover-rewriter";
import {classifyError} from "../../lib/error-codes";
import {
  deleteCheckpoint,
  writeCheckpoint,
  type Milestone
} from "../../lib/job-checkpoint";
import type {PipelineStage} from "../../lib/job-state";
import type {JobRecord, JobStatus} from "./types";

const nowIso = (): string => new Date().toISOString();

/**
 * BP-5 急救 sprint — centralised failure handler. Every `catch` in the
 * five runners used to do the same 5-line dance (abort branch / set
 * status / set error / append log / nowIso). Now they go through here
 * so the errorCode + hint live in one place and stay consistent.
 *
 * Side effects:
 *   • mutates `job.error / errorCode / errorHint / updatedAt`
 *   • calls `setJobStatus(failed | cancelled)` once
 *   • emits one user-facing log line that **includes the hint** so the
 *     operator sees the actionable next step inline in the activity feed
 *     (rather than only on a future review screen)
 */
const handleRunnerError = (
  job: JobRecord,
  error: unknown,
  contextLabel: string,
  deps: PipelineDeps
): void => {
  if (job.abortController?.signal.aborted) {
    deps.setJobStatus(job, "cancelled");
    job.updatedAt = nowIso();
    job.errorCode = "USER_CANCELLED";
    job.errorHint = "任务被用户取消。";
    deps.appendLog(job, `${contextLabel}已取消。`);
    return;
  }
  const classified = classifyError(error);
  deps.setJobStatus(job, "failed");
  job.updatedAt = nowIso();
  job.error = classified.message;
  job.errorCode = classified.code;
  job.errorHint = classified.hint;
  // Mirror raw error + hint into the activity log so the operator
  // sees both the symptom and the next-action without leaving the page.
  deps.appendLog(job, `${contextLabel}失败：${classified.message}`);
  deps.appendLog(job, `[${classified.code}] ${classified.hint}`);
};

export type PipelineDeps = {
  setJobStatus: (job: JobRecord, status: JobStatus, error?: string) => void;
  appendLog: (job: JobRecord, message: string, stage?: PipelineStage | "system") => void;
  finalizeAsBundle: (job: JobRecord) => Promise<void>;
  throwIfCancelled: (job: JobRecord) => void;
  trimJobHistory: () => void;
};

export type PipelineRunners = {
  /**
   * Run a job end-to-end.
   *
   * `resumeFrom` is intentionally OPTIONAL and INTERNAL — only the
   * restart reconciler should pass it. Callers from API routes /
   * batch executors must NOT pass it; they always want a fresh run.
   *   - undefined           → plan → assets → render (full pipeline)
   *   - "plan_done"         → skip plan, start at assets (job.result
   *                           must already carry the plan-stage draft)
   *   - "assets_done"       → skip plan + assets, jump to review_ready
   *                           or auto-render (job.result must carry
   *                           the full assets-stage draft)
   *   - "render_done"       → no-op; just mark succeeded
   */
  runJob: (job: JobRecord, resumeFrom?: Milestone) => Promise<void>;
  runGenerateAssets: (job: JobRecord) => Promise<void>;
  runRenderJob: (job: JobRecord) => Promise<void>;
  runRegenerateScene: (job: JobRecord, sceneId: string) => Promise<void>;
  runRewriteVoiceover: (job: JobRecord) => Promise<void>;
};

export const createPipelineRunners = (deps: PipelineDeps): PipelineRunners => {
  const {setJobStatus, appendLog, finalizeAsBundle, throwIfCancelled, trimJobHistory} = deps;

  /**
   * Persist a milestone checkpoint. Wrapped so the caller doesn't
   * have to repeat the (jobId, outputName, domainId, result) tuple at
   * every call site. Failures are swallowed by writeCheckpoint itself.
   */
  const persistMilestone = async (
    job: JobRecord,
    milestone: Milestone
  ): Promise<void> => {
    if (!job.result) return;
    await writeCheckpoint({
      jobId: job.id,
      milestone,
      ts: nowIso(),
      // Spread to freeze a snapshot — later mutations to job.result
      // (e.g. videoPath being filled in by renderVideoDraft) must
      // never bleed back into the persisted plan_done file.
      result: {...job.result},
      outputName: job.request.outputName,
      domainId: job.request.domainId
    });
  };

  const runJob = async (
    job: JobRecord,
    resumeFrom?: Milestone
  ): Promise<void> => {
    job.abortController = new AbortController();
    setJobStatus(job, "running");
    job.updatedAt = nowIso();

    // Resume-mode banner: surface in the activity feed that this run
    // skipped earlier stages because the previous attempt died on
    // infra (server restart / process kill). Operator sees that
    // their retry budget was preserved.
    if (resumeFrom === "plan_done") {
      appendLog(job, "🔄 从上次中断的【脚本】节点续跑（infra failure，未消耗 retry 配额）");
    } else if (resumeFrom === "assets_done") {
      appendLog(job, "🔄 从上次中断的【素材】节点续跑（infra failure，未消耗 retry 配额）");
    } else if (resumeFrom === "render_done") {
      appendLog(job, "🔄 上次任务已完成渲染，仅补齐发布包");
    } else {
      appendLog(job, "任务已创建，正在生成视频脚本...");
    }

    try {
      job.trace = job.trace ?? (await createTraceWriter(job.request.outputName));
      const shouldGenerateAssets = job.request.generateAssets;

      // Step 1: Generate plan (skipped when resuming past plan_done)
      if (!resumeFrom) {
        const result = await prepareVideoDraft({
          idea: job.request.idea,
          format: job.request.format,
          qualityMode: job.request.qualityMode,
          disableAssets: true,
          enableVideo: job.request.enableVideo,
          videoSceneLimit: job.request.videoSceneLimit,
          voicePresetId: job.request.voicePresetId,
          contentPresetId: job.request.contentPresetId,
          topicTemplateId: job.request.topicTemplateId,
          presenterPresetId: job.request.presenterPresetId,
          visualStyle: job.request.visualStyle,
          domainId: job.request.domainId,
          artifactStem: job.request.outputName,
          // R1 routing fix: thread the real JobRecord.id so the SSE
          // `job.compliance` event reaches the UI's per-job listener.
          jobId: job.id,
          trace: job.trace,
          onProgress: (message) => {
            appendLog(job, message);
          }
        });

        job.result = result;
        await persistMilestone(job, "plan_done");
      } else if (!job.result) {
        // Defensive: reconcile is supposed to inject job.result before
        // setting resumeFrom. If the caller didn't, fail loudly.
        throw new Error(
          "[resume] resumeFrom set but job.result is missing — reconcile contract violated"
        );
      }
      throwIfCancelled(job);

      // Step 2: If generateAssets is true, chain asset generation immediately
      if (shouldGenerateAssets) {
        // Skip when resuming past assets_done; otherwise run normally
        // (including resumeFrom === "plan_done" which lands here).
        if (resumeFrom !== "assets_done" && resumeFrom !== "render_done") {
          appendLog(job, "脚本已生成，正在生成图片和配音素材...");

          job.result = await generateAssetsForDraft(
            job.result,
            {
              onProgress: (message) => {
                appendLog(job, message);
              }
            },
            job.trace
          );

          await persistMilestone(job, "assets_done");
          throwIfCancelled(job);
        }

        if (resumeFrom === "render_done") {
          // Render already finished on a prior run; just finalize as
          // bundle (if not already) and mark succeeded.
          await finalizeAsBundle(job);
          setJobStatus(job, "succeeded");
          job.updatedAt = nowIso();
          appendLog(job, "成片已存在，发布包已就绪。");
          deleteCheckpoint(job.id);
          return;
        }

        if (job.result.draft.autoApprovalEligible) {
          appendLog(job, `系统自动放行：${job.result.draft.autoApprovalReason}`);
          const outputPath = path.resolve("out", `${job.request.outputName}.mp4`);
          job.result = await renderVideoDraft(job.result, outputPath, job.trace);
          await persistMilestone(job, "render_done");
          await finalizeAsBundle(job);
          setJobStatus(job, "succeeded");
          job.updatedAt = nowIso();
          appendLog(job, "关键节点风险较低，系统已自动渲染成片。");
          deleteCheckpoint(job.id);
          return;
        }

        setJobStatus(job, "review_ready");
        job.error = undefined;
        job.updatedAt = nowIso();
        appendLog(job, "脚本和素材已生成，请复核后渲染成片。");
      } else {
        setJobStatus(job, "plan_ready");
        job.updatedAt = nowIso();
        appendLog(job, "脚本已生成，请复核场景内容和图片提示词，然后点击「生成素材」。");
      }
    } catch (error) {
      handleRunnerError(job, error, "任务", deps);
    }
    trimJobHistory();
  };

  const runGenerateAssets = async (job: JobRecord): Promise<void> => {
    if (!job.result) {
      throw new Error("当前任务还没有脚本草稿，无法生成素材。");
    }

    job.abortController = new AbortController();
    setJobStatus(job, "running");
    job.updatedAt = nowIso();
    appendLog(job, "脚本已通过复核，开始生成图片和配音素材...");

    try {
      job.result = await generateAssetsForDraft(
        job.result,
        {
          onProgress: (message) => {
            appendLog(job, message);
          }
        },
        job.trace
      );

      await writeCheckpoint({
        jobId: job.id,
        milestone: "assets_done",
        ts: nowIso(),
        result: {...job.result},
        outputName: job.request.outputName,
        domainId: job.request.domainId
      });
      throwIfCancelled(job);

      if (job.result.draft.autoApprovalEligible) {
        appendLog(job, `系统自动放行：${job.result.draft.autoApprovalReason}`);
        const outputPath = path.resolve("out", `${job.request.outputName}.mp4`);
        job.result = await renderVideoDraft(job.result, outputPath, job.trace);
        await writeCheckpoint({
          jobId: job.id,
          milestone: "render_done",
          ts: nowIso(),
          result: {...job.result},
          outputName: job.request.outputName,
          domainId: job.request.domainId
        });
        await finalizeAsBundle(job);
        setJobStatus(job, "succeeded");
        job.updatedAt = nowIso();
        appendLog(job, "关键节点风险较低，系统已自动渲染成片。");
        deleteCheckpoint(job.id);
        return;
      }

      setJobStatus(job, "review_ready");
      job.error = undefined;
      job.updatedAt = nowIso();
      appendLog(job, "素材已生成，请逐场景复核图片和配音，然后渲染成片。");
    } catch (error) {
      handleRunnerError(job, error, "素材生成", deps);
    }
    trimJobHistory();
  };

  const runRenderJob = async (job: JobRecord): Promise<void> => {
    if (!job.result) {
      throw new Error("当前任务还没有草稿，无法渲染。");
    }

    job.abortController = new AbortController();
    setJobStatus(job, "running");
    job.updatedAt = nowIso();
    appendLog(job, "开始渲染最终成片...");

    try {
      const outputPath = path.resolve("out", `${job.request.outputName}.mp4`);
      job.result = await renderVideoDraft(job.result, outputPath, job.trace);
      await writeCheckpoint({
        jobId: job.id,
        milestone: "render_done",
        ts: nowIso(),
        result: {...job.result},
        outputName: job.request.outputName,
        domainId: job.request.domainId
      });
      await finalizeAsBundle(job);
      setJobStatus(job, "succeeded");
      job.error = undefined;
      job.updatedAt = nowIso();
      appendLog(job, "成片已输出，发布包已就绪。");
      deleteCheckpoint(job.id);
    } catch (error) {
      handleRunnerError(job, error, "渲染", deps);
    }
    trimJobHistory();
  };

  const runRegenerateScene = async (job: JobRecord, sceneId: string): Promise<void> => {
    if (!job.result) {
      throw new Error("当前任务还没有草稿，无法重新生成场景。");
    }

    job.abortController = new AbortController();
    setJobStatus(job, "running");
    job.updatedAt = nowIso();
    appendLog(job, `正在重新生成场景素材：${sceneId}`);

    try {
      job.result = await regenerateDraftSceneAssets(job.result, sceneId, job.trace);
      job.result.videoPath = undefined;
      if (job.result.draft.autoApprovalEligible) {
        appendLog(job, `关键节点已修复：${job.result.draft.autoApprovalReason}`);
        const outputPath = path.resolve("out", `${job.request.outputName}.mp4`);
        job.result = await renderVideoDraft(job.result, outputPath, job.trace);
        await finalizeAsBundle(job);
        setJobStatus(job, "succeeded");
        job.error = undefined;
        job.updatedAt = nowIso();
        appendLog(job, "系统已自动继续渲染成片。");
        return;
      }

      setJobStatus(job, "review_ready");
      job.error = undefined;
      job.updatedAt = nowIso();
      appendLog(job, `场景 ${sceneId} 的素材已更新，请继续复核。`);
    } catch (error) {
      handleRunnerError(job, error, "场景重生成", deps);
    }
    trimJobHistory();
  };

  const runRewriteVoiceover = async (job: JobRecord): Promise<void> => {
    if (!job.result) {
      throw new Error("当前任务还没有草稿，无法重写文案。");
    }

    job.abortController = new AbortController();
    setJobStatus(job, "running");
    job.updatedAt = nowIso();
    appendLog(job, "正在重写文案（保留原有图片）...");

    try {
      const draft = job.result.draft;
      const topic = draft.idea ?? draft.plan.title;
      const voicePresetId = draft.voicePresetId ?? "professional_female";
      const assetOutputDir = draft.assetOutputDir;

      if (!assetOutputDir) {
        throw new Error("素材目录未找到，无法重写文案。");
      }

      // Resolve the active domain so CTA picker + validator target the right
      // vertical's palette when the rewrite runs.
      await import("../../domains/bootstrap");
      const {resolveDomainProfile: resolveDomain} = await import("../../domains");
      const jobDomain = resolveDomain(job.request.domainId);

      const {plan: rewrittenPlan, bgmSrc} = await rewriteVoiceover({
        plan: draft.plan,
        topic,
        voicePresetId,
        assetOutputDir,
        domain: jobDomain,
        trace: job.trace
      });

      // Update draft with rewritten plan
      job.result.draft.plan = rewrittenPlan;
      if (job.result.draft.manifest) {
        job.result.draft.manifest.bgmSrc = bgmSrc;
      }
      job.result.videoPath = undefined;

      appendLog(job, "文案重写完成，开始渲染成片...");

      // Auto-render after rewrite
      const outputPath = path.resolve("out", `${job.request.outputName}.mp4`);
      job.result = await renderVideoDraft(job.result, outputPath, job.trace);
      await finalizeAsBundle(job);
      setJobStatus(job, "succeeded");
      job.error = undefined;
      job.updatedAt = nowIso();
      appendLog(job, "文案重写 + 成片渲染完成。");
    } catch (error) {
      handleRunnerError(job, error, "文案重写", deps);
    }
    trimJobHistory();
  };

  return {
    runJob,
    runGenerateAssets,
    runRenderJob,
    runRegenerateScene,
    runRewriteVoiceover
  };
};
