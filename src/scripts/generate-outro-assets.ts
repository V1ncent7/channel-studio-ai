import "../lib/env";
import {writeFileSync, mkdirSync} from "fs";
import {spawnSync} from "child_process";
import {getMediaDurationInSeconds} from "../lib/media";

const outDir = "public/outro";
mkdirSync(outDir, {recursive: true});

// ── 1. Generate background image via Ark Seedream ──────────────

const apiKey = process.env.ARK_API_KEY!;
const model = process.env.ARK_IMAGE_MODEL!;
const baseUrl = (process.env.ARK_BASE_URL ?? "https://ark.cn-beijing.volces.com/api/v3").replace(/\/$/, "");

const imagePrompt = [
  "温馨的中式养生场景，暖金色柔和光线，",
  "一杯冒着热气的养生茶放在竹编桌垫上，",
  "旁边散落着几片绿茶叶和红枸杞，",
  "背景是朦胧的中式窗格和绿植，浅景深虚化，",
  "整体色调温暖舒适，高级感，无文字无人物，",
  "commercial product photography, warm golden hour lighting, ",
  "shallow depth of field, premium lifestyle aesthetic, ",
  "9:16 vertical composition, soft bokeh"
].join("");

console.log("Generating CTA background image...");

const imageResponse = await fetch(`${baseUrl}/images/generations`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`
  },
  body: JSON.stringify({
    model,
    prompt: imagePrompt,
    size: "1440x2560",
    response_format: "b64_json",
    seed: 42
  })
});

if (!imageResponse.ok) {
  console.error("Image generation failed:", imageResponse.status, await imageResponse.text());
  process.exit(1);
}

const imageData = (await imageResponse.json()) as {data: {b64_json: string}[]};
writeFileSync(`${outDir}/cta-background.png`, Buffer.from(imageData.data[0].b64_json, "base64"));
console.log("Saved: public/outro/cta-background.png");

// ── 2. Generate voiceover via edge-tts ─────────────────────────

const voiceoverText = "爱养生的朋友，记得点个关注，每天教你一个健康小妙招！";
const audioPath = `${outDir}/cta-voiceover.mp3`;

console.log("Generating CTA voiceover...");

const ttsResult = spawnSync("edge-tts", [
  "--voice", "zh-CN-XiaoxiaoNeural",
  "--rate=+0%",
  "--pitch=+0Hz",
  "--volume=+10%",
  "--text", voiceoverText,
  "--write-media", audioPath
], {encoding: "utf8", stdio: "pipe", timeout: 30000});

if (ttsResult.status !== 0) {
  console.error("TTS failed:", ttsResult.stderr);
  process.exit(1);
}

const duration = await getMediaDurationInSeconds(audioPath);
console.log(`Saved: ${audioPath} (${duration.toFixed(1)}s)`);
console.log("\nDone! Outro assets ready in public/outro/");
