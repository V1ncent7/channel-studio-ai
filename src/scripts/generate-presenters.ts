import "../lib/env";
import {mkdir, writeFile, access} from "node:fs/promises";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import path from "node:path";
import {PRESENTER_PRESETS, resolvePresenterPreset} from "../lib/presenter-presets";

const execFileAsync = promisify(execFile);

const getArkConfig = (): {apiKey: string; baseUrl: string; model: string} => {
  const apiKey = process.env.ARK_API_KEY;
  if (!apiKey) {
    throw new Error("Missing ARK_API_KEY.");
  }

  return {
    apiKey,
    baseUrl: process.env.ARK_BASE_URL ?? "https://ark.cn-beijing.volces.com/api/v3",
    model: process.env.ARK_IMAGE_MODEL ?? "doubao-seedream-5-0-260128"
  };
};

const getPrompt = (generationPrompt: string): string => {
  return [
    generationPrompt,
    "Keep the subject centered and looking slightly toward camera.",
    "Use an upper-body portrait composition suitable for a right-bottom presenter overlay in a vertical video.",
    "Use a clean plain light neutral studio background with soft separation, no furniture, no extra props, and no harsh shadow.",
    "Do not add text, watermark, frame, logo, or extra people."
  ].join(" ");
};

const generateRawImage = async (presetId: string, destinationPath: string): Promise<void> => {
  const preset = resolvePresenterPreset(presetId);
  const {apiKey, baseUrl, model} = getArkConfig();
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}/images/generations`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      prompt: getPrompt(preset.generationPrompt),
      size: "2K",
      output_format: "png",
      watermark: false
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Presenter generation failed (${response.status}): ${errorText}`);
  }

  const payload = (await response.json()) as {
    data?: Array<{
      b64_json?: string;
      url?: string;
    }>;
  };

  const image = payload.data?.[0];
  if (image?.b64_json) {
    await writeFile(destinationPath, Buffer.from(image.b64_json, "base64"));
    return;
  }

  if (image?.url) {
    const raw = await fetch(image.url);
    if (!raw.ok) {
      throw new Error(`Failed to download presenter image (${raw.status}).`);
    }
    await writeFile(destinationPath, Buffer.from(await raw.arrayBuffer()));
    return;
  }

  throw new Error("Presenter generation returned no image payload.");
};

const getRembgPython = async (): Promise<string | null> => {
  const candidate = path.resolve(".venv-image", "bin", "python");
  try {
    await access(candidate);
    return candidate;
  } catch {
    return null;
  }
};

const removeBackground = async (inputPath: string, outputPath: string): Promise<void> => {
  const rembgPython = await getRembgPython();
  if (rembgPython) {
    await execFileAsync(rembgPython, [
      "-c",
      [
        "from pathlib import Path",
        "from rembg import remove",
        "source = Path(r'" + inputPath.replace(/\\/g, "\\\\") + "')",
        "target = Path(r'" + outputPath.replace(/\\/g, "\\\\") + "')",
        "target.write_bytes(remove(source.read_bytes()))"
      ].join("; ")
    ]);
    return;
  }

  await execFileAsync("ffmpeg", ["-y", "-i", inputPath, "-vf", "colorkey=0xF2F2F2:0.28:0.08,format=rgba", "-frames:v", "1", outputPath]);
};

const main = async () => {
  const requestedPresetId = process.argv[2];
  const presets = requestedPresetId ? [resolvePresenterPreset(requestedPresetId)] : PRESENTER_PRESETS;
  const tmpDir = path.resolve("tmp", "presenters");
  const avatarDir = path.resolve("public", "avatars");

  await mkdir(tmpDir, {recursive: true});
  await mkdir(avatarDir, {recursive: true});

  for (const preset of presets) {
    const rawPath = path.join(tmpDir, `${preset.id}-raw.png`);
    const outputPath = path.resolve("public", preset.imageSrc);

    console.log(`Generating presenter: ${preset.label}`);
    await generateRawImage(preset.id, rawPath);
    await removeBackground(rawPath, outputPath);
    console.log(`Saved presenter asset: ${outputPath}`);
  }
};

await main();
