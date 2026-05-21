/**
 * A/B Testing Framework for Video Generation Pipeline.
 *
 * Supports comparing different engines (TTS, video, image) and prompt
 * variations side-by-side. Results are logged to a structured JSON report
 * for analysis.
 */

import {mkdir, writeFile, readFile} from "node:fs/promises";
import path from "node:path";
import type {TraceWriter} from "./trace";
import type {TtsEngine} from "./tts-engine";
import type {VideoEngine} from "./video-engine";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type AbTestVariant = {
  id: string;
  label: string;
  engine?: TtsEngine | VideoEngine | string;
  promptVariation?: string;
  config?: Record<string, unknown>;
};

export type AbTestResult = {
  variantId: string;
  label: string;
  engine: string;
  durationMs: number;
  outputPath?: string;
  outputSizeBytes?: number;
  error?: string;
  metadata?: Record<string, unknown>;
};

export type AbTestReport = {
  testId: string;
  testName: string;
  createdAt: string;
  sceneId?: string;
  variants: AbTestVariant[];
  results: AbTestResult[];
  winner?: string;
  notes?: string;
};

export type AbTestSuite = {
  suiteId: string;
  suiteName: string;
  createdAt: string;
  tests: AbTestReport[];
  summary?: AbTestSuiteSummary;
};

export type AbTestSuiteSummary = {
  totalTests: number;
  engineWins: Record<string, number>;
  averageDurationMs: Record<string, number>;
  recommendations: string[];
};

// ---------------------------------------------------------------------------
// Test runner
// ---------------------------------------------------------------------------

export const createAbTestId = (): string => {
  return `ab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
};

/**
 * Run a single A/B test comparing multiple variants of a generation step.
 *
 * The `runVariant` callback receives each variant and should return the
 * result metadata. Timing is measured automatically.
 */
export const runAbTest = async ({
  testName,
  sceneId,
  variants,
  runVariant,
  trace
}: {
  testName: string;
  sceneId?: string;
  variants: AbTestVariant[];
  runVariant: (variant: AbTestVariant) => Promise<Omit<AbTestResult, "variantId" | "label" | "durationMs">>;
  trace?: TraceWriter;
}): Promise<AbTestReport> => {
  const testId = createAbTestId();

  await trace?.log("ab.start", `A/B 测试开始：${testName}`, {
    testId,
    sceneId,
    variantCount: variants.length,
    variants: variants.map((v) => v.id)
  });

  const results: AbTestResult[] = [];

  for (const variant of variants) {
    const startTime = Date.now();
    try {
      const result = await runVariant(variant);
      results.push({
        ...result,
        variantId: variant.id,
        label: variant.label,
        engine: result.engine || variant.engine || "unknown",
        durationMs: Date.now() - startTime
      });
    } catch (error) {
      results.push({
        variantId: variant.id,
        label: variant.label,
        engine: variant.engine ?? "unknown",
        durationMs: Date.now() - startTime,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  const report: AbTestReport = {
    testId,
    testName,
    createdAt: new Date().toISOString(),
    sceneId,
    variants,
    results
  };

  await trace?.log("ab.complete", `A/B 测试完成：${testName}`, {
    testId,
    successCount: results.filter((r) => !r.error).length,
    failCount: results.filter((r) => r.error).length
  });

  return report;
};

// ---------------------------------------------------------------------------
// Suite management
// ---------------------------------------------------------------------------

export const createAbTestSuite = (suiteName: string): AbTestSuite => ({
  suiteId: `suite-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  suiteName,
  createdAt: new Date().toISOString(),
  tests: []
});

export const addTestToSuite = (suite: AbTestSuite, test: AbTestReport): void => {
  suite.tests.push(test);
};

/**
 * Analyze a test suite and produce a summary with engine win counts,
 * average timings, and actionable recommendations.
 */
export const summarizeSuite = (suite: AbTestSuite): AbTestSuiteSummary => {
  const engineWins: Record<string, number> = {};
  const engineDurations: Record<string, number[]> = {};

  for (const test of suite.tests) {
    const successfulResults = test.results.filter((r) => !r.error);
    if (successfulResults.length === 0) continue;

    // Determine winner by fastest successful completion
    const sorted = [...successfulResults].sort((a, b) => a.durationMs - b.durationMs);
    const winnerEngine = sorted[0].engine;
    engineWins[winnerEngine] = (engineWins[winnerEngine] ?? 0) + 1;

    for (const result of successfulResults) {
      if (!engineDurations[result.engine]) engineDurations[result.engine] = [];
      engineDurations[result.engine].push(result.durationMs);
    }
  }

  const averageDurationMs: Record<string, number> = {};
  for (const [engine, durations] of Object.entries(engineDurations)) {
    averageDurationMs[engine] = Math.round(durations.reduce((sum, d) => sum + d, 0) / durations.length);
  }

  const recommendations: string[] = [];

  // Generate recommendations based on data
  const engines = Object.keys(engineWins);
  if (engines.length > 1) {
    const topEngine = engines.sort((a, b) => (engineWins[b] ?? 0) - (engineWins[a] ?? 0))[0];
    recommendations.push(`${topEngine} 在多数测试中表现最优，建议作为默认引擎。`);

    // Check for cost-quality tradeoffs
    const fastestEngine = Object.entries(averageDurationMs).sort((a, b) => a[1] - b[1])[0]?.[0];
    if (fastestEngine && fastestEngine !== topEngine) {
      recommendations.push(
        `${fastestEngine} 平均速度最快（${averageDurationMs[fastestEngine]}ms），适合对时效要求高的场景。`
      );
    }
  }

  // Check for high failure rates
  for (const test of suite.tests) {
    const failedResults = test.results.filter((r) => r.error);
    if (failedResults.length > 0) {
      for (const failed of failedResults) {
        const key = failed.engine;
        const existing = recommendations.find((r) => r.includes(`${key} 出现失败`));
        if (!existing) {
          recommendations.push(`${key} 出现失败（${failed.error?.slice(0, 60)}），建议配置备选引擎。`);
        }
      }
    }
  }

  suite.summary = {
    totalTests: suite.tests.length,
    engineWins,
    averageDurationMs,
    recommendations
  };

  return suite.summary;
};

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

const AB_TEST_DIR = "out/ab-tests";

export const saveAbTestSuite = async (suite: AbTestSuite): Promise<string> => {
  const dir = path.resolve(AB_TEST_DIR);
  await mkdir(dir, {recursive: true});
  const filePath = path.join(dir, `${suite.suiteId}.json`);
  await writeFile(filePath, JSON.stringify(suite, null, 2), "utf8");
  return filePath;
};

export const loadAbTestSuite = async (suiteId: string): Promise<AbTestSuite> => {
  const filePath = path.resolve(AB_TEST_DIR, `${suiteId}.json`);
  const content = await readFile(filePath, "utf8");
  return JSON.parse(content) as AbTestSuite;
};

// ---------------------------------------------------------------------------
// Quick comparison helpers
// ---------------------------------------------------------------------------

/**
 * Compare TTS engines on a given text. Returns a report showing which
 * engine produced audio fastest and with what quality characteristics.
 */
export const compareTtsEngines = async ({
  text,
  engines,
  voiceProfileId,
  trace
}: {
  text: string;
  engines: TtsEngine[];
  voiceProfileId?: string;
  trace?: TraceWriter;
}): Promise<AbTestReport> => {
  const {synthesizeSpeech} = await import("./tts-engine");
  const {resolveVoiceProfile} = await import("./voice-presets");
  const voiceProfile = resolveVoiceProfile(voiceProfileId);

  return runAbTest({
    testName: "TTS 引擎对比",
    variants: engines.map((engine) => ({
      id: `tts-${engine}`,
      label: `${engine} TTS`,
      engine
    })),
    runVariant: async (variant) => {
      const result = await synthesizeSpeech(text, {
        engine: variant.engine as TtsEngine,
        voiceProfile,
        trace
      });
      return {
        engine: variant.engine as string,
        metadata: {
          durationInSeconds: result.durationInSeconds,
          audioSizeBytes: result.audioBuffer.length,
          subtitleSegments: result.subtitleSegments.length,
          engine: result.engine
        }
      };
    },
    trace
  });
};

/**
 * Compare video generation engines on a given prompt + reference image.
 */
export const compareVideoEngines = async ({
  prompt,
  referenceImagePath,
  format,
  engines,
  outputDir,
  trace
}: {
  prompt: string;
  referenceImagePath?: string;
  format: "portrait" | "landscape";
  engines: VideoEngine[];
  outputDir: string;
  trace?: TraceWriter;
}): Promise<AbTestReport> => {
  const {generateVideo} = await import("./video-engine");

  return runAbTest({
    testName: "视频生成引擎对比",
    variants: engines.map((engine) => ({
      id: `video-${engine}`,
      label: `${engine} Video`,
      engine
    })),
    runVariant: async (variant) => {
      const outputPath = path.join(outputDir, `${variant.id}.mp4`);
      const result = await generateVideo({
        prompt,
        referenceImagePath,
        format,
        outputPath,
        engine: variant.engine as VideoEngine,
        trace
      });
      return {
        engine: variant.engine as string,
        outputPath: result.videoPath,
        metadata: {
          durationInSeconds: result.durationInSeconds,
          engine: result.engine
        }
      };
    },
    trace
  });
};
