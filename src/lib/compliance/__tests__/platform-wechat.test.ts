/**
 * M2-B regression — proves the platform-wechat common compliance layer
 * is actually applied to every domain. The claim this test guards:
 *
 *   "Declare a rule once in platform-wechat.ts, it fires across
 *    every domain. No copy-paste required."
 *
 * These tests fail if:
 *   • Any domain drops the `mergeWithWechatPlatform` wrapper.
 *   • A platform rule is removed without a conscious decision (it
 *     would silently stop firing across 5 domains).
 *   • The domain override mechanism (same rule id → domain wins)
 *     regresses.
 */

import {describe, it, expect} from "vitest";
import "../../../domains/bootstrap";
import {listDomains} from "../../../domains";
import {sanitizeText, validatePlan} from "../engine";
import {
  WECHAT_PLATFORM_COMPLIANCE_RULES,
  WECHAT_PLATFORM_PRESENTER_CONSTRAINTS,
  WECHAT_PLATFORM_TAG_BLACKLIST,
  mergeWithWechatPlatform,
  listPlatformRuleIds
} from "../platform-wechat";
import type {ComplianceProfile} from "../../../domains/types";
import type {VideoPlan} from "../../../types";

const domains = listDomains();

describe("every domain's compliance profile includes platform layer", () => {
  for (const domain of domains) {
    it(`${domain.id}: profile.rules contains every platform rule id (or a domain override)`, () => {
      const profile = domain.complianceProfile;
      const presentIds = new Set(profile.rules.map((r) => r.id));
      for (const platformId of listPlatformRuleIds()) {
        expect(
          presentIds.has(platformId),
          `${domain.id} is missing platform rule "${platformId}" — did the domain forget mergeWithWechatPlatform?`
        ).toBe(true);
      }
    });

    it(`${domain.id}: platform presenter constraints are inherited`, () => {
      const profile = domain.complianceProfile;
      for (const constraint of WECHAT_PLATFORM_PRESENTER_CONSTRAINTS) {
        expect(profile.presenterConstraints).toContain(constraint);
      }
    });

    it(`${domain.id}: platform tag blacklist is inherited`, () => {
      const profile = domain.complianceProfile;
      for (const tag of WECHAT_PLATFORM_TAG_BLACKLIST) {
        expect(profile.tagBlacklist).toContain(tag);
      }
    });
  }
});

describe("platform rules fire on plans under any domain", () => {
  // Picks a handful of platform-only phrases that no domain declares
  // locally. If the platform layer is missing, these would slip through.
  const canaryPhrases = [
    {phrase: "100%安全", ruleId: "wechat.absolute-100-safe"},
    {phrase: "根治", ruleId: "wechat.cure-root"},
    {phrase: "神医", ruleId: "wechat.miracle-doctor"}
  ];

  for (const domain of domains) {
    for (const canary of canaryPhrases) {
      it(`${domain.id}: "${canary.phrase}" is flagged by rule ${canary.ruleId}`, () => {
        const {flags} = sanitizeText(
          `这东西${canary.phrase}效果明显`,
          domain.complianceProfile
        );
        const matched = flags.find((f) => f.ruleId === canary.ruleId);
        expect(matched, `${domain.id} did not flag "${canary.phrase}"`).toBeDefined();
        expect(matched?.severity).toBe("block");
      });
    }
  }
});

describe("mergeWithWechatPlatform precedence + isolation", () => {
  const DUMMY_DOMAIN: ComplianceProfile = {
    id: "dummy",
    label: "Dummy",
    description: "test-only",
    rules: [
      {
        id: "wechat.cure-root", // ← same id as a platform rule
        pattern: "根治",
        severity: "soften", // ← override: platform had "block"
        reason: "dummy domain override",
        replacement: "帮大忙"
      },
      {
        id: "dummy-only",
        pattern: "自家词",
        severity: "warn",
        reason: "dummy-only"
      }
    ],
    softenMap: {"根治": "帮大忙"},
    presenterConstraints: ["dummy constraint"],
    tagBlacklist: ["#dummy-only"],
    disclaimerRequired: false
  };

  const merged = mergeWithWechatPlatform(DUMMY_DOMAIN);

  it("domain rule wins on id collision with platform", () => {
    const matching = merged.rules.filter((r) => r.id === "wechat.cure-root");
    expect(matching).toHaveLength(1);
    expect(matching[0].severity).toBe("soften");
    expect(matching[0].replacement).toBe("帮大忙");
  });

  it("domain-only rules are preserved", () => {
    expect(merged.rules.some((r) => r.id === "dummy-only")).toBe(true);
  });

  it("platform-only rules flow through", () => {
    expect(merged.rules.some((r) => r.id === "wechat.absolute-100-safe")).toBe(true);
  });

  it("presenter constraints are union-deduped with platform first", () => {
    for (const c of WECHAT_PLATFORM_PRESENTER_CONSTRAINTS) {
      expect(merged.presenterConstraints).toContain(c);
    }
    expect(merged.presenterConstraints).toContain("dummy constraint");
  });

  it("tag blacklist is union-deduped with platform tags", () => {
    expect(merged.tagBlacklist).toContain("#100%安全");
    expect(merged.tagBlacklist).toContain("#dummy-only");
  });

  it("never mutates the input domain profile", () => {
    const snapshot = JSON.stringify(DUMMY_DOMAIN);
    mergeWithWechatPlatform(DUMMY_DOMAIN);
    expect(JSON.stringify(DUMMY_DOMAIN)).toBe(snapshot);
  });

  it("disclaimer config is carried from the domain (not platform)", () => {
    const withDisclaimer: ComplianceProfile = {
      ...DUMMY_DOMAIN,
      disclaimerRequired: true,
      disclaimerText: "test disclaimer"
    };
    const out = mergeWithWechatPlatform(withDisclaimer);
    expect(out.disclaimerRequired).toBe(true);
    expect(out.disclaimerText).toBe("test disclaimer");
  });
});

describe("validatePlan still reports correct block counts under merged profile", () => {
  const family = domains.find((d) => d.id === "family-cooking");
  if (!family) throw new Error("family-cooking domain not registered");

  const makePlan = (voiceover: string): VideoPlan => ({
    title: "测试",
    subtitle: "测试",
    hook: "测试钩子",
    callToAction: "关注我",
    fps: 30,
    scenes: [
      {
        id: "s1",
        title: "开篇",
        summary: "开篇",
        bullets: ["一", "二"],
        voiceover,
        imagePrompt: "一盘番茄炒蛋",
        durationInSeconds: 5,
        palette: {
          backgroundFrom: "#ffffff",
          backgroundTo: "#f5f0e8",
          text: "#2a2420",
          accent: "#c4531c"
        }
      }
    ]
  } as unknown as VideoPlan);

  it("family-cooking plan using platform-only phrase is still blocked", () => {
    // "抗癌" lives in platform layer, NOT in family-cooking's increment.
    // Before M2-B this was declared per-domain; after the refactor the
    // domain file no longer lists it but the merge injects it back.
    const plan = makePlan("这道菜抗癌又补钙");
    const report = validatePlan(plan, family.complianceProfile, family.id);
    const antiCancerFlag = report.flags.find((f) => f.ruleId === "wechat.anti-cancer");
    expect(antiCancerFlag, "platform rule wechat.anti-cancer should fire on family-cooking").toBeDefined();
    expect(report.passed).toBe(false);
  });

  it("platform rule count matches the exported list", () => {
    expect(WECHAT_PLATFORM_COMPLIANCE_RULES.length).toBe(listPlatformRuleIds().length);
    // Sanity: ids must be unique
    expect(new Set(listPlatformRuleIds()).size).toBe(listPlatformRuleIds().length);
  });
});
