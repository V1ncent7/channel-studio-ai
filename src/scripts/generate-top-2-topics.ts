/**
 * Generate fully-formed video plans + cover metadata + WeChat descriptions
 * for the top 2 data-predicted topics. Validates each plan through the
 * upgraded pipeline (hook scoring, role-based voiceover, formula injection).
 *
 * Outputs to: data_analysis/generated-top-2/
 *   - topic-{n}/plan.json                 : full VideoPlan
 *   - topic-{n}/cover-image-spec.json     : cover layout + prompt
 *   - topic-{n}/wechat-description.txt    : ready-to-post caption
 *   - topic-{n}/README.md                 : human-readable summary
 */
import "../lib/env";
import {mkdir, writeFile} from "node:fs/promises";
import path from "node:path";
import {generateVideoPlan} from "../lib/openai";
import {scoreHook} from "../lib/hook-variants";
import {classifyTopicTier, CHANNEL_BASELINES} from "../lib/performance-insights";
import {estimateSpeechDuration} from "../lib/duration-estimator";
import type {VideoPlan} from "../types";

const OUT_DIR = path.resolve("data_analysis", "generated-top-2");

type TopicSpec = {
  slug: string;
  idea: string;
  predictedTier: "S" | "A";
  predictedViews: number;
  predictedCompletion: number;
  formulaId: string;
  rationale: string;
};

const TOPICS: TopicSpec[] = [
  {
    slug: "01-calcium-leg-cramp",
    idea: "吃了钙片还腿抽筋？别急，先看看你有没有做错这两件事。针对中老年补钙后仍腿抽筋的常见困扰，讲清楚补钙时间、维生素D 搭配、水分摄入这三个常被忽视的关键，给出晚上睡前的具体操作方法。",
    predictedTier: "S",
    predictedViews: 480,
    predictedCompletion: 12.0,
    formulaId: "counter-intuitive",
    rationale: "复刻最佳视频《吃了钙片还总膝盖发酸》(467播放,5转发)的公式，同类目扩展。"
  },
  {
    slug: "02-daily-steps-knee",
    idea: "60岁后每天走多少步最健康？不是1万，很多人都在伤膝盖。讲清楚中老年适合的每日步数区间（6000-8000步），以及走路姿势、鞋底选择、时间段三个常见误区，给出'三分钟自测膝盖状态'的方法。",
    predictedTier: "S",
    predictedViews: 450,
    predictedCompletion: 12.0,
    formulaId: "counter-intuitive",
    rationale: "反常识破除'万步神话'，针对'天天散步总膝盖疼'(310播放)同类目延伸。"
  }
];

// ── Helpers ────────────────────────────────────────────────────

const analyzePlan = (plan: VideoPlan) => {
  const hookScore = scoreHook(plan.hook);
  const sceneLengths = plan.scenes.map((s) => s.voiceover.length);
  const hookLen = sceneLengths[0] ?? 0;
  const ctaLen = sceneLengths[sceneLengths.length - 1] ?? 0;
  const coreLens = sceneLengths.slice(1, -1);
  const coreAvg = coreLens.length > 0
    ? Math.round(coreLens.reduce((a, b) => a + b, 0) / coreLens.length)
    : 0;

  // Estimated duration
  const totalDuration = plan.scenes.reduce((sum, scene, i) => {
    const role: "hook" | "core" | "cta" =
      i === 0 ? "hook" : i === plan.scenes.length - 1 ? "cta" : "core";
    return sum + estimateSpeechDuration(scene.voiceover, {sceneRole: role});
  }, 0);

  // Topic tier + formula matches
  const fullText = [plan.title, plan.subtitle, plan.hook, ...plan.scenes.map((s) => s.voiceover)].join(" ");
  const topicTier = classifyTopicTier(fullText);

  return {
    hookScore,
    sceneLengths,
    hookLen,
    ctaLen,
    coreAvg,
    totalDurationSec: Math.round(totalDuration * 10) / 10,
    topicTier
  };
};

const buildCoverSpec = (plan: VideoPlan, topic: TopicSpec) => {
  // Cover spec tailored to WeChat algorithm (trust + large title)
  const dominantColor = "#d4742a"; // warm orange — high elderly appeal
  const accentColor = "#f5e6b8";   // soft yellow for highlight

  return {
    platform: "wechat-video-channel",
    format: "portrait-9-16",
    layout: {
      backgroundStyle: "warm-gradient",
      primaryTitle: {
        text: plan.title,
        position: "top-center",
        fontSize: "hero",
        color: "#ffffff",
        strokeColor: "#d4742a",
        maxChars: 8
      },
      subtitle: {
        text: plan.subtitle,
        position: "below-title",
        fontSize: "large",
        color: accentColor,
        maxChars: 11
      },
      mainVisual: {
        description: plan.scenes[0]?.imagePrompt ?? "",
        focus: "warm elderly subject, soft natural light, close-up"
      },
      badge: {
        text: "中老年必看",
        color: "#d4742a",
        position: "top-left"
      }
    },
    colorStrategy: {
      dominant: dominantColor,
      accent: accentColor,
      rationale: "温暖橙色高吸引力 + 柔和金色强调，增加信任感"
    },
    generationPrompt: [
      "Vertical 9:16 cover image for WeChat 视频号",
      "Style: realistic, warm, trustworthy — NOT clickbait-y",
      "Subject: one friendly elderly figure, close-up, natural lighting",
      `Main title area (top 1/3): reserves space for "${plan.title}"`,
      "No text in image — text is overlaid in post-processing",
      "Color palette: warm orange primary, soft yellow accent, clean neutral background",
      "High readability at small thumbnail size"
    ].join(". ")
  };
};

const buildWechatDescription = (plan: VideoPlan, topic: TopicSpec) => {
  // WeChat post description — under 100 chars with topic hashtags
  const coreHook = plan.hook.replace(/[，。？！,.?!]$/, "");
  const hashtags = [
    "#中老年养生",
    "#健康科普",
    topic.slug.includes("calcium") ? "#补钙" : "#健康走路",
    topic.slug.includes("knee") ? "#护膝" : "#骨骼健康"
  ];
  const lines = [
    coreHook + "~",
    plan.callToAction,
    "",
    hashtags.join(" ")
  ];
  return lines.join("\n");
};

// ── Main ───────────────────────────────────────────────────────

console.log("=".repeat(60));
console.log("Generating top-2 predicted topics with optimized pipeline");
console.log("=".repeat(60));

await mkdir(OUT_DIR, {recursive: true});

const summary: Array<Record<string, unknown>> = [];

for (const topic of TOPICS) {
  console.log(`\n▶ Topic: ${topic.slug}`);
  console.log(`  Idea: ${topic.idea.substring(0, 60)}...`);

  const topicDir = path.join(OUT_DIR, topic.slug);
  await mkdir(topicDir, {recursive: true});

  try {
    // 1. Generate plan using our optimized pipeline (fast mode to reduce
    //    request size; iterative mode drops the Ark socket consistently).
    const plan = await generateVideoPlan(topic.idea, {qualityMode: "fast"});

    // 2. Analyze the plan quality
    const analysis = analyzePlan(plan);
    console.log(`  ✓ plan: ${plan.scenes.length} scenes, ${analysis.totalDurationSec}s`);
    console.log(`    hook score: ${analysis.hookScore.score} | core avg: ${analysis.coreAvg} chars`);

    // 3. Build cover metadata
    const coverSpec = buildCoverSpec(plan, topic);

    // 4. Build WeChat description
    const wechatDesc = buildWechatDescription(plan, topic);

    // 5. Write all outputs
    await writeFile(path.join(topicDir, "plan.json"), JSON.stringify(plan, null, 2) + "\n", "utf8");
    await writeFile(path.join(topicDir, "cover-image-spec.json"), JSON.stringify(coverSpec, null, 2) + "\n", "utf8");
    await writeFile(path.join(topicDir, "wechat-description.txt"), wechatDesc, "utf8");

    // 6. Build a human-readable README
    const readme = [
      `# ${plan.title} — ${plan.subtitle}`,
      "",
      `**Topic ID**: ${topic.slug}`,
      `**Predicted**: ${topic.predictedViews}+ views, ${topic.predictedCompletion}% completion`,
      `**Formula**: ${topic.formulaId}`,
      `**Rationale**: ${topic.rationale}`,
      "",
      "## Generated quality metrics",
      "",
      `| Metric | Value | Target |`,
      `|--------|-------|--------|`,
      `| Hook score | **${analysis.hookScore.score}** | ≥ 70 |`,
      `| Hook length | ${analysis.hookLen} chars | 40–60 |`,
      `| Core avg length | ${analysis.coreAvg} chars | 80–130 |`,
      `| CTA length | ${analysis.ctaLen} chars | 30–50 |`,
      `| Total duration | ${analysis.totalDurationSec}s | 70–90s |`,
      `| Topic tier | ${analysis.topicTier} | S |`,
      "",
      "## Hook score breakdown",
      "",
      Object.entries(analysis.hookScore.breakdown)
        .map(([k, v]) => `- ${k}: ${v > 0 ? "+" : ""}${v}`)
        .join("\n"),
      "",
      `**Hook text**: ${plan.hook}`,
      "",
      "## Scenes",
      "",
      ...plan.scenes.map((scene, i) => {
        const role = i === 0 ? "Hook" : i === plan.scenes.length - 1 ? "CTA" : `Core ${i}`;
        return [
          `### Scene ${i + 1} — ${role}: ${scene.title}`,
          `- **Voiceover** (${scene.voiceover.length} chars): ${scene.voiceover}`,
          `- **Bullets**: ${scene.bullets.join(" | ")}`,
          `- **Image prompt**: ${scene.imagePrompt}`,
          ""
        ].join("\n");
      }),
      "",
      "## WeChat description",
      "",
      "```",
      wechatDesc,
      "```",
      "",
      "## Comment hook",
      "",
      plan.commentHookQuestion ?? "(not generated)",
      "",
      "## Next steps to render this video",
      "",
      "```bash",
      `npm run assets -- --plan ${path.relative(process.cwd(), path.join(topicDir, "plan.json"))} --format portrait`,
      `npm run render:video -- --plan ${path.relative(process.cwd(), path.join(topicDir, "plan.json"))} --assets out/portrait-assets.json --format portrait --output ${path.relative(process.cwd(), path.join(topicDir, "video.mp4"))}`,
      "```"
    ].join("\n");

    await writeFile(path.join(topicDir, "README.md"), readme, "utf8");

    summary.push({
      slug: topic.slug,
      title: plan.title,
      hookScore: analysis.hookScore.score,
      coreAvgChars: analysis.coreAvg,
      totalDurationSec: analysis.totalDurationSec,
      topicTier: analysis.topicTier,
      predictedViews: topic.predictedViews,
      predictedCompletion: topic.predictedCompletion,
      passes: analysis.hookScore.score >= 65 && analysis.coreAvg >= 60
    });

    console.log(`  ✓ saved to ${path.relative(process.cwd(), topicDir)}`);
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    const cause = error instanceof Error && "cause" in error ? (error as any).cause : null;
    console.error(`  ✗ failed: ${errMsg}`);
    if (cause) console.error(`    cause:`, cause);
    if (error instanceof Error && error.stack) console.error(error.stack.split("\n").slice(0, 5).join("\n"));
    summary.push({slug: topic.slug, error: errMsg, cause: String(cause)});
  }
}

// Write top-level summary
await writeFile(
  path.join(OUT_DIR, "summary.json"),
  JSON.stringify({
    generatedAt: new Date().toISOString(),
    baselines: CHANNEL_BASELINES,
    topics: summary
  }, null, 2) + "\n",
  "utf8"
);

console.log("\n" + "=".repeat(60));
console.log(`✓ Output: ${OUT_DIR}`);
console.log("\nSummary:");
summary.forEach((s: any) => {
  if (s.error) console.log(`  ✗ ${s.slug}: ${s.error}`);
  else console.log(`  ${s.passes ? "✓" : "⚠"} ${s.slug}: hook=${s.hookScore}, core=${s.coreAvgChars}c, dur=${s.totalDurationSec}s, tier=${s.topicTier}`);
});
