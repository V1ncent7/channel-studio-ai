/**
 * scripts/dev/generate-anchor-avatars.ts
 *
 * 一次性脚本：调 Seedream 5.0 lite 生成 3 张小林（daughter-anchor）的候选头像
 * 给用户挑一张定档。挑中后会被存为 public/avatars/xiaolin-reference.png，
 * 之后所有视频的图生图都以这张图为锚点。
 *
 * 跑法：tsx scripts/dev/generate-anchor-avatars.ts
 */

import "dotenv/config";
import {mkdir, writeFile} from "node:fs/promises";
import {dirname, resolve} from "node:path";
import {fileURLToPath} from "node:url";

import {getPersona} from "../../src/config/persona";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const apiKey = process.env.ARK_API_KEY;
if (!apiKey) {
  console.error("缺少 ARK_API_KEY，无法调 Seedream");
  process.exit(1);
}

const baseUrl = process.env.ARK_BASE_URL ?? "https://ark.cn-beijing.volces.com/api/v3";
const model = process.env.ARK_IMAGE_MODEL ?? "doubao-seedream-5-0-lite-260128";
const size = process.env.ARK_IMAGE_SIZE ?? "2K";

const xiaolin = getPersona("daughter-anchor");

/**
 * 三个略有差异的姿势 / 表情，让用户在"同一个人"的微变奏里挑最顺眼的一张。
 * 注意：visualPrompt 是固定的外貌约束；这里追加的是 pose / framing。
 */
const POSE_VARIANTS: Array<{label: string; suffix: string}> = [
  {
    label: "正面亲切",
    suffix: "正面半身近景，眼神看向镜头，温和微笑露出梨涡，背景是自家米色客厅虚化。"
  },
  {
    label: "侧脸思考",
    suffix: "3/4 侧面半身近景，眼神略微看向远处，神情认真专注，背景是自家厨房木质料理台虚化。"
  },
  {
    label: "略微低头讲解",
    suffix: "正面半身，眼神温和看向镜头略下方，像在跟人讲解，嘴角带浅笑；背景是暖光客厅，侧窗光打在脸上。"
  }
];

const buildPrompt = (suffix: string): string => {
  return [
    xiaolin.visualPrompt,
    "",
    suffix,
    "",
    "85mm f/1.8 中景，浅景深柔焦外，侧窗自然光（4500K 暖白），柔和阴影，",
    "构图稳定，色彩偏暖中性，氛围真实、温馨、像普通中国家庭日常。",
    "高度还原中国普通家庭场景，避免影楼感、塑料感、过度滤镜。"
  ].join(" ");
};

const generateOne = async (
  prompt: string,
  outPath: string,
  variant: string
): Promise<void> => {
  console.log(`\n[${variant}] 调 Seedream...`);
  console.log(`  prompt: ${prompt.slice(0, 100)}...`);

  const response = await fetch(`${baseUrl}/images/generations`, {
    method: "POST",
    signal: AbortSignal.timeout(120_000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      prompt,
      size,
      output_format: "png",
      watermark: false
    })
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Seedream 失败 (${response.status}): ${body}`);
  }

  const payload = (await response.json()) as {
    data?: Array<{b64_json?: string; url?: string}>;
  };
  const image = payload.data?.[0];
  if (!image) throw new Error("Seedream 无返回");

  if (image.b64_json) {
    const buffer = Buffer.from(image.b64_json, "base64");
    await writeFile(outPath, buffer);
    console.log(`  ✓ 保存到 ${outPath} (${(buffer.length / 1024).toFixed(0)} KB)`);
    return;
  }
  if (image.url) {
    const imgRes = await fetch(image.url, {signal: AbortSignal.timeout(60_000)});
    if (!imgRes.ok) throw new Error(`下载失败 ${imgRes.status}`);
    const buffer = Buffer.from(await imgRes.arrayBuffer());
    await writeFile(outPath, buffer);
    console.log(`  ✓ 保存到 ${outPath} (${(buffer.length / 1024).toFixed(0)} KB)`);
    return;
  }
  throw new Error("Seedream 返回里既无 b64 也无 url");
};

const main = async (): Promise<void> => {
  const outDir = resolve(REPO_ROOT, "out", "anchor-candidates");
  await mkdir(outDir, {recursive: true});

  console.log(`使用模型: ${model}`);
  console.log(`输出目录: ${outDir}`);

  for (let i = 0; i < POSE_VARIANTS.length; i++) {
    const variant = POSE_VARIANTS[i];
    const outPath = resolve(outDir, `xiaolin-candidate-${i + 1}-${variant.label}.png`);
    const prompt = buildPrompt(variant.suffix);
    try {
      await generateOne(prompt, outPath, variant.label);
    } catch (err) {
      console.error(`[${variant.label}] 失败:`, err);
    }
  }

  console.log("\n========================================");
  console.log(`✅ 3 张候选生成完毕，请挑一张：`);
  console.log(`   ${outDir}/`);
  console.log(`挑中后请把它复制到 public/avatars/xiaolin-reference.png`);
  console.log("========================================");
};

main().catch((err) => {
  console.error("致命错误:", err);
  process.exit(1);
});
