/**
 * BP-5 (Stage 5.6 急救 sprint) — Error code taxonomy.
 *
 * Backend captures rich error context (LLM 4xx vs network timeout vs
 * compliance hard-block vs Zod schema fail vs Playwright crash...), but
 * UIs see a uniform red "任务失败" string. This module classifies any
 * `Error` thrown anywhere in the pipeline into a small enum that the UI
 * can map to an actionable Chinese hint.
 *
 * The classifier is **string-pattern based** intentionally — wrapping
 * every throw site with typed errors is a bigger refactor (and creates
 * the same fragility we hit in classifyLogMessage). Pattern matching
 * lets us add new codes without touching the throw sites.
 *
 * Contract:
 *   • `classifyError(err)` returns `{code, message, hint}`
 *   • `code` is a stable string the UI can switch on
 *   • `message` is the *raw* error text for diagnostics
 *   • `hint` is the *actionable* Chinese sentence shown to the operator
 *
 * Adding a new code:
 *   1. Add to `ErrorCode` union below
 *   2. Add a matcher row in `MATCHERS` (top of array wins)
 *   3. Add the hint copy in `HINTS`
 *   4. Frontend will pick it up automatically via the `code` field on
 *      the SSE `job.snapshot` payload
 */

export type ErrorCode =
  | "LLM_QUOTA"           // ARK 余额不足 / 429 / 上限
  | "LLM_NETWORK"         // LLM 网络超时 / 5xx / DNS
  | "LLM_SCHEMA"          // LLM 返回的 JSON 无法 Zod parse（修复链耗尽）
  | "PALETTE_INVALID"     // palette schema 校验失败（normalizer 兜底也救不回来）
  | "COMPLIANCE_BLOCK"    // 合规拦截，硬性禁词无法软化
  | "ASSET_IMAGE"         // 图片生成失败（Seedream / gpt-image / 配额 / 内容拒绝）
  | "ASSET_AUDIO"         // TTS 失败（Volcengine / Qwen / MiniMax 都不行）
  | "RENDER_FFMPEG"       // Remotion / ffmpeg 渲染失败
  | "BUNDLE_BUILD"        // 物料包构建失败
  | "BROWSER_CRASH"       // Playwright context 崩 / 半自动发布 browser 死
  | "WECHAT_LOGIN"        // 微信登录态过期 / QR 失败
  | "DISK_FULL"           // 磁盘空间不足
  | "INFRASTRUCTURE"      // 服务器重启 / process kill / 任务被强制中断（BP-1 用）
  | "USER_CANCELLED"      // AbortController 触发
  | "UNKNOWN";            // 兜底

interface Matcher {
  code: ErrorCode;
  patterns: ReadonlyArray<RegExp | string>;
}

/**
 * Order matters — first match wins. Put the more specific / less
 * collision-prone patterns higher up. ASSET_* must precede LLM_QUOTA
 * because TTS / Seedream rate-limits should classify as asset-pipeline
 * failures (UI shows different next-action than generic LLM quota).
 */
const MATCHERS: ReadonlyArray<Matcher> = [
  {
    code: "USER_CANCELLED",
    patterns: [/任务已被用户取消/, /AbortError/i, /aborted/i]
  },
  {
    code: "INFRASTRUCTURE",
    patterns: [
      /服务器重启中断/,
      /crash-recovery/,
      /reconcile/i,
      /process exited/i,
      /SIGTERM/i,
      /SIGKILL/i
    ]
  },
  {
    code: "ASSET_AUDIO",
    patterns: [/TTS/i, /Volcengine TTS/i, /Qwen3-TTS/i, /MiniMax/i, /Edge TTS/i, /语音合成/]
  },
  {
    code: "ASSET_IMAGE",
    patterns: [
      /Seedream/i,
      /gpt-image/i,
      /image generation/i,
      /image asset/i,
      /content policy/i,
      /图片生成失败/
    ]
  },
  {
    code: "LLM_QUOTA",
    patterns: [
      /quota/i,
      /rate limit/i,
      /余额不足/,
      /insufficient_quota/i,
      /HTTP 429/i,
      /\b429\b/
    ]
  },
  {
    code: "LLM_SCHEMA",
    patterns: [
      /Zod/i,
      /videoPlanSchema/,
      /JSON repair.*exhausted/i,
      /schema.*parse/i,
      /Unexpected token/i,
      /Invalid plan/i
    ]
  },
  {
    code: "PALETTE_INVALID",
    patterns: [/palette/i, /backgroundFrom/, /backgroundTo/, /must contain at least 4 character/i]
  },
  {
    code: "COMPLIANCE_BLOCK",
    patterns: [
      /compliance.*block/i,
      /医疗资质/,
      /疾病承诺/,
      /硬性禁词/,
      /blocking.*compliance/i
    ]
  },
  {
    code: "RENDER_FFMPEG",
    patterns: [/ffmpeg/i, /Remotion/i, /render.*failed/i, /tremolo/i, /渲染失败/]
  },
  {
    code: "BUNDLE_BUILD",
    patterns: [/bundle.*failed/i, /buildPublishBundle/, /manifest.*build/i, /发布包.*失败/]
  },
  {
    code: "BROWSER_CRASH",
    patterns: [
      /browserType\.launchPersistentContext/,
      /Target page.*has been closed/i,
      /Playwright/i,
      /browser.*context.*closed/i,
      /发布助手失败/
    ]
  },
  {
    code: "WECHAT_LOGIN",
    patterns: [/wechat.*login/i, /QR.*expired/i, /扫码.*失败/, /登录态过期/]
  },
  {
    code: "DISK_FULL",
    patterns: [/ENOSPC/, /disk.*full/i, /no space left/i]
  },
  {
    code: "LLM_NETWORK",
    patterns: [
      /ECONNRESET/i,
      /ETIMEDOUT/i,
      /ENOTFOUND/i,
      /HTTP 5\d{2}/,
      /fetch failed/i,
      /network.*error/i,
      /timeout/i
    ]
  }
];

const HINTS: Record<ErrorCode, string> = {
  LLM_QUOTA: "ARK 余额或调用上限不足。建议切换到 OpenAI 备用供应商，或检查充值状态后重试。",
  LLM_NETWORK: "LLM 服务网络不稳定。等 1-2 分钟后重试，仍失败请检查本地网络。",
  LLM_SCHEMA: "LLM 返回的脚本结构不符合 Zod schema 且自动修复 3 次也没救回来。重试一次；仍失败可在 / 编辑器调整 prompt。",
  PALETTE_INVALID: "AI 返回的色板格式越界（短 hex / 命名色 / 空值）。重试一次通常能过。",
  COMPLIANCE_BLOCK: "合规闸门硬性拦截了一条不可软化的禁词。这一条主题需要换角度重写。",
  ASSET_IMAGE: "图像生成失败（可能被内容策略拒绝 / 模型配额 / 接口异常）。重试或调低 prompt 敏感度。",
  ASSET_AUDIO: "TTS 全部供应商都失败。检查 VOLC_TTS_APP_ID / OPENAI_API_KEY；本地兜底 edge-tts 需要 pip install edge-tts。",
  RENDER_FFMPEG: "Remotion / ffmpeg 渲染崩溃。检查 ffmpeg 是否安装、磁盘空间、滤镜参数是否越界。",
  BUNDLE_BUILD: "发布包构建失败（视频已渲染但物料包打包出错）。bundle 路径可手工修复后重新「标记已发布」。",
  BROWSER_CRASH: "半自动发布的浏览器进程崩溃。建议改用「一键复制元数据 + 手工发布」流程（详见发布 tab）。",
  WECHAT_LOGIN: "微信登录态失效。回工作台 → 发布中心 → 重新扫码。",
  DISK_FULL: "磁盘空间不足。清理 out/ 与 public/generated/ 后再重试。",
  INFRASTRUCTURE: "任务被服务器重启或强制中断。这不是内容错误，可直接重试（不消耗 retry 配额）。",
  USER_CANCELLED: "任务被用户取消。",
  UNKNOWN: "未知错误。建议查看 trace 文件获取完整上下文。"
};

export interface ClassifiedError {
  code: ErrorCode;
  message: string;
  hint: string;
}

/**
 * Inspect an arbitrary thrown value and return a {code, message, hint}
 * triple. Pattern-matching against MATCHERS in order; first hit wins.
 * Falls back to UNKNOWN.
 *
 * Idempotent — `classifyError(classifyError(e).message)` is safe-ish
 * (we re-classify on the same regex set; result will be UNKNOWN for
 * the formatted "未知错误。" string and that's fine).
 */
export const classifyError = (err: unknown): ClassifiedError => {
  const message =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : err == null
          ? "(no error)"
          : String(err);

  for (const matcher of MATCHERS) {
    for (const p of matcher.patterns) {
      const hit =
        typeof p === "string" ? message.includes(p) : p.test(message);
      if (hit) {
        return {code: matcher.code, message, hint: HINTS[matcher.code]};
      }
    }
  }
  return {code: "UNKNOWN", message, hint: HINTS.UNKNOWN};
};

/**
 * Stable list of codes — useful for frontend exhaustiveness checks +
 * docs generators. Keep in sync with the `ErrorCode` union.
 */
export const ALL_ERROR_CODES: ReadonlyArray<ErrorCode> = [
  "LLM_QUOTA",
  "LLM_NETWORK",
  "LLM_SCHEMA",
  "PALETTE_INVALID",
  "COMPLIANCE_BLOCK",
  "ASSET_IMAGE",
  "ASSET_AUDIO",
  "RENDER_FFMPEG",
  "BUNDLE_BUILD",
  "BROWSER_CRASH",
  "WECHAT_LOGIN",
  "DISK_FULL",
  "INFRASTRUCTURE",
  "USER_CANCELLED",
  "UNKNOWN"
];
