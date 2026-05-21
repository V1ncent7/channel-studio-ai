/**
 * classify-log — verify each rule fires on its representative Chinese
 * fixture. The rule book is the source of truth for the regex tier;
 * these tests lock the public contract so refactors can't silently
 * drop a rule.
 */

import {describe, expect, it} from "vitest";

import {classifyLogMessage, _RULE_COUNT} from "../classify-log";

describe("classifyLogMessage — rule count guard", () => {
  it("has at least 25 rules (per S5 acceptance criteria)", () => {
    expect(_RULE_COUNT).toBeGreaterThanOrEqual(25);
  });
});

describe("classifyLogMessage — creative tier", () => {
  it("matches 准备创作脑暴 → creative active", () => {
    const r = classifyLogMessage("script", "准备创作脑暴…");
    expect(r?.node).toBe("creative");
    expect(r?.state).toBe("active");
  });

  it("matches 创意纲要已生成 → creative done", () => {
    const r = classifyLogMessage("script", "创意纲要已生成");
    expect(r?.node).toBe("creative");
    expect(r?.state).toBe("done");
  });

  it("matches 对齐时令 → creative active", () => {
    const r = classifyLogMessage("script", "对齐时令：清明");
    expect(r?.node).toBe("creative");
    expect(r?.state).toBe("active");
  });
});

describe("classifyLogMessage — script tier", () => {
  it("matches 脚本达标 → script done", () => {
    const r = classifyLogMessage("script", "脚本达标，进入合规检查");
    expect(r?.node).toBe("script");
    expect(r?.state).toBe("done");
  });

  it("matches 旁白偏短 → script active with warning", () => {
    const r = classifyLogMessage("script", "旁白偏短，正在扩写");
    expect(r?.node).toBe("script");
    expect(r?.state).toBe("active");
    expect(r?.isWarning).toBe(true);
  });

  it("matches 场景衔接 → script active with warning", () => {
    const r = classifyLogMessage("script", "场景 1→2 缺衔接，修订中");
    expect(r?.node).toBe("script");
    expect(r?.isWarning).toBe(true);
  });

  it("matches CTA banned → script active with warning", () => {
    const r = classifyLogMessage("script", "CTA 命中禁用短语，正在重写");
    expect(r?.node).toBe("script");
    expect(r?.isWarning).toBe(true);
  });

  it("matches 第 N 轮评估 → script active", () => {
    const r = classifyLogMessage("script", "第 3 轮评估：得分 85/100");
    expect(r?.node).toBe("script");
    expect(r?.state).toBe("active");
  });

  it("matches 钩子变体 → script active", () => {
    const r = classifyLogMessage("script", "选定钩子变体：health-1");
    expect(r?.node).toBe("script");
  });
});

describe("classifyLogMessage — compliance tier", () => {
  it("matches 合规通过 → compliance done", () => {
    const r = classifyLogMessage("system", "合规闸门通过");
    expect(r?.node).toBe("compliance");
    expect(r?.state).toBe("done");
  });

  it("matches 合规拦截 → compliance failed", () => {
    const r = classifyLogMessage("system", "合规拦截：3 条 block 规则命中");
    expect(r?.node).toBe("compliance");
    expect(r?.state).toBe("failed");
  });

  it("matches 合规检测 → compliance active", () => {
    const r = classifyLogMessage("system", "合规检测中，扫描所有场景");
    expect(r?.node).toBe("compliance");
    expect(r?.state).toBe("active");
  });
});

describe("classifyLogMessage — assets tier", () => {
  it("matches 正在生成图片 → assets active", () => {
    const r = classifyLogMessage("images", "正在生成图片 2/5…");
    expect(r?.node).toBe("assets");
    expect(r?.state).toBe("active");
  });

  it("matches TTS → assets active", () => {
    const r = classifyLogMessage("tts", "TTS 配音合成中");
    expect(r?.node).toBe("assets");
    expect(r?.state).toBe("active");
  });

  it("matches 资产生成完成 → assets done", () => {
    const r = classifyLogMessage("system", "资产生成完成");
    expect(r?.node).toBe("assets");
    expect(r?.state).toBe("done");
  });

  it("matches seedance → assets active", () => {
    const r = classifyLogMessage("system", "Seedance 视频镜头生成中");
    expect(r?.node).toBe("assets");
  });
});

describe("classifyLogMessage — render tier", () => {
  it("matches 开始渲染 → render active", () => {
    const r = classifyLogMessage("render", "开始渲染最终成片");
    expect(r?.node).toBe("render");
    expect(r?.state).toBe("active");
  });

  it("matches 成片已输出 → render done", () => {
    const r = classifyLogMessage("system", "商业化成片已输出");
    expect(r?.node).toBe("render");
    expect(r?.state).toBe("done");
  });

  it("matches 发布包已就绪 → render done", () => {
    const r = classifyLogMessage("system", "发布包已生成");
    expect(r?.node).toBe("render");
    expect(r?.state).toBe("done");
  });
});

describe("classifyLogMessage — cancellation", () => {
  it("matches 任务已取消 → failed", () => {
    const r = classifyLogMessage("system", "任务已取消");
    expect(r?.state).toBe("failed");
    expect(r?.isWarning).toBe(true);
  });
});

describe("classifyLogMessage — unknown fallback", () => {
  it("returns null for unrelated text", () => {
    const r = classifyLogMessage("system", "这是一段完全无关的随机文本 abc 123");
    expect(r).toBeNull();
  });

  it("returns null for empty string", () => {
    const r = classifyLogMessage("system", "");
    expect(r).toBeNull();
  });
});
