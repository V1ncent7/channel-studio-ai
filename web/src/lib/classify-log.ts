/**
 * classify-log.ts — Chinese regex fallback for SSE `job.log` messages.
 *
 * Why this exists:
 *   `appendLog` is the BACKEND lifecycle bus channel — every onProgress
 *   callback turns into a `job.log` event over SSE. Today those messages
 *   carry only a stage label + free-form Chinese text (e.g. "脚本达标，
 *   进入合规检查"). To drive the 5-node progress skeleton, the UI needs
 *   to translate that prose into a (node, state, hint) triple.
 *
 *   AMENDMENTS R8 promises a future `eventTag` field on every appendLog
 *   call — once that lands, `known-event-tags.ts` provides a 100%-precise
 *   lookup. This module is the regex tier that keeps the UI usable
 *   meanwhile (and provides defensive coverage for any onProgress call
 *   that forgets to attach an eventTag).
 *
 *   Empirically the regex tier hits ~80% of the live message stream.
 *   The remaining 20% (uncategorised) collapse into a `null` result;
 *   `deriveProgressFromJob` keeps the current activeIndex unchanged and
 *   surfaces the raw message as the node's `lastEventText`.
 *
 * Order matters:
 *   The rules array is walked top-to-bottom on first-match. We put
 *   high-signal narrow patterns FIRST (e.g. "脚本达标" → done, before
 *   the broader "脚本" → active). Re-ordering rules without rerunning
 *   the unit tests can flip classifications silently — see the test
 *   suite for the canonical message fixtures.
 *
 * Public API:
 *   - `classifyLogMessage(stage, text)` → ClassifyResult | null
 *   - `ClassifyResult` is the shape the caller consumes.
 */

import type {ProgressNodeId, ProgressNodeState} from "./job-progress";

export interface ClassifyResult {
  node: ProgressNodeId;
  /** State hint — caller decides whether to honour it (e.g. monotonic guard). */
  state: ProgressNodeState;
  /** Optional refined Chinese hint; absent → caller uses raw text. */
  hint?: string;
  /** Mark the event as a soft warning (used by isWarning surfaces). */
  isWarning?: boolean;
}

interface ClassifyRule {
  pattern: RegExp;
  result: ClassifyResult;
}

/**
 * The classification rule book. ≥ 25 rows (per S5 acceptance criteria).
 * Each row is `[regex, ClassifyResult]`. Earlier rows win.
 *
 * IMPORTANT: order matters. Narrow patterns (e.g. "脚本达标") MUST sit
 * above broader ones (e.g. "脚本") so we don't shadow them.
 */
const RULES: ReadonlyArray<ClassifyRule> = [
  // ── creative ───────────────────────────────────────────────
  {pattern: /准备创作脑暴|准备脑暴|开始创作脑暴/, result: {node: "creative", state: "active", hint: "正在创意脑暴…"}},
  {pattern: /创意纲要已生成|创意纲要完成/, result: {node: "creative", state: "done", hint: "创意纲要完成"}},
  {pattern: /创意纲要|brief/i, result: {node: "creative", state: "active", hint: "撰写创意纲要…"}},
  {pattern: /对齐时令|seasonal|时令选题/, result: {node: "creative", state: "active", hint: "对齐时令…"}},

  // ── script ─────────────────────────────────────────────────
  {pattern: /脚本达标|脚本收敛|收敛于第/, result: {node: "script", state: "done", hint: "脚本达标"}},
  {pattern: /旁白偏短|旁白过短|voiceover.*short/i, result: {node: "script", state: "active", hint: "旁白过短，扩写中", isWarning: true}},
  {pattern: /场景.*衔接|bridge\s*missing|衔接不足/i, result: {node: "script", state: "active", hint: "场景衔接不足，修订中", isWarning: true}},
  {pattern: /CTA.*禁用|cta.*banned|命中禁用短语/i, result: {node: "script", state: "active", hint: "CTA 命中禁用短语，重写中", isWarning: true}},
  {pattern: /第\s*\d+\s*轮评估|得分\s*\d+|iteration\s+\d+\s+assessment/i, result: {node: "script", state: "active", hint: "迭代评估中…"}},
  {pattern: /根据.*建议重写|正在重写|开始写第.*版|revise/i, result: {node: "script", state: "active", hint: "正在重写脚本…"}},
  {pattern: /钩子变体|hook.*variant|hook.*swapped/i, result: {node: "script", state: "active", hint: "评估钩子变体…"}},
  {pattern: /CTA.*策略|cta strategy|cta\s+selected/i, result: {node: "script", state: "active", hint: "挑选 CTA 策略…"}},
  {pattern: /平台共性|wechat.?fit|平台适配/i, result: {node: "script", state: "active", hint: "平台共性评估中"}},
  {pattern: /脚本.*生成|开始生成脚本|script.*start/i, result: {node: "script", state: "active", hint: "开始生成脚本…"}},

  // ── compliance ─────────────────────────────────────────────
  {pattern: /合规.*通过|合规闸门通过|compliance.*passed|compliance.*applied/i, result: {node: "compliance", state: "done", hint: "合规闸门通过"}},
  {pattern: /合规.*拦截|compliance.*block|block.*by compliance/i, result: {node: "compliance", state: "failed", hint: "合规拦截，需人工改写", isWarning: true}},
  {pattern: /合规.*检测|合规.*检查|compliance.*check|平台共性合规/i, result: {node: "compliance", state: "active", hint: "合规检测中…"}},
  {pattern: /自主风险评估|自主审核|风险评估/, result: {node: "compliance", state: "active", hint: "自主风险评估中…"}},

  // ── assets ─────────────────────────────────────────────────
  {pattern: /资产生成完成|素材已生成|素材已就绪|assets.*done/i, result: {node: "assets", state: "done", hint: "素材已就绪"}},
  {pattern: /正在生成图片|开始生成图片|seedream|生成场景图片|image.*generat/i, result: {node: "assets", state: "active", hint: "生成场景图片…"}},
  {pattern: /配音|TTS|合成音频|生成音频|tts.*generat/i, result: {node: "assets", state: "active", hint: "合成配音音频…"}},
  {pattern: /seedance|视频镜头/i, result: {node: "assets", state: "active", hint: "生成视频镜头…"}},

  // ── render ─────────────────────────────────────────────────
  {pattern: /发布包已生成|发布包已就绪|商业化成片已输出|成片已输出/, result: {node: "render", state: "done", hint: "发布包已就绪"}},
  {pattern: /渲染完成|render.*done|渲染输出完成/i, result: {node: "render", state: "done", hint: "渲染完成"}},
  {pattern: /开始渲染最终成片|开始渲染|remotion|rendering/i, result: {node: "render", state: "active", hint: "Remotion 渲染中…"}},
  {pattern: /正在打包|打包发布|bundle/i, result: {node: "render", state: "active", hint: "打包发布物料…"}},

  // ── cancellation (terminal but no specific node) ──────────
  {pattern: /任务已取消|用户已手动中止|cancelled by user/i, result: {node: "script", state: "failed", hint: "任务已取消", isWarning: true}}
];

/**
 * Classify a single log line. Returns the matched ClassifyResult, or
 * `null` when no rule fires.
 *
 * The `stage` parameter is currently advisory — the regex rules are
 * driven entirely off `text` because the backend `stage` taxonomy
 * does not map 1:1 to the front-end's 5 nodes (e.g. `stage="script"`
 * actually carries creative/script/compliance prose). We keep the
 * argument in the signature so the future eventTag PR can use it to
 * disambiguate ambiguous text.
 */
export const classifyLogMessage = (
  stage: string | undefined,
  text: string
): ClassifyResult | null => {
  if (!text) return null;
  for (const rule of RULES) {
    if (rule.pattern.test(text)) {
      return rule.result;
    }
  }
  void stage; // reserved for future eventTag-aware refinement
  return null;
};

/** Test-only: expose rule count so the test suite can assert ≥ 25. */
export const _RULE_COUNT = RULES.length;
