/**
 * Knowledge Base Generator
 *
 * Generates structured, fact-checked wellness knowledge entries for each
 * WeChat-safe topic category. Uses LLM generation + fact-checking validation
 * + health-content compliance filtering.
 *
 * Usage: npx tsx src/scripts/generate-knowledge-base.ts [--topic <topicId>]
 */

import "../lib/env";
import {mkdir, writeFile, readFile} from "node:fs/promises";
import {existsSync} from "node:fs";
import path from "node:path";
import {SAFE_TOPIC_CATEGORIES, type KnowledgeEntry, type SafeTopicId} from "../lib/knowledge-base";

// ── LLM Client Setup ────────────────────────────────────────────

const getProvider = (): {apiKey: string; model: string; baseUrl: string} => {
  const arkKey = process.env.ARK_API_KEY;
  if (arkKey) {
    return {
      apiKey: arkKey,
      model: process.env.ARK_MODEL ?? "doubao-seed-2-0-pro-260215",
      baseUrl: (process.env.ARK_BASE_URL ?? "https://ark.cn-beijing.volces.com/api/v3").replace(/\/$/, "")
    };
  }
  const openaiKey = process.env.OPENAI_API_KEY;
  if (openaiKey) {
    return {
      apiKey: openaiKey,
      model: "gpt-4o",
      baseUrl: "https://api.openai.com/v1"
    };
  }
  throw new Error("Missing ARK_API_KEY or OPENAI_API_KEY");
};

const requestJson = async <T>(systemPrompt: string, userPrompt: string): Promise<T> => {
  const {apiKey, model, baseUrl} = getProvider();
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    signal: AbortSignal.timeout(300_000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      temperature: 0.3,
      messages: [
        {role: "system", content: systemPrompt},
        {role: "user", content: userPrompt}
      ]
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`LLM request failed (${response.status}): ${errorText}`);
  }

  const payload = await response.json() as {
    choices?: Array<{message?: {content?: string}}>;
  };
  const content = payload.choices?.[0]?.message?.content ?? "";
  const jsonMatch = content.match(/\[[\s\S]*\]/);
  if (!jsonMatch) throw new Error(`No JSON array found in response: ${content.slice(0, 200)}`);
  return JSON.parse(jsonMatch[0]) as T;
};

// ── Banned Terms (from health-content-compliance.ts) ────────────

const BANNED_TERMS = [
  "包治", "根治", "药到病除", "100%有效", "绝对安全",
  "永久治愈", "一针见血", "神医秘方", "神丹妙药", "祖传秘方",
  "立刻见效", "马上缓解", "完全消除", "百分之百", "特效",
  "立竿见影", "包治百病", "一劳永逸", "断根", "永不复发",
  "无副作用", "纯天然无害", "万能", "速效"
];

const MEDICAL_PATTERNS = [
  /每天吃\d+[毫克克片粒颗]/,
  /每次服用?\d+/,
  /停[用服吃].*[药片剂]/,
  /不需要[手术开刀治疗]/,
  /替代.*[西医中医治疗]/,
  /不用去医院/,
  /不用看医生/,
  /减[少停].*药[量物]/,
  /加[大量].*药[量物]/
];

const containsBannedContent = (text: string): boolean => {
  if (BANNED_TERMS.some((term) => text.includes(term))) return true;
  if (MEDICAL_PATTERNS.some((pat) => pat.test(text))) return true;
  return false;
};

// ── Generation Prompts ──────────────────────────────────────────

const GENERATION_SYSTEM = `你是一位权威的养生百科编辑，专注于为中国中老年人编写安全、实用的生活养生知识。

严格遵守以下规则：
- 绝对不涉及疾病诊断、治疗方案、药物剂量
- 不使用夸大疗效的词语（如"根治""特效""包治百病"）
- 所有建议必须是生活方式层面的（饮食、运动、作息、心态）
- 引用传统文化典故时注明出处
- 每个知识点必须有可靠来源（可以是：中国居民膳食指南、黄帝内经、本草纲目、国家体育总局推荐等）
- 语言温暖亲切，像家人在聊天

返回 JSON 数组格式。`;

const buildGenerationPrompt = (topicId: string, label: string): string => `
请为"${label}"主题生成 15 个养生知识条目。

每个条目的 JSON 格式：
{
  "id": "唯一ID（英文，如 ${topicId}_001）",
  "topicId": "${topicId}",
  "claim": "核心知识点陈述（一句话，20-40字）",
  "misconception": "常见误区纠正（'很多人以为……其实……'格式，可选）",
  "actionableTip": "具体可操作建议（'今天就可以试试：……'风格，20-40字）",
  "culturalRef": "传统文化依据（引用经典著作原文，可选）",
  "sourceNote": "来源说明（如'中国居民膳食指南2022'）",
  "tags": ["3-5个关键词用于检索匹配"]
}

要求：
1. 覆盖该主题的不同子方面，不要重复
2. 每个建议必须具体到可以立即执行
3. misconception 至少 10 个条目要有
4. culturalRef 至少 8 个条目要有
5. 不要涉及任何药物、剂量、疾病诊断内容

只返回 JSON 数组，不要其他文字。`;

const FACTCHECK_SYSTEM = `你是一位严谨的健康内容审核专家。你的任务是审查养生知识条目的准确性和安全性。

审查标准：
1. 事实准确性：声明是否有科学依据或公认的传统养生依据
2. 安全性：建议是否安全，不会对老年人造成风险
3. 合规性：是否避开了医疗诊断、治疗、药物剂量等红线
4. 来源可信度：引用来源是否权威可靠

返回 JSON 数组格式。`;

const buildFactcheckPrompt = (entries: Array<{claim: string; actionableTip: string; sourceNote: string}>): string => `
请审查以下养生知识条目，为每个条目打分：

${entries.map((e, i) => `${i + 1}. 声明：${e.claim}\n   建议：${e.actionableTip}\n   来源：${e.sourceNote}`).join("\n\n")}

为每个条目返回 JSON 格式：
{
  "index": 序号（从0开始）,
  "confidence": 1-5 的可信度评分（5=非常可靠，4=基本可靠，3=需要斟酌，2=有疑问，1=不可靠或有风险）,
  "issue": "如有问题，简述原因（无问题留空字符串）"
}

只返回 JSON 数组。`;

// ── Main Generation Logic ───────────────────────────────────────

const OUTPUT_DIR = path.resolve("src/data/knowledge-base");

const generateForTopic = async (
  topicId: string,
  label: string
): Promise<KnowledgeEntry[]> => {
  console.log(`\n--- Generating knowledge for: ${label} (${topicId}) ---`);

  // Step 1: Generate entries
  console.log("  [1/3] Generating entries...");
  type RawEntry = Omit<KnowledgeEntry, "confidence">;
  let rawEntries: RawEntry[];
  try {
    rawEntries = await requestJson<RawEntry[]>(
      GENERATION_SYSTEM,
      buildGenerationPrompt(topicId, label)
    );
  } catch (err) {
    console.error(`  FAILED to generate for ${topicId}:`, (err as Error).message);
    return [];
  }
  console.log(`  Generated ${rawEntries.length} entries`);

  // Step 2: Fact-check
  console.log("  [2/3] Fact-checking...");
  type FactCheckResult = {index: number; confidence: number; issue: string};
  let factChecks: FactCheckResult[];
  try {
    factChecks = await requestJson<FactCheckResult[]>(
      FACTCHECK_SYSTEM,
      buildFactcheckPrompt(rawEntries.map((e) => ({
        claim: e.claim,
        actionableTip: e.actionableTip,
        sourceNote: e.sourceNote
      })))
    );
  } catch (err) {
    console.error(`  FAILED to fact-check ${topicId}:`, (err as Error).message);
    // Fall back: assign all confidence=3 and let filter handle it
    factChecks = rawEntries.map((_, i) => ({index: i, confidence: 3, issue: ""}));
  }

  // Step 3: Filter and merge
  console.log("  [3/3] Filtering...");
  const confidenceMap = new Map(factChecks.map((fc) => [fc.index, fc]));
  const entries: KnowledgeEntry[] = [];
  let bannedCount = 0;
  let lowConfCount = 0;

  for (let i = 0; i < rawEntries.length; i++) {
    const raw = rawEntries[i];
    const fc = confidenceMap.get(i);
    const confidence = fc?.confidence ?? 3;

    // Filter: confidence < 4
    if (confidence < 4) {
      lowConfCount++;
      continue;
    }

    // Filter: banned content
    const allText = [raw.claim, raw.misconception ?? "", raw.actionableTip, raw.culturalRef ?? ""].join(" ");
    if (containsBannedContent(allText)) {
      bannedCount++;
      continue;
    }

    entries.push({
      ...raw,
      id: raw.id || `${topicId}_${String(i + 1).padStart(3, "0")}`,
      topicId,
      confidence,
      tags: Array.isArray(raw.tags) ? raw.tags : []
    });
  }

  console.log(`  Result: ${entries.length} kept, ${lowConfCount} low-confidence, ${bannedCount} banned-content`);
  return entries;
};

// ── CLI Entry Point ─────────────────────────────────────────────

const args = process.argv.slice(2);
const topicFilter = args.includes("--topic")
  ? args[args.indexOf("--topic") + 1]
  : undefined;

const topics = topicFilter
  ? SAFE_TOPIC_CATEGORIES.filter((t) => t.id === topicFilter)
  : [...SAFE_TOPIC_CATEGORIES];

if (topics.length === 0) {
  console.error(`Unknown topic: ${topicFilter}`);
  console.error(`Available: ${SAFE_TOPIC_CATEGORIES.map((t) => t.id).join(", ")}`);
  process.exit(1);
}

await mkdir(OUTPUT_DIR, {recursive: true});

let totalEntries = 0;
for (const topic of topics) {
  const entries = await generateForTopic(topic.id, topic.label);
  if (entries.length > 0) {
    const outPath = path.join(OUTPUT_DIR, `${topic.id}.json`);
    await writeFile(outPath, JSON.stringify(entries, null, 2) + "\n", "utf-8");
    console.log(`  Saved to ${outPath}`);
    totalEntries += entries.length;
  }
}

console.log(`\n=== Done. ${totalEntries} total entries across ${topics.length} topics. ===`);
