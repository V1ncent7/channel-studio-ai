import {describe, it, expect} from "vitest";
import "../../../domains/bootstrap";
import {listDomains, resolveDomainProfile} from "../../../domains";
import {scanDomainDrift} from "../domain-drift";
import type {VideoPlan} from "../../../types";

const makePlan = (overrides: Partial<VideoPlan> = {}): VideoPlan => ({
  title: "测试视频",
  description: "test",
  aspectRatio: "9:16",
  format: "portrait",
  backgroundColor: "#ffffff",
  width: 1080,
  height: 1920,
  fps: 30,
  scenes: [
    {
      id: "s1",
      title: "开篇",
      voiceover: "开场白",
      imagePrompt: "一张温馨的中式客厅图",
      durationInSeconds: 5
    },
    {
      id: "s2",
      title: "结尾",
      voiceover: "结束语",
      imagePrompt: "一张告别的图",
      durationInSeconds: 4
    }
  ],
  ...overrides
} as VideoPlan);

describe("scanDomainDrift", () => {
  const all = listDomains();

  it("flags retirement-life plans that include medical props in image prompts", () => {
    const retire = resolveDomainProfile("retirement-life");
    const plan = makePlan({
      scenes: [
        {
          id: "s1",
          title: "开篇",
          voiceover: "讲讲退休后的生活",
          // Medical props should not appear in a retirement-life video
          imagePrompt: "客厅里的分格药盒和血压计",
          durationInSeconds: 5
        }
      ] as VideoPlan["scenes"]
    });
    const report = scanDomainDrift(plan, retire, all);
    expect(report.totalHits).toBeGreaterThan(0);
    expect(report.passed).toBe(false);
    const offendingTerms = report.warnings.map((w) => w.term);
    expect(offendingTerms.some((t) => t.includes("药") || t.includes("血压"))).toBe(true);
  });

  it("passes a clean retirement-life plan with no foreign vocabulary", () => {
    const retire = resolveDomainProfile("retirement-life");
    const plan = makePlan({
      title: "退休头一个月",
      scenes: [
        {
          id: "s1",
          title: "开篇",
          voiceover: "退休头一个月，我在阳台花和孙子玩",
          imagePrompt: "老两口并排坐着的客厅，阳台花盛开",
          durationInSeconds: 5
        }
      ] as VideoPlan["scenes"]
    });
    const report = scanDomainDrift(plan, retire, all);
    if (!report.passed) {
      throw new Error(`unexpected drift: ${JSON.stringify(report.warnings)}`);
    }
    expect(report.passed).toBe(true);
    expect(report.totalHits).toBe(0);
  });

  it("flags family-cooking plans that mention 反诈 (anti-scam leak)", () => {
    const cooking = resolveDomainProfile("family-cooking");
    const plan = makePlan({
      scenes: [
        {
          id: "s1",
          title: "开篇",
          voiceover: "今天做番茄炒蛋，顺便说下反诈",
          imagePrompt: "番茄炒蛋 + 扫码 警告",
          durationInSeconds: 5
        }
      ] as VideoPlan["scenes"]
    });
    const report = scanDomainDrift(plan, cooking, all);
    expect(report.totalHits).toBeGreaterThan(0);
    expect(report.warnings.some((w) => w.owningDomainId === "anti-scam")).toBe(true);
  });

  it("locates drift in the correct field (voiceover vs imagePrompt)", () => {
    const mobile = resolveDomainProfile("mobile-tutor");
    const plan = makePlan({
      scenes: [
        {
          id: "s1",
          title: "开篇",
          voiceover: "打开微信视频通话",
          // Foreign: 96110 is an anti-scam-only seed keyword
          imagePrompt: "手机提示拨打 96110 反诈专线",
          durationInSeconds: 5
        }
      ] as VideoPlan["scenes"]
    });
    const report = scanDomainDrift(plan, mobile, all);
    expect(report.totalHits).toBeGreaterThan(0);
    expect(report.warnings.some((w) => w.field === "imagePrompt")).toBe(true);
  });
});
