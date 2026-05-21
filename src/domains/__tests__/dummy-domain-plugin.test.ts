/**
 * M2-C regression — proves the "common core + domain injection"
 * architecture actually works by plugging in a **synthetic domain at
 * test time** (never imported anywhere else in the codebase) and
 * asserting that every domain-aware lib/ function honours it.
 *
 * If this test fails, it means adding a new vertical would require
 * editing something under `src/lib/` — which is exactly the "松散"
 * coupling the user called out. Keep it green.
 *
 * Coverage per layer:
 *   • hook-variants.ts      — renderHookPrompt picks domain skeleton
 *   • cta-strategies.ts     — renderCtaPromptClause picks domain palette
 *   • cta-strategies.ts     — validateCtaAgainstBannedPhrases uses
 *                              domain bad examples
 *   • compliance/engine.ts  — sanitizeText fires domain rules
 *   • compliance/platform   — platform rules still fire on new domain
 *   • compliance/domain-drift — active domain's own seeds aren't flagged
 */

import {describe, it, expect, beforeAll, afterAll} from "vitest";
import "../bootstrap";
import {listDomains, registerDomain} from "../index";
import type {DomainProfile} from "../types";
import {renderHookPrompt} from "../../lib/hook-variants";
import {renderCtaPromptClause, validateCtaAgainstBannedPhrases} from "../../lib/cta-strategies";
import {sanitizeText} from "../../lib/compliance/engine";
import {scanDomainDrift} from "../../lib/compliance/domain-drift";
import {mergeWithWechatPlatform} from "../../lib/compliance/platform-wechat";
import type {VideoPlan} from "../../types";

const DUMMY_DOMAIN_ID = "m2c-dummy-plugin";

const buildDummyDomain = (): DomainProfile => ({
  id: DUMMY_DOMAIN_ID,
  label: "测试插件垂类",
  englishLabel: "M2C Dummy Plugin",
  description:
    "M2-C 测试专用的合成垂类。核心逻辑不能识别它的 id，只能读其数据。",
  audienceSignal: {
    primaryCohorts: [
      {
        id: "dummy_cohort",
        label: "测试受众",
        ageRange: "30-50",
        viewerRole: "content-subject",
        description: "测试用受众"
      }
    ],
    languageTone: "practical-peer",
    speechPaceCharsPerSec: 6,
    maxSubtitleCharsPerLine: 18,
    minFontSizePx: 36,
    interSentencePauseMs: 300,
    avoidVocabulary: [],
    ageMarkers: ["30后", "40后"]
  },
  contentPresets: [
    {
      id: "dummy_preset",
      label: "虚构内容预设",
      description: "测试预设",
      planningGuide: "测试用",
      visualGuide: "测试用",
      recommendedTopics: ["月球车养护", "电池舱"]
    }
  ],
  defaultContentPresetId: "dummy_preset",
  topicTemplates: [
    {
      id: "dummy_template",
      label: "月球车样板",
      headline: "测试用模板",
      whyItWorks: "仅用于验证",
      riskLevel: "safe",
      contentPresetId: "dummy_preset",
      problemFrame: "月球车跑太慢",
      sceneFormula: ["开篇", "展示", "结尾"],
      shareCue: "分享给同事",
      promptTemplate: "写一个关于 {topic} 的脚本",
      promptChecklist: ["月球车", "电池舱"],
      // Intentionally NON-OVERLAPPING vocabulary — ensures that if a
      // core module accidentally falls back to senior-life seeds, the
      // test would catch it.
      seedKeywords: ["月球车", "电池舱", "登月舱"]
    }
  ],
  defaultTopicTemplateId: "dummy_template",
  hookDictionary: {
    timeAnchors: ["黎明前"],
    objectAnchors: ["月球车"],
    subjectParts: [],
    subjectStates: [],
    reversalMarkers: [],
    cautionMarkers: [],
    benefitTerms: ["省电费"],
    dailyLifeTerms: ["电池舱"],
    avoidTemplates: []
  },
  hookSkeletons: [
    {
      id: "dummy_hook_skeleton",
      label: "测试钩子骨架",
      description: "仅用于 M2-C 回归",
      template: "黎明前月球车又跑不起来？三步检查登月舱。",
      example: "黎明前月球车又跑不起来？三步检查登月舱。",
      avoidPatterns: []
    }
  ],
  defaultHookSkeletonId: "dummy_hook_skeleton",
  ctaPalette: {
    strategies: [
      {
        id: "dummy_cta_strategy",
        label: "测试 CTA 策略",
        audienceCohortId: "dummy_cohort",
        psychology: "分享给同事",
        template: "帮我转给导航器厂的同事",
        example: "帮我转给导航器厂的同事",
        badExamples: ["绝对免费领电池舱"]
      }
    ],
    defaultStrategyId: "dummy_cta_strategy"
  },
  presenterConstraint: {
    allowedPersonaIds: ["wellness_professional"],
    defaultPersonaId: "wellness_professional"
  },
  voiceConstraint: {
    allowedVoiceIds: ["professional_female"],
    defaultVoiceId: "professional_female"
  },
  complianceProfile: mergeWithWechatPlatform({
    id: "dummy-compliance",
    label: "测试合规",
    description: "仅测试",
    rules: [
      {
        id: "dummy-block",
        pattern: "月球车故障率100%",
        severity: "block",
        reason: "dummy test rule"
      }
    ],
    softenMap: {},
    presenterConstraints: ["dummy presenter constraint"],
    tagBlacklist: ["#测试拉黑"],
    disclaimerRequired: false
  }),
  assetStylePack: {
    colorPaletteHint: "星空灰 + 日出金",
    subjectHints: ["月球车", "电池舱"],
    sceneHints: ["月球表面", "登月舱外"],
    forbiddenVisuals: ["医院", "药瓶"],
    fontPresetDefault: "clean",
    visualStyleDefault: "realistic"
  },
  tagPalette: ["#月球车养护", "#电池舱"],
  hashtagExamples: ["#月球车养护"]
});

describe("M2-C dummy domain plug-in — common core + injection holds", () => {
  let dummy: DomainProfile;

  beforeAll(() => {
    dummy = buildDummyDomain();
    registerDomain(dummy);
  });

  afterAll(() => {
    // Leaves the dummy in the registry for the rest of the process, but
    // it's safely namespaced with its id so no other test collides.
  });

  it("domain is discoverable via listDomains()", () => {
    expect(listDomains().some((d) => d.id === DUMMY_DOMAIN_ID)).toBe(true);
  });

  it("renderHookPrompt uses the dummy's own hook skeleton example", () => {
    const out = renderHookPrompt(
      dummy.defaultHookSkeletonId,
      "月球车每天早上发动不起来",
      {},
      dummy
    );
    // Must contain the dummy's example phrase, proving the lookup went
    // through `domain.hookSkeletons` (not legacy senior-life fallback).
    expect(out).toContain("黎明前月球车");
    expect(out).toContain(dummy.defaultHookSkeletonId);
    // Must NOT contain senior-life's signature hook example.
    expect(out).not.toContain("谷雨");
    expect(out).not.toContain("膝盖");
  });

  it("renderCtaPromptClause uses the dummy's own CTA strategy example", () => {
    const out = renderCtaPromptClause(
      dummy.ctaPalette.defaultStrategyId,
      "月球车拖鞋选购",
      dummy
    );
    expect(out).toContain("导航器厂");
    expect(out).toContain(dummy.ctaPalette.defaultStrategyId);
    // senior-life's "关注" / "转发给家人" must not leak in.
    expect(out).not.toContain("转发给家人");
  });

  it("validateCtaAgainstBannedPhrases flags dummy-specific bad examples", () => {
    const dummyStrategy = dummy.ctaPalette.strategies[0];
    const check = validateCtaAgainstBannedPhrases(
      dummyStrategy.badExamples[0],
      dummyStrategy.id,
      dummy
    );
    expect(check.passed).toBe(false);
    expect(check.detectedBanned.length).toBeGreaterThan(0);
  });

  it("compliance engine fires dummy-specific rule", () => {
    const {flags} = sanitizeText(
      "月球车故障率100%，需要人工干预",
      dummy.complianceProfile
    );
    expect(flags.some((f) => f.ruleId === "dummy-block")).toBe(true);
  });

  it("compliance engine ALSO fires platform-wechat rules on dummy domain", () => {
    const {flags} = sanitizeText(
      "这东西100%安全，神医都推荐",
      dummy.complianceProfile
    );
    expect(flags.some((f) => f.ruleId === "wechat.absolute-100-safe")).toBe(true);
    expect(flags.some((f) => f.ruleId === "wechat.miracle-doctor")).toBe(true);
  });

  it("domain drift scanner treats dummy's seedKeywords as native (no false flag)", () => {
    const plan = {
      title: "月球车维护指南",
      subtitle: "登月舱操作手册",
      hook: "月球车",
      callToAction: "分享给导航器厂同事",
      fps: 30,
      scenes: [
        {
          id: "s1",
          title: "开篇",
          summary: "开篇",
          bullets: ["一", "二"],
          voiceover: "月球车、电池舱、登月舱，这些天天都在打交道",
          imagePrompt: "月球车停在登月舱外",
          durationInSeconds: 5,
          palette: {
            backgroundFrom: "#101010",
            backgroundTo: "#202020",
            text: "#ffffff",
            accent: "#c4531c"
          }
        }
      ]
    } as unknown as VideoPlan;

    const report = scanDomainDrift(plan, dummy, listDomains());
    if (!report.passed) {
      throw new Error(`dummy self-drift: ${JSON.stringify(report.warnings)}`);
    }
    expect(report.passed).toBe(true);
  });

  it("domain drift scanner DOES flag a dummy plan that contains senior-life-only terms", () => {
    // senior-life owns "老年" / "降压" — they belong to nobody else, so
    // they should appear as drift when used inside a dummy-domain plan.
    const plan = {
      title: "月球车维护",
      subtitle: "测试",
      hook: "月球车",
      callToAction: "分享",
      fps: 30,
      scenes: [
        {
          id: "s1",
          title: "开篇",
          summary: "开篇",
          bullets: ["一", "二"],
          voiceover: "月球车坏了，老年人也能修，记得降压药别断",
          imagePrompt: "月球车旁的分格药盒",
          durationInSeconds: 5,
          palette: {
            backgroundFrom: "#101010",
            backgroundTo: "#202020",
            text: "#ffffff",
            accent: "#c4531c"
          }
        }
      ]
    } as unknown as VideoPlan;

    const report = scanDomainDrift(plan, dummy, listDomains());
    // Must flag at least one foreign term (e.g. 分格药盒 from senior-life).
    expect(report.totalHits).toBeGreaterThan(0);
    expect(report.passed).toBe(false);
  });
});
