/**
 * KNOWN_TAGS — authoritative map from `appendLog` `eventTag` strings
 * to skeleton (node, state, labelHint) triples (AMENDMENTS R8).
 *
 * Why this table exists:
 *   `classifyLogMessage` walks a Chinese regex tree as a fallback when
 *   the backend does not yet send an `eventTag` field. The regexes are
 *   ~80% accurate; the eventTag table is 100% accurate. Once the
 *   ml-pipeline-engineer PR lands the `eventTag` field on `appendLog`
 *   call sites, every entry here lights up automatically and the regex
 *   fallback becomes purely defensive.
 *
 *   Names below mirror the `trace?.log(...)` event names already in
 *   `src/lib/iterative-plan-agent.ts` + the `producer.progress` /
 *   `assets.*` / `validatePlan` call paths. When the backend adds the
 *   `eventTag` field to `appendLog`, it should reuse these strings so
 *   the wire contract stays one-to-one.
 *
 * Schema:
 *   - `node`       which of the 5 skeleton nodes this event refers to
 *   - `state`      what state the node should be moved to (active/done/failed)
 *                  active means "this node is the in-flight one";
 *                  done means "this node has finished — move forward";
 *                  failed reserved for explicit failure tags (rare; usually
 *                  failure is inferred from job.status + errorCode).
 *   - `labelHint`  optional override for the `lastEventText` shown in the
 *                  skeleton row. When omitted, the live SSE message text
 *                  flows through unchanged (truncated by the UI).
 *
 * NB: this object is read-only at runtime. Tests assert that every key
 * is a stable string with the documented shape so backend + frontend
 * stay in sync after refactors.
 */

import type {ProgressNodeId, ProgressNodeState} from "./job-progress";

export interface KnownEventTag {
  node: ProgressNodeId;
  state: ProgressNodeState;
  labelHint?: string;
}

/**
 * The full event-tag dictionary. Keep entries grouped by the 5
 * skeleton nodes (creative → script → compliance → assets → render).
 * New entries: drop into the matching block and add a regression case
 * in `web/src/lib/__tests__/job-progress.test.ts`.
 */
export const KNOWN_EVENT_TAGS: Readonly<Record<string, KnownEventTag>> = Object.freeze({
  // ── creative ───────────────────────────────────────────────
  "agent.start": {node: "creative", state: "active", labelHint: "准备创作脑暴…"},
  "agent.creative.start": {node: "creative", state: "active", labelHint: "创意脑暴中…"},
  "agent.brief": {node: "creative", state: "done", labelHint: "创意纲要已生成"},
  "agent.creative.done": {node: "creative", state: "done", labelHint: "创意纲要已生成"},
  "agent.seasonal": {node: "creative", state: "active", labelHint: "对齐时令选题…"},

  // ── script (iterative-plan-agent main loop) ───────────────
  "agent.script.start": {node: "script", state: "active", labelHint: "开始写第 1 版脚本…"},
  "agent.initial-plan": {node: "script", state: "active", labelHint: "初版草稿完成"},
  "agent.hook-variant": {node: "script", state: "active", labelHint: "评估钩子变体…"},
  "agent.cta-strategy": {node: "script", state: "active", labelHint: "挑选 CTA 策略…"},
  "agent.hook-swapped": {node: "script", state: "active", labelHint: "已切换更优钩子"},
  "agent.hook-ab-error": {node: "script", state: "active", labelHint: "钩子 A/B 测试出错"},
  "agent.bridge-missing": {node: "script", state: "active", labelHint: "场景衔接不足，修订中"},
  "agent.cta-banned": {node: "script", state: "active", labelHint: "CTA 命中禁用短语，重写中"},
  "agent.wechat-fit": {node: "script", state: "active", labelHint: "平台共性评估中"},
  "agent.assess": {node: "script", state: "active", labelHint: "迭代评估中…"},
  "agent.revise": {node: "script", state: "active", labelHint: "正在重写脚本…"},
  "agent.revise-failed": {node: "script", state: "active", labelHint: "重写失败，保留较优版本"},
  "agent.iteration.start": {node: "script", state: "active", labelHint: "开始新一轮评估…"},
  "agent.iteration.converged": {node: "script", state: "done", labelHint: "脚本达标"},
  "agent.converged": {node: "script", state: "done", labelHint: "脚本达标，进入合规闸门"},
  "agent.script.done": {node: "script", state: "done", labelHint: "脚本完成"},
  "agent.voiceover-enrich": {node: "script", state: "active", labelHint: "旁白扩写中…"},
  "agent.voiceover-enrich.done": {node: "script", state: "active", labelHint: "旁白扩写完成"},
  "agent.voiceover-enrich.error": {node: "script", state: "active", labelHint: "旁白扩写失败"},
  "agent.done": {node: "script", state: "done", labelHint: "脚本闭环完成"},

  // ── compliance ─────────────────────────────────────────────
  "agent.compliance.start": {node: "compliance", state: "active", labelHint: "合规闸门检测中…"},
  "compliance.applied": {node: "compliance", state: "done", labelHint: "合规闸门已通过"},
  "compliance.blocked": {node: "compliance", state: "failed", labelHint: "合规拦截，需人工改写"},
  "agent.compliance.done": {node: "compliance", state: "done", labelHint: "合规通过"},

  // ── assets (image + tts) ──────────────────────────────────
  "assets.start": {node: "assets", state: "active", labelHint: "开始生成素材…"},
  "assets.image.start": {node: "assets", state: "active", labelHint: "正在生成场景图片"},
  "assets.image.scene": {node: "assets", state: "active"},
  "assets.image.done": {node: "assets", state: "active", labelHint: "图片生成完成"},
  "assets.audio.start": {node: "assets", state: "active", labelHint: "正在合成配音音频"},
  "assets.audio.done": {node: "assets", state: "active", labelHint: "配音生成完成"},
  "assets.done": {node: "assets", state: "done", labelHint: "素材已就绪"},

  // ── render (Remotion + publish bundle) ────────────────────
  "render.start": {node: "render", state: "active", labelHint: "开始 Remotion 渲染"},
  "render.progress": {node: "render", state: "active"},
  "render.done": {node: "render", state: "done", labelHint: "成片已输出"},
  "publish.bundle.start": {node: "render", state: "active", labelHint: "正在打包发布物料…"},
  "publish.bundle.done": {node: "render", state: "done", labelHint: "发布包已就绪"}
});

/**
 * Look up a known eventTag. Returns `undefined` when the tag is
 * unrecognised (caller should fall back to regex classification).
 */
export const lookupEventTag = (eventTag: string | undefined): KnownEventTag | undefined => {
  if (!eventTag) return undefined;
  return KNOWN_EVENT_TAGS[eventTag];
};
