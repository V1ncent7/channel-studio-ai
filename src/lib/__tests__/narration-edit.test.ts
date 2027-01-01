import {mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import "../../domains/bootstrap";
import type {SceneAsset, VideoPlan} from "../../types";
import {generateManifestBackgroundMusic, generateSceneAsset} from "../assets";
import {generateAudioAsset} from "../tts-asset";
import {buildSceneAssetSignature, buildSceneReview, getHighRiskSceneIds} from "../consistency";
import {buildSubtitleCuesFromSegments} from "../captions";
import {getSceneFrames, getTotalFrames} from "../video-plan";
import {renderPlanToVideo} from "../render";
import {
  generateAssetsForDraft,
  regenerateDraftSceneAssets,
  renderVideoDraft,
  updateDraftScene,
  type DraftVideoResult
} from "../producer";

vi.mock("../paths", async original => ({
  ...await original<typeof import("../paths")>(),
  publicDir: (await import("node:os")).tmpdir()
}));
vi.mock("../render", () => ({
  renderPlanToVideo: vi.fn(async () => {throw new Error("render reached");})
}));
vi.mock("../assets", async original => ({
  ...await original<typeof import("../assets")>(),
  generateManifestBackgroundMusic: vi.fn(async () => undefined),
  generateSceneAsset: vi.fn(async ({scene}) => ({
    sceneId: scene.id, imageSrc: "replacement.png", audioSrc: "replacement.mp3", actualAudioDurationInSeconds: 4
  }))
}));
vi.mock("../tts-asset", () => ({generateAudioAsset: vi.fn()}));

let dir: string;
const revisedText = "先查看字体预览，再确认字号。";
const segments = [{text: revisedText, startMs: 40, endMs: 7970}];
const tts = vi.mocked(generateAudioAsset);
const filename = (src: string) => path.join(tmpdir(), src);

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "narration-edit-"));
  vi.stubEnv("OPENAI_API_KEY", "");
  vi.stubGlobal("fetch", vi.fn(() => {throw new Error("network disabled");}));
  tts.mockImplementation(async ({audioPath}) => {
    writeFileSync(audioPath, "new voice");
    return {durationInSeconds: 8, subtitleSegments: segments};
  });
});

afterEach(() => {
  rmSync(dir, {recursive: true, force: true});
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function fixture(): DraftVideoResult {
  const media = (file: string) => {
    const dest = path.join(dir, file);
    writeFileSync(dest, file);
    return path.relative(tmpdir(), dest);
  };
  const lines = ["打开设置", "选择显示", "调整字号", "查看预览"];
  const assets: SceneAsset[] = lines.map((text, i) => ({
    sceneId: String(i + 1), imageSrc: media(i + ".png"), audioSrc: media(i + ".mp3"),
    videoSrc: i === 3 ? media(i + ".mp4") : undefined,
    actualVideoDurationInSeconds: i === 3 ? 3 : undefined,
    actualAudioDurationInSeconds: 3, subtitleSegments: [{text, startMs: 0, endMs: 2800}]
  }));
  const plan: VideoPlan = {
    title: "手机字体设置", subtitle: "", hook: "字太小怎么办", callToAction: "收藏步骤", fps: 30,
    scenes: lines.map((text, i) => ({
      ...assets[i], id: assets[i].sceneId, title: text, summary: text, bullets: [text], voiceover: text,
      imagePrompt: "a phone showing the settings page", durationInSeconds: 5,
      palette: {backgroundFrom: "#fff", backgroundTo: "#fff", text: "#000", accent: "#333"}
    }))
  };
  return {
    usedAssets: true, draftPath: path.join(dir, "draft.json"), planPath: path.join(dir, "plan.json"),
    manifestPath: path.join(dir, "manifest.json"),
    draft: {
      idea: plan.title, plan, format: "portrait", generateAssets: true, assetOutputDir: dir,
      domainId: "mobile-tutor", manifest: {format: "portrait", generatedAt: "", assets},
      sceneReviews: plan.scenes.map((scene, sceneIndex) => buildSceneReview({
        scene, sceneIndex, generatedAssetSignature: buildSceneAssetSignature(scene), generateAssets: true
      }))
    }
  } as DraftVideoResult;
}

const edit = {voiceover: revisedText, preserveVisuals: true};

it("retains the approved shot across save and resume, replacing only narration and timing", async () => {
  const result = fixture();
  const before = structuredClone(result.draft.plan);
  const old = before.scenes[3];
  await updateDraftScene(result, "4", edit);
  await updateDraftScene(result, "1", {title: "打开设置"});
  result.draft = JSON.parse(readFileSync(result.draftPath, "utf8"));
  await expect(renderVideoDraft(result, path.join(dir, "out.mp4"))).rejects.toThrow("render reached");
  expect(generateSceneAsset).not.toHaveBeenCalled();
  expect(tts).toHaveBeenCalledTimes(1);
  const {plan, sceneReviews} = result.draft;
  expect(plan.scenes.slice(0, 3)).toEqual(before.scenes.slice(0, 3));
  const scene = plan.scenes[3];
  expect(scene.imageSrc).toBe(old.imageSrc);
  expect(scene.videoSrc).toBe(old.videoSrc);
  expect(scene.actualVideoDurationInSeconds).toBe(3);
  expect(readFileSync(filename(scene.imageSrc!), "utf8")).toBe("3.png");
  expect(readFileSync(filename(scene.videoSrc!), "utf8")).toBe("3.mp4");
  expect(readFileSync(filename(old.audioSrc!), "utf8")).toBe("3.mp3");
  expect(readFileSync(filename(scene.audioSrc!), "utf8")).toBe("new voice");
  expect(scene.subtitleSegments).toEqual(segments);
  const frames = getSceneFrames(plan, scene.durationInSeconds);
  const cues = buildSubtitleCuesFromSegments(scene.subtitleSegments!, plan.fps, frames);
  expect(cues.at(-1)?.endFrame).toBe(Math.ceil(7970 * plan.fps / 1000));
  expect(getTotalFrames(plan) - getTotalFrames(before)).toBe(frames - 150);
  expect(JSON.parse(readFileSync(result.manifestPath!, "utf8")).assets[3]).toMatchObject({
    imageSrc: old.imageSrc, videoSrc: old.videoSrc, audioSrc: scene.audioSrc, subtitleSegments: segments
  });
  expect(sceneReviews[3].assetSyncState).toBe("synced");
  expect(sceneReviews[3].generatedAssetSignature).toBe(buildSceneAssetSignature(scene));
});

it("never silently unlocks a shot after a conflicting edit", async () => {
  const result = await updateDraftScene(fixture(), "4", edit);
  await expect(updateDraftScene(result, "4", {imagePrompt: "a different shot"})).rejects.toThrow("画面");
  expect(result.draft.plan.scenes[3].imagePrompt).toContain("phone");
  await updateDraftScene(result, "4", {preserveVisuals: false, imagePrompt: "a different shot"});
  await regenerateDraftSceneAssets(result, "4");
  expect(generateSceneAsset).toHaveBeenCalledTimes(1);
  expect(tts).not.toHaveBeenCalled();
});

it("fails before synthesis if the referenced clip is missing", async () => {
  const result = await updateDraftScene(fixture(), "4", edit);
  rmSync(filename(result.draft.plan.scenes[3].videoSrc!));
  await expect(renderVideoDraft(result, "unused.mp4")).rejects.toThrow("画面");
  expect(tts).not.toHaveBeenCalled();
  expect(generateSceneAsset).not.toHaveBeenCalled();
  expect(renderPlanToVideo).not.toHaveBeenCalled();
});

it("keeps the previous media on failure, and retries without generating pictures", async () => {
  const result = await updateDraftScene(fixture(), "4", edit);
  const previous = structuredClone(result.draft.manifest);
  tts.mockImplementationOnce(async ({audioPath}) => {
    writeFileSync(audioPath, "partial");
    throw new Error("offline");
  });
  await expect(renderVideoDraft(result, "unused.mp4")).rejects.toThrow("offline");
  expect(renderPlanToVideo).not.toHaveBeenCalled();
  expect(result.draft.manifest).toEqual(previous);
  expect(result.draft.sceneReviews[3].assetSyncState).toBe("stale");
  expect(readFileSync(filename(previous!.assets[3].audioSrc), "utf8")).toBe("3.mp3");
  await regenerateDraftSceneAssets(result, "4");
  expect(tts).toHaveBeenCalledTimes(2);
  expect(generateSceneAsset).not.toHaveBeenCalled();
});

it("rejects a missing visual reference in the manifest before spending on speech", async () => {
  const result = await updateDraftScene(fixture(), "4", edit);
  result.draft.manifest!.assets[3].imageSrc = "swapped.png";
  await expect(regenerateDraftSceneAssets(result, "4")).rejects.toThrow("素材清单");
  expect(tts).not.toHaveBeenCalled();
  expect(generateSceneAsset).not.toHaveBeenCalled();
});

it("does not promote an invalid subtitle track or spend on blocked text", async () => {
  const result = await updateDraftScene(fixture(), "4", {...edit, voiceover: "躺着赚钱"});
  await expect(regenerateDraftSceneAssets(result, "4")).rejects.toThrow("领域合规");
  expect(tts).not.toHaveBeenCalled();
  await updateDraftScene(result, "4", {voiceover: revisedText});
  tts.mockImplementationOnce(async ({audioPath}) => {
    writeFileSync(audioPath, "too short");
    return {durationInSeconds: 2, subtitleSegments: segments};
  });
  await expect(renderVideoDraft(result, "unused.mp4")).rejects.toThrow("字幕时间");
  expect(renderPlanToVideo).not.toHaveBeenCalled();
  expect(result.draft.sceneReviews[3].assetSyncState).toBe("stale");
  expect(result.draft.sceneReviews[3].pendingNarration).toBeDefined();
});

it("clears previous timestamps when the new voice has none", async () => {
  const result = await updateDraftScene(fixture(), "2", edit);
  tts.mockImplementationOnce(async ({audioPath}) => {
    writeFileSync(audioPath, "no timing");
    return {durationInSeconds: 3.2, subtitleSegments: []};
  });
  await regenerateDraftSceneAssets(result, "2");
  const scene = result.draft.plan.scenes[1];
  expect(scene.subtitleSegments).toEqual([]);
  expect(scene.voiceover).toBe(revisedText);
  expect(scene.imageSrc).toBe(result.draft.manifest!.assets[1].imageSrc);
  expect(result.draft.sceneReviews[1].pendingNarration).toBeUndefined();
});

it("leaves the newer script stale when an in-flight synthesis finishes late", async () => {
  const result = await updateDraftScene(fixture(), "4", edit);
  tts.mockImplementationOnce(async ({audioPath}) => {
    await updateDraftScene(result, "4", {voiceover: "请查看最新字号。"});
    writeFileSync(audioPath, "obsolete take");
    return {durationInSeconds: 8, subtitleSegments: segments};
  });
  await expect(regenerateDraftSceneAssets(result, "4")).rejects.toThrow("发生了变化");
  expect(result.draft.sceneReviews[3].assetSyncState).toBe("stale");
  expect(result.draft.plan.scenes[3].voiceover).toBe("请查看最新字号。");
});

it("fits a fractional final frame before the transition guard", async () => {
  const result = await updateDraftScene(fixture(), "4", edit);
  tts.mockImplementationOnce(async ({audioPath}) => {
    writeFileSync(audioPath, "sub-frame");
    return {durationInSeconds: 8.009, subtitleSegments: [{text: revisedText, startMs: 0, endMs: 8009}]};
  });
  await regenerateDraftSceneAssets(result, "4");
  const {plan} = result.draft;
  const scene = plan.scenes[3];
  const frames = getSceneFrames(plan, scene.durationInSeconds);
  expect(buildSubtitleCuesFromSegments(scene.subtitleSegments!, plan.fps, frames).at(-1)?.endFrame).toBe(241);
});

it("also reserves the final timed cue on an ordinary scene regeneration", async () => {
  const result = await updateDraftScene(fixture(), "4", {voiceover: revisedText});
  vi.mocked(generateSceneAsset).mockResolvedValueOnce({
    sceneId: "4", imageSrc: "new.png", audioSrc: "new.mp3",
    actualAudioDurationInSeconds: 8, subtitleSegments: segments
  });
  await regenerateDraftSceneAssets(result, "4");
  const {plan} = result.draft;
  const frames = getSceneFrames(plan, plan.scenes[3].durationInSeconds);
  expect(buildSubtitleCuesFromSegments(segments, plan.fps, frames).at(-1)?.endFrame).toBe(240);
});

it("rejects bulk replacement and mixed edits while the shot is locked", async () => {
  const result = fixture();
  await expect(updateDraftScene(result, "4", {...edit, summary: "替换画面"})).rejects.toThrow("画面");
  await updateDraftScene(result, "4", edit);
  expect(getHighRiskSceneIds(result.draft)).not.toContain("4");
  await expect(generateAssetsForDraft(result)).rejects.toThrow("锁定画面");
  expect(tts).not.toHaveBeenCalled();
  expect(generateSceneAsset).not.toHaveBeenCalled();
});

it("keeps the pending revision and original manifest if timeline preparation fails", async () => {
  const result = await updateDraftScene(fixture(), "4", edit);
  const draft = structuredClone(result.draft);
  vi.mocked(generateManifestBackgroundMusic).mockRejectedValueOnce(new Error("timeline failed"));
  await expect(regenerateDraftSceneAssets(result, "4")).rejects.toThrow("timeline failed");
  expect(result.draft).toEqual(draft);
});

it("cancels the pending lock if the operator reverts the narration", async () => {
  const result = await updateDraftScene(fixture(), "4", edit);
  await updateDraftScene(result, "4", {voiceover: "查看预览"});
  expect(result.draft.sceneReviews[3].pendingNarration).toBeUndefined();
  expect(result.draft.sceneReviews[3].assetSyncState).toBe("synced");
  await expect(renderVideoDraft(result, "unused.mp4")).rejects.toThrow("render reached");
  expect(generateSceneAsset).not.toHaveBeenCalled();
  expect(tts).not.toHaveBeenCalled();
});
