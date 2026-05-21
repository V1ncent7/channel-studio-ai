/**
 * Unit tests for the Phase 3 Prompt Harness.
 *
 * `generateVideoPlan` is mocked so no real LLM calls are made. Each test
 * configures the mock to return canned VideoPlan objects keyed by the
 * forwarded `hookVariantOverride`, and then asserts that the harness:
 *   - dispatches one call per variant in parallel
 *   - forwards hookVariantOverride correctly
 *   - scores / bridge-checks / CTA-validates correctly
 *   - picks the winner that passes both guards
 *   - emits the expected telemetry events
 */

import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {mkdtemp, readFile, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import type {VideoPlan, VideoScene} from "../../types";
import type {HookVariantId} from "../hook-variants";
import {ALL_BANNED_CTA_PHRASES} from "../cta-strategies";

// ── Module mocks ─────────────────────────────────────────────

const generateVideoPlanMock = vi.fn();
vi.mock("../openai", () => ({
  generateVideoPlan: (idea: string, options: unknown) =>
    generateVideoPlanMock(idea, options)
}));

type LoggedEvent = {
  step: string;
  status: string;
  latencyMs?: number;
  error?: string;
  input?: unknown;
  output?: unknown;
  meta?: Record<string, unknown>;
};

const loggedEvents: LoggedEvent[] = [];
const finalizeCalls: Array<{totalSteps: number; totalLatencyMs: number; failed: number}> = [];

vi.mock("../generation-logger", () => {
  return {
    newRunId: () => "run-test-fixed",
    createRunLogger: (runId: string) => ({
      runId,
      filePath: `/tmp/${runId}.jsonl`,
      event(partial: LoggedEvent) {
        loggedEvents.push(partial);
      },
      async timed<T>(
        _step: string,
        _meta: Record<string, unknown> | undefined,
        fn: () => Promise<T>
      ): Promise<T> {
        return fn();
      },
      finalize(summary: {totalSteps: number; totalLatencyMs: number; failed: number}) {
        finalizeCalls.push(summary);
      }
    }),
    createNoopRunLogger: () => ({
      runId: "run-noop",
      filePath: "",
      event() {},
      async timed(_step: string, _meta: unknown, fn: () => Promise<unknown>) {
        return fn();
      },
      finalize() {}
    })
  };
});

// ── Helpers ──────────────────────────────────────────────────

const makeScene = (overrides: Partial<VideoScene> = {}): VideoScene => ({
  id: overrides.id ?? "scene-1",
  title: overrides.title ?? "场景标题",
  summary: overrides.summary ?? "场景摘要",
  bullets: overrides.bullets ?? ["要点一", "要点二"],
  voiceover: overrides.voiceover ?? "这是一个场景的旁白内容",
  imagePrompt: overrides.imagePrompt ?? "visual prompt",
  durationInSeconds: overrides.durationInSeconds ?? 12,
  palette: overrides.palette ?? {
    backgroundFrom: "#fff",
    backgroundTo: "#eee",
    text: "#000",
    accent: "#f80"
  },
  ...overrides
});

const makePlan = (args: {hook: string; scene2Opener: string; callToAction: string}): VideoPlan => ({
  title: "测试标题",
  subtitle: "测试副标题",
  hook: args.hook,
  callToAction: args.callToAction,
  fps: 30,
  scenes: [
    makeScene({id: "scene-1", voiceover: args.hook}),
    makeScene({id: "scene-2", voiceover: `${args.scene2Opener}，这里是第二幕的内容`}),
    makeScene({id: "scene-3", voiceover: "核心内容场景"}),
    makeScene({id: "scene-4", voiceover: "再一个核心场景"}),
    makeScene({id: "scene-5", voiceover: "情感升华场景"}),
    makeScene({
      id: "scene-6",
      voiceover: args.callToAction,
      bullets: [args.callToAction]
    })
  ]
});

let tmpRoot = "";
beforeEach(async () => {
  loggedEvents.length = 0;
  finalizeCalls.length = 0;
  generateVideoPlanMock.mockReset();
  tmpRoot = await mkdtemp(path.join(tmpdir(), "harness-test-"));
});

afterEach(async () => {
  if (tmpRoot) await rm(tmpRoot, {recursive: true, force: true});
});

// ── Tests ────────────────────────────────────────────────────

describe("generateVariants — parallel dispatch", () => {
  it("dispatches one LLM call per hookVariantId with the override threaded", async () => {
    const {generateVariants} = await import("../prompt-harness/index");

    generateVideoPlanMock.mockImplementation(async (_idea: string, options: {hookVariantOverride?: HookVariantId}) => {
      // Return a trivially valid plan — details don't matter for dispatch assertions.
      return makePlan({
        hook: `hook-for-${options.hookVariantOverride ?? "none"}`,
        scene2Opener: "但是",
        callToAction: "记得发给爸妈，他们买菜前先看这条"
      });
    });

    const variantIds: HookVariantId[] = [
      "first_person_concrete_v1",
      "counterintuitive_warning_v1",
      "seasonal_urgency_v1"
    ];

    const result = await generateVariants({
      idea: "老人补钙避坑",
      hookVariantIds: variantIds,
      outputDir: tmpRoot
    });

    expect(generateVideoPlanMock).toHaveBeenCalledTimes(3);
    const receivedOverrides = generateVideoPlanMock.mock.calls.map(
      (c) => (c[1] as {hookVariantOverride?: HookVariantId}).hookVariantOverride
    );
    // All three variant ids must have been forwarded — set equality (parallel order may vary).
    expect(new Set(receivedOverrides)).toEqual(new Set(variantIds));

    expect(result.variants.length).toBe(3);
    // Each variant result knows which variant it came from, and the hookVariantId
    // matches the input array position (variants array is ordered by variantIndex).
    result.variants.forEach((v, i) => {
      expect(v.hookVariantId).toBe(variantIds[i]);
      expect(v.variantIndex).toBe(i);
    });
  });

  it("dispatches calls in parallel (not sequentially)", async () => {
    const {generateVariants} = await import("../prompt-harness/index");

    let inFlight = 0;
    let maxInFlight = 0;
    generateVideoPlanMock.mockImplementation(async () => {
      inFlight++;
      if (inFlight > maxInFlight) maxInFlight = inFlight;
      await new Promise((resolve) => setTimeout(resolve, 20));
      inFlight--;
      return makePlan({
        hook: "hook",
        scene2Opener: "但是",
        callToAction: "记得发给爸妈，他们买菜前先看这条"
      });
    });

    await generateVariants({
      idea: "老人补钙避坑",
      hookVariantIds: [
        "first_person_concrete_v1",
        "counterintuitive_warning_v1",
        "seasonal_urgency_v1"
      ],
      outputDir: tmpRoot
    });

    expect(maxInFlight).toBeGreaterThanOrEqual(2);
  });
});

describe("generateVariants — scoring and validation", () => {
  it("records hookScore that reflects scoreHook of plan.hook", async () => {
    const {generateVariants} = await import("../prompt-harness/index");
    const {scoreHook} = await import("../hook-variants");

    const hookA = "早上吃完钙片去买菜，走两步就膝盖发酸？";
    const hookB = "今天我们聊聊春天养生这个话题";

    generateVideoPlanMock.mockImplementation(async (_idea, options) => {
      const hook = options.hookVariantOverride === "first_person_concrete_v1" ? hookA : hookB;
      return makePlan({
        hook,
        scene2Opener: "但是",
        callToAction: "记得发给爸妈，他们买菜前先看这条"
      });
    });

    const result = await generateVariants({
      idea: "老人补钙避坑",
      hookVariantIds: ["first_person_concrete_v1", "counterintuitive_warning_v1"],
      outputDir: tmpRoot
    });

    expect(result.variants[0].hookScore).toBe(scoreHook(hookA).score);
    expect(result.variants[1].hookScore).toBe(scoreHook(hookB).score);
    expect(result.variants[0].hookScore).toBeGreaterThan(result.variants[1].hookScore);
  });

  it("runs validateSceneBridge against scenes[0]/scenes[1] voiceovers", async () => {
    const {generateVariants} = await import("../prompt-harness/index");

    generateVideoPlanMock.mockImplementation(async (_idea, options) => {
      const goodBridge = options.hookVariantOverride === "first_person_concrete_v1";
      return makePlan({
        hook: "早上吃完钙片去买菜，走两步就膝盖发酸？",
        scene2Opener: goodBridge ? "但是" : "首先",
        callToAction: "记得发给爸妈，他们买菜前先看这条"
      });
    });

    const result = await generateVariants({
      idea: "老人补钙避坑",
      hookVariantIds: ["first_person_concrete_v1", "counterintuitive_warning_v1"],
      outputDir: tmpRoot
    });

    expect(result.variants[0].bridgeOk).toBe(true);
    expect(result.variants[0].bridgeSuggestion).toBeNull();
    expect(result.variants[1].bridgeOk).toBe(false);
    expect(result.variants[1].bridgeSuggestion).toBeTruthy();
  });

  it("runs CTA banned-phrase check over the last scene / callToAction", async () => {
    const {generateVariants} = await import("../prompt-harness/index");

    // Use a guaranteed banned fragment from the registry.
    const banned = ALL_BANNED_CTA_PHRASES.find((p) => p === "觉得有用") ?? ALL_BANNED_CTA_PHRASES[0];
    expect(typeof banned).toBe("string");

    generateVideoPlanMock.mockImplementation(async (_idea, options) => {
      const cta =
        options.hookVariantOverride === "first_person_concrete_v1"
          ? "记得发给爸妈，他们买菜前先看这条"
          : `${banned}就转发给家里的亲戚朋友`;
      return makePlan({
        hook: "早上吃完钙片去买菜，走两步就膝盖发酸？",
        scene2Opener: "但是",
        callToAction: cta
      });
    });

    const result = await generateVariants({
      idea: "老人补钙避坑",
      hookVariantIds: ["first_person_concrete_v1", "counterintuitive_warning_v1"],
      outputDir: tmpRoot
    });

    expect(result.variants[0].ctaBannedHits).toEqual([]);
    expect(result.variants[1].ctaBannedHits.length).toBeGreaterThan(0);
    expect(result.variants[1].ctaBannedHits).toContain(banned);
  });
});

describe("generateVariants — winner selection", () => {
  it("prefers a guard-passing variant over a higher-score variant that fails guards", async () => {
    const {generateVariants} = await import("../prompt-harness/index");
    const {scoreHook} = await import("../hook-variants");

    // Variant A: HIGH score but missing bridge (fails guard).
    // Variant B: clearly lower score but passes both guards.
    const hookHigh = "早上吃完钙片去买菜，走两步就膝盖发酸？";
    const hookLower = "老人要注意的几件事";

    expect(scoreHook(hookHigh).score).toBeGreaterThan(scoreHook(hookLower).score);

    generateVideoPlanMock.mockImplementation(async (_idea, options) => {
      if (options.hookVariantOverride === "first_person_concrete_v1") {
        return makePlan({
          hook: hookHigh,
          scene2Opener: "首先", // weak opener — bridge fails
          callToAction: "记得发给爸妈，他们买菜前先看这条"
        });
      }
      return makePlan({
        hook: hookLower,
        scene2Opener: "但是", // bridge ok
        callToAction: "发给爸妈，让他们吃药前对照一下，我们才放心"
      });
    });

    const result = await generateVariants({
      idea: "老人补钙避坑",
      hookVariantIds: ["first_person_concrete_v1", "counterintuitive_warning_v1"],
      outputDir: tmpRoot
    });

    expect(result.winnerIndex).toBe(1);
    expect(result.winnerRationale).toMatch(/counterintuitive_warning_v1|guards/i);
  });

  it("falls back to the highest-score variant when no variant passes both guards", async () => {
    const {generateVariants} = await import("../prompt-harness/index");

    const hookHigh = "早上吃完钙片去买菜，走两步就膝盖发酸？";
    const hookLow = "聊聊春天的养生方法";

    generateVideoPlanMock.mockImplementation(async (_idea, options) => {
      if (options.hookVariantOverride === "first_person_concrete_v1") {
        return makePlan({
          hook: hookHigh,
          scene2Opener: "首先", // bridge fails
          callToAction: "记得发给爸妈，他们买菜前先看这条"
        });
      }
      return makePlan({
        hook: hookLow,
        scene2Opener: "其次", // bridge also fails
        callToAction: "记得发给爸妈，他们买菜前先看这条"
      });
    });

    const result = await generateVariants({
      idea: "老人补钙避坑",
      hookVariantIds: ["first_person_concrete_v1", "counterintuitive_warning_v1"],
      outputDir: tmpRoot
    });

    expect(result.winnerIndex).toBe(0);
    expect(result.winnerRationale).toMatch(/No variant passed both guards/);
    expect(result.winnerRationale).toMatch(/Scene 1->2 bridge missing/);
  });
});

describe("generateVariants — telemetry", () => {
  it("emits harness.variant.started / .completed / harness.winner.selected events", async () => {
    const {generateVariants} = await import("../prompt-harness/index");

    generateVideoPlanMock.mockImplementation(async () =>
      makePlan({
        hook: "早上吃完钙片去买菜，走两步就膝盖发酸？",
        scene2Opener: "但是",
        callToAction: "记得发给爸妈，他们买菜前先看这条"
      })
    );

    await generateVariants({
      idea: "老人补钙避坑",
      hookVariantIds: ["first_person_concrete_v1", "counterintuitive_warning_v1"],
      outputDir: tmpRoot
    });

    const steps = loggedEvents.map((e) => e.step);
    expect(steps).toContain("harness.run.started");
    // One started + one completed per variant
    expect(steps.filter((s) => s === "harness.variant.started").length).toBe(2);
    expect(steps.filter((s) => s === "harness.variant.completed").length).toBe(2);
    expect(steps).toContain("harness.winner.selected");

    // Finalize was called exactly once
    expect(finalizeCalls.length).toBe(1);
    expect(finalizeCalls[0].totalSteps).toBe(2);
    expect(finalizeCalls[0].failed).toBe(0);
  });

  it("writes plan files and _summary.json under outputDir", async () => {
    const {generateVariants} = await import("../prompt-harness/index");

    generateVideoPlanMock.mockImplementation(async () =>
      makePlan({
        hook: "hook text",
        scene2Opener: "但是",
        callToAction: "记得发给爸妈，他们买菜前先看这条"
      })
    );

    const result = await generateVariants({
      idea: "老人补钙避坑",
      hookVariantIds: ["first_person_concrete_v1", "counterintuitive_warning_v1"],
      outputDir: tmpRoot
    });

    // Plans exist at 01-plan.json and 02-plan.json
    for (let i = 0; i < result.variants.length; i++) {
      const planJson = await readFile(result.variants[i].planPath, "utf8");
      const parsed = JSON.parse(planJson);
      expect(parsed.scenes.length).toBe(6);
    }

    // Summary file exists and matches the returned result
    const summary = JSON.parse(await readFile(path.join(tmpRoot, "_summary.json"), "utf8"));
    expect(summary.harnessId).toBe(result.harnessId);
    expect(summary.variants.length).toBe(2);
  });
});

describe("generateVariants — input validation", () => {
  it("rejects empty idea", async () => {
    const {generateVariants} = await import("../prompt-harness/index");
    await expect(generateVariants({idea: "   "})).rejects.toThrow(/idea must be/);
  });

  it("rejects unknown hook variant ids", async () => {
    const {generateVariants} = await import("../prompt-harness/index");
    await expect(
      generateVariants({
        idea: "老人补钙避坑",
        hookVariantIds: ["not_a_real_variant" as HookVariantId],
        outputDir: tmpRoot
      })
    ).rejects.toThrow(/Unknown hook variant/);
  });

  it("rejects count > 6 (only 6 variants exist)", async () => {
    const {generateVariants} = await import("../prompt-harness/index");
    const tooMany = new Array(7).fill("first_person_concrete_v1") as HookVariantId[];
    await expect(
      generateVariants({
        idea: "老人补钙避坑",
        hookVariantIds: tooMany,
        outputDir: tmpRoot
      })
    ).rejects.toThrow(/count > 6/);
  });
});
