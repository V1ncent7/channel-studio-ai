import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import "../../domains/bootstrap";
import {MOBILE_TUTOR_COMPLIANCE_PROFILE} from "../../domains/mobile-tutor/compliance-profile";
import {validatePlan} from "../compliance/engine";
import {buildSceneAssetSignature, buildSceneReview} from "../consistency";
import {renderVideoDraft, updateDraftScene, type DraftVideoResult} from "../producer";
import {renderPlanToVideo} from "../render";
import {getAutoApprovalDecision} from "../review-policy";
import {generateSceneAsset} from "../assets";
import type {VideoPlan} from "../../types";

vi.mock("../render", () => ({
  renderPlanToVideo: vi.fn(async () => {throw new Error("render invoked");})
}));
vi.mock("../assets", async (original) => ({
  ...await original<typeof import("../assets")>(),
  generateManifestBackgroundMusic: vi.fn(async () => undefined),
  generateSceneAsset: vi.fn(async () => {throw new Error("fixture provider offline");})
}));

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "draft-review-"));
  vi.stubEnv("OPENAI_API_KEY", "");
  vi.stubGlobal("fetch", vi.fn(() => {throw new Error("No network in this test");}));
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(dir, {recursive: true, force: true});
});

function fixture(): DraftVideoResult {
  const plan: VideoPlan = {
    title: "手机字体设置", subtitle: "", hook: "手机字太小怎么办", callToAction: "收藏步骤", fps: 30,
    scenes: ["打开设置", "选择显示", "调整字号", "查看预览"].map((text, i) => ({
      id: String(i+1), title: text, summary: text, bullets: [text], voiceover: text,
      imagePrompt: "a phone showing the settings page", durationInSeconds: 5,
      palette: {backgroundFrom: "#fff", backgroundTo: "#fff", text: "#000", accent: "#333"},
      audioSrc: "audio-" + (i+1) + ".mp3", imageSrc: "phone-" + (i+1) + ".png"
    }))
  };
  return {
    usedAssets: true, draftPath: path.join(dir,"draft.json"), planPath: path.join(dir,"plan.json"),
    draft: {
      idea: plan.title, plan, format:"portrait", generateAssets:true, assetOutputDir:dir,
      domainId:"mobile-tutor", domainCompliance:validatePlan(plan,MOBILE_TUTOR_COMPLIANCE_PROFILE,"mobile-tutor"),
      manifest: {assets: plan.scenes.map(s=>({sceneId:s.id, audioSrc:s.audioSrc, imageSrc:s.imageSrc}))},
      sceneReviews:plan.scenes.map((scene,sceneIndex)=>buildSceneReview({scene,sceneIndex,
        generatedAssetSignature:buildSceneAssetSignature(scene),generateAssets:true}))
    }
  } as DraftVideoResult;
}

it("editing narration leaves only the changed scene out of sync", async () => {
  const draft = await updateDraftScene(fixture(),"4",{voiceover:"先查看更大的字体预览，再确认。"});
  expect(draft.draft.sceneReviews.map(r=>r.assetSyncState)).toEqual(["synced","synced","synced","stale"]);
});
it("a failed scene regeneration must stop final rendering", async () => {
  const draft = fixture();
  await updateDraftScene(draft, "4", {voiceover: "修改后的旁白"});
  await expect(renderVideoDraft(draft,path.join(dir,"test.mp4"))).rejects.toThrow("fixture provider offline");
  expect(generateSceneAsset).toHaveBeenCalledTimes(1);
  expect(renderPlanToVideo).not.toHaveBeenCalled();
});
it("rechecks the current domain after editing the script", async () => {
  const draft = await updateDraftScene(fixture(),"4",{voiceover:"躺着赚钱"});
  expect(validatePlan(draft.draft.plan,MOBILE_TUTOR_COMPLIANCE_PROFILE,"mobile-tutor").passed).toBe(false);
  expect(draft.draft.domainCompliance?.passed).toBe(false);
  expect(draft.draft.complianceDeltas?.length).toBeGreaterThan(0);
  const corrected = await updateDraftScene(draft, "4", {voiceover: "查看预览"});
  expect(corrected.draft.domainCompliance?.passed).toBe(true);
});
it("a blocking domain report rules out automatic approval even with strong scores", () => {
  const {draft} = fixture();
  draft.plan.scenes[3].voiceover="躺着赚钱";
  draft.domainCompliance=validatePlan(draft.plan,MOBILE_TUTOR_COMPLIANCE_PROFILE,"mobile-tutor");
  draft.platformFit={score:99,strengths:[],risks:[],recommendations:[]};
  for (const r of draft.sceneReviews) {r.consistency.score=99;r.consistency.riskLevel="low";}
  expect(draft.domainCompliance.passed).toBe(false);
  expect(getAutoApprovalDecision(draft).eligible).toBe(false);
});

it("renders after replacing only the edited scene and recording its new signature", async () => {
  const draft = await updateDraftScene(fixture(), "4", {voiceover: "查看调整后的字体。"});
  vi.mocked(generateSceneAsset).mockResolvedValueOnce({
    sceneId: "4", imageSrc: "new.png", audioSrc: "new.mp3", actualAudioDurationInSeconds: 3
  });
  await expect(renderVideoDraft(draft, path.join(dir, "test.mp4"))).rejects.toThrow("render invoked");
  expect(generateSceneAsset).toHaveBeenCalledTimes(1);
  expect(generateSceneAsset).toHaveBeenCalledWith(expect.objectContaining({sceneIndex: 3}));
  expect(draft.draft.plan.scenes[3].audioSrc).toBe("new.mp3");
  expect(draft.draft.sceneReviews[3].assetSyncState).toBe("synced");
  expect(renderPlanToVideo).toHaveBeenCalledTimes(1);
});

it("keeps synced assets for title-only edits", async () => {
  const draft = await updateDraftScene(fixture(), "4", {title: "最后再看一眼"});
  expect(draft.draft.sceneReviews.every(r => r.assetSyncState === "synced")).toBe(true);
  await expect(renderVideoDraft(draft, path.join(dir, "test.mp4"))).rejects.toThrow("render invoked");
  expect(generateSceneAsset).not.toHaveBeenCalled();
});

it("stops before spending on a blocked revision, even if the cached report passed", async () => {
  const draft = fixture();
  draft.draft.plan.scenes[3].voiceover = "躺着赚钱";
  expect(draft.draft.domainCompliance?.passed).toBe(true);
  await expect(renderVideoDraft(draft, path.join(dir, "test.mp4"))).rejects.toThrow("领域合规");
  expect(generateSceneAsset).not.toHaveBeenCalled();
  expect(renderPlanToVideo).not.toHaveBeenCalled();
});

it("does not render stale assets without a regeneration directory", async () => {
  const draft = await updateDraftScene(fixture(), "4", {voiceover: "调整字体后再确认。"});
  draft.draft.assetOutputDir = undefined;
  await expect(renderVideoDraft(draft, path.join(dir, "test.mp4"))).rejects.toThrow("尚未同步");
  expect(renderPlanToVideo).not.toHaveBeenCalled();
});

it("rejects empty placeholder assets even when they have a scene ID", async () => {
  const draft = fixture();
  draft.draft.manifest!.assets[0].audioSrc = "";
  expect(getAutoApprovalDecision(draft.draft).reason).toContain("缺少素材");
  await expect(renderVideoDraft(draft, path.join(dir, "test.mp4"))).rejects.toThrow("缺少素材");
  expect(renderPlanToVideo).not.toHaveBeenCalled();
});
