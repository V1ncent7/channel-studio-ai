import {mkdtempSync, readFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {generateAudioAsset} from "../tts-asset";
import {synthesizeSpeechWithVolcTts} from "../volcengine";
import {synthesizeWithEdgeTts} from "../edge-tts";
import {VOICE_PRESETS} from "../voice-presets";

vi.mock("../media", () => ({getMediaDurationInSeconds: () => 1}));
vi.mock("../volcengine", () => ({isVolcTtsConfigured: () => true, synthesizeSpeechWithVolcTts: vi.fn()}));
vi.mock("../edge-tts", () => ({isEdgeTtsAvailable: () => true, synthesizeWithEdgeTts: vi.fn()}));

let dir: string;
const primary = vi.mocked(synthesizeSpeechWithVolcTts);
const backup = vi.mocked(synthesizeWithEdgeTts);
const sample = (label: string) => ({
  audioBuffer: Buffer.from(label),
  durationInSeconds: 1,
  subtitleSegments: [{text: label, startMs: 0, endMs: 1000}]
});

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "channel-tts-"));
  vi.stubEnv("TTS_CACHE_DIR", dir);
  vi.stubEnv("TTS_CACHE_ENABLED", "true");
  vi.stubEnv("TTS_ENGINE", "volcengine");
  vi.stubEnv("QWEN3_TTS_API_KEY", "");
  vi.stubEnv("MINIMAX_API_KEY", "");
  vi.stubGlobal("fetch", vi.fn(() => {throw new Error("No network in this test");}));
  primary.mockResolvedValue(sample("primary"));
  backup.mockResolvedValue(sample("backup"));
});

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(dir, {recursive: true, force: true});
});

async function run(name: string, text = path.basename(dir)) {
  const audioPath = path.join(dir, name + ".mp3");
  const result = await generateAudioAsset({text, audioPath});
  return [readFileSync(audioPath, "utf8"), result.subtitleSegments?.[0]?.text];
}

it("reuses the audio and timestamps for the same synthesis settings", async () => {
  await run("first");
  expect(await run("second")).toEqual(["primary", "primary"]);
  expect(primary).toHaveBeenCalledTimes(1);
});

it("keeps fallback audio separate when the primary engine recovers", async () => {
  primary.mockRejectedValueOnce(new Error("temporary outage"));
  expect(await run("first")).toEqual(["backup", "backup"]);
  expect(await run("second")).toEqual(["primary", "primary"]);
  vi.stubEnv("TTS_ENGINE", "edge-tts");
  expect(await run("third")).toEqual(["backup", "backup"]);
  expect(primary).toHaveBeenCalledTimes(2);
  expect(backup).toHaveBeenCalledTimes(1);
});

it("honours the preferred available engine even on the first synthesis", async () => {
  vi.stubEnv("TTS_ENGINE", "edge-tts");
  expect(await run("first")).toEqual(["backup", "backup"]);
  expect(primary).not.toHaveBeenCalled();
});

it("invalidates a cached default after the resolved voice changes", async () => {
  vi.stubEnv("VOLC_TTS_VOICE_TYPE", VOICE_PRESETS[0].voiceType);
  await run("first");
  vi.stubEnv("VOLC_TTS_VOICE_TYPE", VOICE_PRESETS[1].voiceType);
  await run("second");
  expect(primary).toHaveBeenCalledTimes(2);
});

it("separates model and voice changes while reusing identical Qwen settings", async () => {
  vi.stubEnv("QWEN3_TTS_API_KEY", "fixture");
  vi.stubEnv("TTS_ENGINE", "qwen3");
  const request = vi.fn(async () => new Response("stub"));
  vi.stubGlobal("fetch", request);
  vi.stubEnv("QWEN3_TTS_MODEL", "one");
  vi.stubEnv("QWEN3_TTS_VOICE", "A");
  await run("first");
  await run("same");
  vi.stubEnv("QWEN3_TTS_MODEL", "two");
  await run("different-model");
  vi.stubEnv("QWEN3_TTS_VOICE", "B");
  await run("different-voice");
  expect(request).toHaveBeenCalledTimes(3);
});

it("respects disabled caching", async () => {
  vi.stubEnv("TTS_CACHE_ENABLED", "false");
  await run("first");
  await run("second");
  expect(primary).toHaveBeenCalledTimes(2);
});
