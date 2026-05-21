import {describe, it, expect} from "vitest";
import {classifyError, ALL_ERROR_CODES} from "../error-codes";

describe("classifyError — pipeline failure taxonomy (BP-5)", () => {
  it("classifies ARK 429 / quota errors", () => {
    expect(classifyError(new Error("HTTP 429: rate limit exceeded")).code).toBe(
      "LLM_QUOTA"
    );
    expect(classifyError(new Error("insufficient_quota")).code).toBe(
      "LLM_QUOTA"
    );
    expect(classifyError(new Error("余额不足，请充值")).code).toBe("LLM_QUOTA");
  });

  it("classifies network timeouts / 5xx", () => {
    expect(classifyError(new Error("fetch failed: ECONNRESET")).code).toBe(
      "LLM_NETWORK"
    );
    expect(classifyError(new Error("ETIMEDOUT")).code).toBe("LLM_NETWORK");
    expect(classifyError(new Error("HTTP 503 Service Unavailable")).code).toBe(
      "LLM_NETWORK"
    );
  });

  it("classifies Zod schema repair exhaustion", () => {
    expect(
      classifyError(new Error("Zod parse error: Unexpected token at scenes[0]"))
        .code
    ).toBe("LLM_SCHEMA");
    expect(
      classifyError(new Error("JSON repair exhausted after 3 attempts")).code
    ).toBe("LLM_SCHEMA");
  });

  it("classifies palette-specific errors (must beat LLM_SCHEMA)", () => {
    // palette failures often come through Zod, so PALETTE_INVALID must be
    // checked before LLM_SCHEMA in MATCHERS — assert that here.
    expect(
      classifyError(
        new Error("palette.backgroundFrom must contain at least 4 characters")
      ).code
    ).toBe("PALETTE_INVALID");
  });

  it("classifies compliance hard blocks", () => {
    expect(
      classifyError(new Error("compliance blocking match on 医疗资质")).code
    ).toBe("COMPLIANCE_BLOCK");
    expect(
      classifyError(new Error("硬性禁词无法软化：根治高血压")).code
    ).toBe("COMPLIANCE_BLOCK");
  });

  it("classifies image vs audio asset failures distinctly", () => {
    expect(classifyError(new Error("Seedream API 500")).code).toBe(
      "ASSET_IMAGE"
    );
    expect(classifyError(new Error("content policy violation")).code).toBe(
      "ASSET_IMAGE"
    );
    expect(classifyError(new Error("Volcengine TTS auth failed")).code).toBe(
      "ASSET_AUDIO"
    );
    expect(classifyError(new Error("MiniMax TTS 429")).code).toBe(
      "ASSET_AUDIO"
    );
  });

  it("classifies render failures", () => {
    expect(classifyError(new Error("ffmpeg exited 137")).code).toBe(
      "RENDER_FFMPEG"
    );
    expect(classifyError(new Error("Remotion bundler crashed")).code).toBe(
      "RENDER_FFMPEG"
    );
  });

  it("classifies Playwright / browser crashes (BP-2 root cause)", () => {
    expect(
      classifyError(
        new Error(
          "browserType.launchPersistentContext: Target page, context or browser has been closed"
        )
      ).code
    ).toBe("BROWSER_CRASH");
    expect(classifyError(new Error("发布助手失败")).code).toBe(
      "BROWSER_CRASH"
    );
  });

  it("classifies infrastructure / process-kill failures (BP-1)", () => {
    expect(classifyError(new Error("服务器重启中断。")).code).toBe(
      "INFRASTRUCTURE"
    );
    expect(
      classifyError(
        new Error("crash-recovery: generating > 60min with no bundle on disk")
      ).code
    ).toBe("INFRASTRUCTURE");
    expect(classifyError(new Error("SIGTERM received")).code).toBe(
      "INFRASTRUCTURE"
    );
  });

  it("classifies user cancellation", () => {
    expect(classifyError(new Error("任务已被用户取消。")).code).toBe(
      "USER_CANCELLED"
    );
    expect(classifyError(new Error("AbortError")).code).toBe("USER_CANCELLED");
  });

  it("falls back to UNKNOWN for unmatched errors", () => {
    expect(classifyError(new Error("foo bar baz")).code).toBe("UNKNOWN");
    expect(classifyError(null).code).toBe("UNKNOWN");
    expect(classifyError(undefined).code).toBe("UNKNOWN");
  });

  it("preserves the raw message for diagnostics", () => {
    const raw = "Zod: scenes[2].voiceover too short";
    expect(classifyError(new Error(raw)).message).toBe(raw);
  });

  it("returns a hint sentence for every code", () => {
    for (const code of ALL_ERROR_CODES) {
      // Pick a guaranteed pattern for each — we just need any error that maps to that code
      const probe = new Error(
        code === "LLM_QUOTA"
          ? "HTTP 429"
          : code === "LLM_NETWORK"
            ? "ETIMEDOUT"
            : code === "LLM_SCHEMA"
              ? "Zod parse"
              : code === "PALETTE_INVALID"
                ? "palette.backgroundFrom"
                : code === "COMPLIANCE_BLOCK"
                  ? "compliance block"
                  : code === "ASSET_IMAGE"
                    ? "Seedream"
                    : code === "ASSET_AUDIO"
                      ? "TTS"
                      : code === "RENDER_FFMPEG"
                        ? "ffmpeg"
                        : code === "BUNDLE_BUILD"
                          ? "bundle failed"
                          : code === "BROWSER_CRASH"
                            ? "Playwright"
                            : code === "WECHAT_LOGIN"
                              ? "wechat login"
                              : code === "DISK_FULL"
                                ? "ENOSPC"
                                : code === "INFRASTRUCTURE"
                                  ? "SIGTERM"
                                  : code === "USER_CANCELLED"
                                    ? "aborted"
                                    : "unmatched gibberish"
      );
      const classified = classifyError(probe);
      expect(classified.code).toBe(code);
      expect(classified.hint).toBeTruthy();
      expect(classified.hint.length).toBeGreaterThanOrEqual(8);
    }
  });
});
