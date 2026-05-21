import "../lib/env";
import {writeFileSync, mkdirSync} from "fs";

const apiKey = process.env.ARK_API_KEY!;
const model = process.env.ARK_IMAGE_MODEL!;
const baseUrl = (process.env.ARK_BASE_URL ?? "https://ark.cn-beijing.volces.com/api/v3").replace(/\/$/, "");

const prompt = [
  "Photorealistic upper-body portrait of a young Chinese woman in her late 20s, ",
  "modern and approachable, long straight black hair with soft layers, ",
  "wearing a sage green button-up shirt, bright warm smile showing teeth, ",
  "one hand gently gesturing as if explaining, youthful glowing skin, ",
  "clean solid warm beige background, centered square composition, ",
  "professional headshot for social media profile picture, ",
  "studio portrait lighting, Rembrandt lighting, shallow depth of field, ",
  "8K ultra high resolution, hyper-detailed, no text, no watermark, no logo"
].join("");

console.log("Generating WeChat Video Account profile picture...");

const response = await fetch(`${baseUrl}/images/generations`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`
  },
  body: JSON.stringify({
    model,
    prompt,
    size: "1920x1920",
    response_format: "b64_json",
    seed: 88
  })
});

if (!response.ok) {
  console.error("Failed:", response.status, await response.text());
  process.exit(1);
}

const data = (await response.json()) as {data: {b64_json: string}[]};
mkdirSync("out", {recursive: true});
writeFileSync("out/wechat-profile-avatar.png", Buffer.from(data.data[0].b64_json, "base64"));
console.log("Saved: out/wechat-profile-avatar.png (1920x1920)");
