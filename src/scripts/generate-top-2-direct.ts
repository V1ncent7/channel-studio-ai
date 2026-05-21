/**
 * Direct-to-Ark generator that bypasses the complex iterative plan agent
 * (which has been hitting socket-close errors). Uses our new data-driven
 * prompt + title formulas + hook scoring to produce plans for the top 2
 * predicted topics.
 *
 * Output: data_analysis/generated-top-2/
 */
import "../lib/env";
import {mkdir, writeFile} from "node:fs/promises";
import path from "node:path";
import {scoreHook} from "../lib/hook-variants";
import {
  classifyTopicTier,
  CHANNEL_BASELINES,
  WINNING_TITLE_FORMULAS
} from "../lib/performance-insights";
import {estimateSpeechDuration} from "../lib/duration-estimator";
import {videoPlanSchema} from "../schema";
import type {VideoPlan} from "../types";

const OUT_DIR = path.resolve("data_analysis", "generated-top-2");

// ── System prompt — optimized for data-proven patterns ──────────

const SYSTEM_PROMPT = `你是一位专为微信视频号中老年受众（50岁以上）创作短视频脚本的资深策划。
输出必须是一个完整的JSON对象，字段严格符合schema。

受众特征：
- 中老年人，关注健康、家庭、节气养生
- 最在乎的行为：转发给家人（而不是点赞）
- 高峰收看时间：早上6-9点 或 晚上7-10点

标题公式（严格使用以下之一——已被真实数据验证）：
1. 身体症状公式（最佳）："[吃了/做了某事]还总[身体部位][症状]？[数字]个[方法类型]，[情感收益]"
2. 反常识公式："[日常行为]总[症状]？原来是做错了[数字]件常做的事"
3. 节气警示公式："[节气]时节别乱[动词]，做好这[数字]件事"
4. 年龄公式："[年龄]后[日常行为]你[做对/错]了吗？"

硬性规则：
- hook（第一场景旁白）必须：
  * 40-60字
  * 包含身体部位或年龄标识（如"60岁后"/"膝盖"/"腰"/"肝"）
  * 包含具体数字（"3个"/"两件"/"5种"——不要"一些"/"几种"）
  * 包含反常识或警示词（"原来"/"居然"/"千万别"/"赶紧"）
- 核心场景（scenes 2到倒数第二）旁白：必须80-130字
- 末场景（CTA）旁白：必须30-50字，只有一个动作（收藏或转发，不要同时）
- 严禁使用："让我们"/"接下来"/"今天给大家"/"非常重要"/"众所周知"
- 一句话不超过25字，加逗号制造停顿
- 不准英文、不准网络用语、不准专业术语

视频结构（6个场景）：
- 场景1：hook（痛点+数字+反常识）
- 场景2：问题共鸣（"你是不是也……"）
- 场景3-5：核心干货（每个场景一个独立观点，包含具体做法和家人情感触发）
- 场景6：CTA（转发给家人/收藏备用，加评论引导问题）

cover字段：title ≤ 8个中文字符；subtitle ≤ 11个中文字符。
每个scene有2-4个bullet，每个bullet ≤ 15字。
durationInSeconds：每个场景12-16秒；总时长70-90秒。`;

// ── Topics ──────────────────────────────────────────────────────

type TopicSpec = {
  slug: string;
  idea: string;
  predictedTier: "S" | "A";
  predictedViews: number;
  predictedCompletion: number;
  formulaId: string;
  rationale: string;
  suggestedPalette: {
    backgroundFrom: string;
    backgroundTo: string;
    text: string;
    accent: string;
  };
};

const TOPICS: TopicSpec[] = [
  {
    slug: "01-calcium-leg-cramp",
    idea: "主题：吃了钙片还总腿抽筋？别急，先看看你有没有做错这两件事。内容方向：补钙时机（晚上而非白天）、维生素D搭配、水分摄入三个常被忽视的关键，给出睡前3分钟的具体操作方法。目标受众：补钙但效果差的中老年人。",
    predictedTier: "S",
    predictedViews: 480,
    predictedCompletion: 12.0,
    formulaId: "problem-number-benefit",
    rationale: "复刻最佳视频《吃了钙片还总膝盖发酸》(467播放,5转发)的身体症状公式。",
    suggestedPalette: {
      backgroundFrom: "#f5e6b8",
      backgroundTo: "#d4742a",
      text: "#3a2618",
      accent: "#b54c20"
    }
  },
  {
    slug: "02-daily-steps-knee",
    idea: "主题：60岁后每天走多少步最健康？不是1万，很多人都在伤膝盖。内容方向：科学步数区间（6000-8000步）、走路姿势（不要甩臂幅度过大）、鞋底选择、时间段（饭后半小时）三个常见误区。目标受众：天天散步但膝盖不舒服的中老年人。",
    predictedTier: "S",
    predictedViews: 450,
    predictedCompletion: 12.0,
    formulaId: "counter-intuitive",
    rationale: "反常识破除'万步神话'，针对'天天散步总膝盖疼'(310播放)同类目延伸。",
    suggestedPalette: {
      backgroundFrom: "#e8f3f0",
      backgroundTo: "#4a9d8e",
      text: "#1a3a36",
      accent: "#c4884a"
    }
  }
];

// ── JSON schema ─────────────────────────────────────────────────

const PLAN_SCHEMA = {
  type: "object",
  required: ["title", "subtitle", "hook", "callToAction", "fps", "scenes", "commentHookQuestion"],
  properties: {
    title: {type: "string", maxLength: 8},
    subtitle: {type: "string", maxLength: 11},
    hook: {type: "string"},
    callToAction: {type: "string"},
    commentHookQuestion: {type: "string"},
    fps: {type: "integer", minimum: 24, maximum: 60},
    scenes: {
      type: "array",
      minItems: 6,
      maxItems: 6,
      items: {
        type: "object",
        required: ["id", "title", "summary", "bullets", "voiceover", "imagePrompt", "durationInSeconds", "palette"],
        properties: {
          id: {type: "string"},
          title: {type: "string"},
          summary: {type: "string"},
          bullets: {type: "array", minItems: 2, maxItems: 4, items: {type: "string"}},
          voiceover: {type: "string", minLength: 30},
          imagePrompt: {type: "string"},
          durationInSeconds: {type: "number", minimum: 2, maximum: 30},
          palette: {
            type: "object",
            required: ["backgroundFrom", "backgroundTo", "text", "accent"],
            properties: {
              backgroundFrom: {type: "string"},
              backgroundTo: {type: "string"},
              text: {type: "string"},
              accent: {type: "string"}
            }
          }
        }
      }
    }
  }
};

// ── Direct Ark call ─────────────────────────────────────────────

const callArkOnce = async (userPrompt: string): Promise<string> => {
  const key = process.env.ARK_API_KEY;
  const baseUrl = process.env.ARK_BASE_URL;
  const model = process.env.ARK_MODEL;
  if (!key || !baseUrl || !model) {
    throw new Error("Missing Ark env vars (ARK_API_KEY/ARK_BASE_URL/ARK_MODEL)");
  }

  const body = {
    model,
    temperature: 0.55,
    messages: [
      {role: "system", content: SYSTEM_PROMPT},
      {role: "user", content: userPrompt}
    ]
  };

  const res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(180_000)
  });

  if (!res.ok) {
    const t = await res.text();
    throw new Error(`Ark HTTP ${res.status}: ${t.substring(0, 300)}`);
  }

  const data = await res.json();
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("Empty Ark content");
  return content;
};

const callArk = async (userPrompt: string, attempts = 3): Promise<string> => {
  let lastErr: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await callArkOnce(userPrompt);
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      console.log(`    attempt ${i}/${attempts} failed: ${msg} — retrying in ${i * 2}s`);
      await new Promise((r) => setTimeout(r, i * 2000));
    }
  }
  throw lastErr;
};

const extractJson = (text: string): unknown => {
  // Strip code fences
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/i, "").trim();
  // Try parsing directly
  try {
    return JSON.parse(cleaned);
  } catch {}
  // Find the first balanced { ... }
  const start = cleaned.indexOf("{");
  if (start < 0) throw new Error("No JSON object in content");
  let depth = 0;
  for (let i = start; i < cleaned.length; i++) {
    if (cleaned[i] === "{") depth++;
    else if (cleaned[i] === "}") {
      depth--;
      if (depth === 0) return JSON.parse(cleaned.substring(start, i + 1));
    }
  }
  throw new Error("Unbalanced braces in content");
};

// ── Analysis helpers ────────────────────────────────────────────

const analyzePlan = (plan: VideoPlan) => {
  const hookScore = scoreHook(plan.hook);
  const sceneLengths = plan.scenes.map((s) => s.voiceover.length);
  const hookLen = sceneLengths[0] ?? 0;
  const ctaLen = sceneLengths[sceneLengths.length - 1] ?? 0;
  const coreLens = sceneLengths.slice(1, -1);
  const coreAvg = coreLens.length > 0
    ? Math.round(coreLens.reduce((a, b) => a + b, 0) / coreLens.length)
    : 0;
  const totalDuration = plan.scenes.reduce((sum, scene, i) => {
    const role: "hook" | "core" | "cta" =
      i === 0 ? "hook" : i === plan.scenes.length - 1 ? "cta" : "core";
    return sum + estimateSpeechDuration(scene.voiceover, {sceneRole: role});
  }, 0);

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

const buildCoverSpec = (plan: VideoPlan, topic: TopicSpec) => ({
  platform: "wechat-video-channel",
  format: "portrait-9-16",
  layout: {
    backgroundStyle: "warm-gradient",
    primaryTitle: {
      text: plan.title,
      position: "top-center",
      fontSize: "hero",
      color: "#ffffff",
      strokeColor: topic.suggestedPalette.accent,
      maxChars: 8
    },
    subtitle: {
      text: plan.subtitle,
      position: "below-title",
      fontSize: "large",
      color: "#fff5e6",
      maxChars: 11
    },
    mainVisual: {
      description: plan.scenes[0]?.imagePrompt ?? "",
      focus: "一位慈祥的中老年人，近景，柔和自然光"
    },
    badge: {text: "中老年必看", color: topic.suggestedPalette.accent, position: "top-left"}
  },
  colorStrategy: {
    dominant: topic.suggestedPalette.backgroundTo,
    accent: topic.suggestedPalette.accent,
    rationale: "高饱和暖色吸引中老年眼球 + 信任感金色点缀"
  },
  generationPrompt: [
    "Vertical 9:16 cover image for WeChat 视频号",
    "Style: realistic, warm, trustworthy — NOT clickbait-y",
    "Subject: one friendly elderly figure, close-up, natural lighting",
    `Main title area (top 1/3): reserves empty space for text "${plan.title}"`,
    "No text in image — text will be overlaid in post-processing",
    `Color palette: ${topic.suggestedPalette.backgroundFrom} to ${topic.suggestedPalette.backgroundTo}, accent ${topic.suggestedPalette.accent}`,
    "High readability at small thumbnail size"
  ].join(". ")
});

const buildWechatDescription = (plan: VideoPlan, topic: TopicSpec) => {
  const coreHook = plan.hook.replace(/[，。？！,.?!]$/, "");
  const slugTags = topic.slug.includes("calcium")
    ? ["#补钙", "#腿抽筋", "#骨骼健康"]
    : ["#健康走路", "#护膝", "#科学运动"];
  const hashtags = ["#中老年养生", "#健康科普", ...slugTags];
  return [coreHook + "~", plan.callToAction, "", hashtags.join(" ")].join("\n");
};

// ── Main ────────────────────────────────────────────────────────

console.log("=".repeat(60));
console.log("Direct Ark generator — top 2 predicted topics");
console.log("=".repeat(60));

await mkdir(OUT_DIR, {recursive: true});
const summary: any[] = [];

for (const topic of TOPICS) {
  console.log(`\n▶ ${topic.slug}`);
  const topicDir = path.join(OUT_DIR, topic.slug);
  await mkdir(topicDir, {recursive: true});

  try {
    const userPrompt = [
      `Idea（严格围绕此主题）：${topic.idea}`,
      "",
      `推荐公式：${topic.formulaId}`,
      `调色板：bg从${topic.suggestedPalette.backgroundFrom}到${topic.suggestedPalette.backgroundTo}，文字${topic.suggestedPalette.text}，强调${topic.suggestedPalette.accent}`,
      "",
      "输出JSON字段（只输出JSON，无markdown）：",
      '{ "title": "≤8字", "subtitle": "≤11字", "hook": "40-60字身体症状hook", "callToAction": "转发/收藏引导1句", "commentHookQuestion": "评论互动一问", "fps": 30,',
      '  "scenes": [6个场景，每个 { "id": "s1..s6", "title": "场景标题", "summary": "内部说明10-20字", "bullets": [2-4个≤15字的要点], "voiceover": "旁白（hook 40-60字，core 80-130字，cta 30-50字）", "imagePrompt": "英文图像描述", "durationInSeconds": 12-16, "palette": 调色板对象 } ] }',
      "",
      "必须6个场景。只输出完整JSON对象，不要解释文字。"
    ].join("\n");

    console.log("  calling Ark...");
    const rawContent = await callArk(userPrompt);
    console.log(`  got ${rawContent.length} chars, parsing…`);

    const parsed = extractJson(rawContent);
    const plan = videoPlanSchema.parse(parsed) as VideoPlan;

    const analysis = analyzePlan(plan);
    console.log(`  ✓ hook score: ${analysis.hookScore.score}, core avg: ${analysis.coreAvg}c, dur: ${analysis.totalDurationSec}s, tier: ${analysis.topicTier}`);

    const coverSpec = buildCoverSpec(plan, topic);
    const wechatDesc = buildWechatDescription(plan, topic);

    await writeFile(path.join(topicDir, "plan.json"), JSON.stringify(plan, null, 2) + "\n", "utf8");
    await writeFile(path.join(topicDir, "cover-image-spec.json"), JSON.stringify(coverSpec, null, 2) + "\n", "utf8");
    await writeFile(path.join(topicDir, "wechat-description.txt"), wechatDesc, "utf8");

    const readme = [
      `# ${plan.title} — ${plan.subtitle}`,
      "",
      `**Slug**: \`${topic.slug}\``,
      `**Predicted**: ${topic.predictedViews}+ views, ${topic.predictedCompletion}% completion (S-tier)`,
      `**Formula**: ${topic.formulaId} (${WINNING_TITLE_FORMULAS.find((f) => f.id === topic.formulaId)?.pattern})`,
      `**Rationale**: ${topic.rationale}`,
      "",
      "## Quality gate check",
      "",
      "| Metric | Value | Target | Pass |",
      "|--------|-------|--------|:----:|",
      `| Hook score | ${analysis.hookScore.score} | ≥ 65 | ${analysis.hookScore.score >= 65 ? "✅" : "❌"} |`,
      `| Hook length | ${analysis.hookLen} chars | 40–60 | ${analysis.hookLen >= 40 && analysis.hookLen <= 60 ? "✅" : "⚠️"} |`,
      `| Core avg length | ${analysis.coreAvg} chars | 80–130 | ${analysis.coreAvg >= 80 && analysis.coreAvg <= 130 ? "✅" : "⚠️"} |`,
      `| CTA length | ${analysis.ctaLen} chars | 30–50 | ${analysis.ctaLen >= 30 && analysis.ctaLen <= 50 ? "✅" : "⚠️"} |`,
      `| Total duration | ${analysis.totalDurationSec}s | 70–90s | ${analysis.totalDurationSec >= 70 && analysis.totalDurationSec <= 95 ? "✅" : "⚠️"} |`,
      `| Topic tier | ${analysis.topicTier} | S | ${analysis.topicTier === "S" ? "✅" : "⚠️"} |`,
      "",
      "## Hook score breakdown",
      "",
      Object.entries(analysis.hookScore.breakdown)
        .map(([k, v]) => `- \`${k}\`: ${v > 0 ? "+" : ""}${v}`)
        .join("\n"),
      "",
      `**Hook text**: ${plan.hook}`,
      "",
      "## Scenes",
      "",
      ...plan.scenes.map((scene, i) => {
        const role = i === 0 ? "Hook (0-3s)" : i === plan.scenes.length - 1 ? "CTA" : `Core ${i}`;
        return [
          `### Scene ${i + 1} — ${role}: ${scene.title}`,
          "",
          `- **Voiceover** (${scene.voiceover.length} chars, est ${estimateSpeechDuration(scene.voiceover, {sceneRole: i === 0 ? "hook" : i === plan.scenes.length - 1 ? "cta" : "core"})}s):`,
          `  ${scene.voiceover}`,
          `- **Bullets**: ${scene.bullets.join(" | ")}`,
          `- **Image prompt**: ${scene.imagePrompt}`,
          `- **Duration**: ${scene.durationInSeconds}s`,
          ""
        ].join("\n");
      }),
      "## WeChat description",
      "",
      "```",
      wechatDesc,
      "```",
      "",
      "## Comment hook",
      "",
      plan.commentHookQuestion ?? "(none)",
      "",
      "## Cover image",
      "",
      `- **Title (≤8 chars)**: ${plan.title}`,
      `- **Subtitle (≤11 chars)**: ${plan.subtitle}`,
      `- **Palette**: bg \`${topic.suggestedPalette.backgroundFrom} → ${topic.suggestedPalette.backgroundTo}\` / accent \`${topic.suggestedPalette.accent}\``,
      `- **Cover prompt**: ${coverSpec.generationPrompt}`,
      "",
      "See \`cover-image-spec.json\` for full layout.",
      "",
      "## Render commands",
      "",
      "```bash",
      `cd ${path.relative(process.cwd(), process.cwd()) || "."}`,
      `npm run assets -- --plan "${path.relative(process.cwd(), path.join(topicDir, "plan.json"))}" --format portrait`,
      `npm run render:video -- --plan "${path.relative(process.cwd(), path.join(topicDir, "plan.json"))}" --assets out/portrait-assets.json --format portrait --output "${path.relative(process.cwd(), path.join(topicDir, "video.mp4"))}"`,
      "```"
    ].join("\n");

    await writeFile(path.join(topicDir, "README.md"), readme, "utf8");

    summary.push({
      slug: topic.slug,
      title: plan.title,
      subtitle: plan.subtitle,
      hook: plan.hook,
      hookScore: analysis.hookScore.score,
      coreAvgChars: analysis.coreAvg,
      totalDurationSec: analysis.totalDurationSec,
      topicTier: analysis.topicTier,
      predictedViews: topic.predictedViews,
      predictedCompletion: topic.predictedCompletion,
      passes:
        analysis.hookScore.score >= 65 &&
        analysis.coreAvg >= 60 &&
        analysis.totalDurationSec >= 60
    });

    console.log(`  ✓ saved to ${path.relative(process.cwd(), topicDir)}`);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.error(`  ✗ failed: ${msg}`);
    summary.push({slug: topic.slug, error: msg});
  }
}

await writeFile(
  path.join(OUT_DIR, "summary.json"),
  JSON.stringify({generatedAt: new Date().toISOString(), baselines: CHANNEL_BASELINES, topics: summary}, null, 2) + "\n",
  "utf8"
);

console.log("\n" + "=".repeat(60));
console.log(`✓ Output: ${OUT_DIR}`);
console.log("\nSummary:");
summary.forEach((s: any) => {
  if (s.error) console.log(`  ✗ ${s.slug}: ${s.error}`);
  else {
    const ok = s.passes ? "✅" : "⚠️ ";
    console.log(`  ${ok} ${s.slug}: "${s.title}" | hook=${s.hookScore} core=${s.coreAvgChars}c dur=${s.totalDurationSec}s`);
  }
});
