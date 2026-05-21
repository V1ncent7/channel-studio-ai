/**
 * No-cross-contamination regression test.
 *
 * Runs a lightweight "smoke" assertion over every installed domain,
 * catching the regressions that have bitten us:
 *
 * 1. Every domain's declared defaults (content preset / topic template /
 *    presenter / voice / hook skeleton / CTA strategy) exist in the
 *    domain's own allowed list — no dangling IDs.
 * 2. createAgentContext returns a context that honours the active
 *    domain's constraints — the context's presenter/voice/etc are all
 *    from the domain's allowed lists, never from senior-life defaults.
 * 3. renderHookPrompt / renderCtaPromptClause don't crash when called
 *    with each domain's own default skeleton / strategy id (this is the
 *    regression that produced "Cannot read properties of undefined").
 * 4. A minimal plan that references the domain's defaults has zero
 *    cross-domain drift according to the drift scanner.
 */

import {describe, it, expect} from "vitest";
import "../bootstrap";
import {listDomains, resolveDomainProfile} from "../index";
import {createAgentContext} from "../../lib/agent-framework/context";
import {renderHookPrompt} from "../../lib/hook-variants";
import {renderCtaPromptClause, validateCtaAgainstBannedPhrases} from "../../lib/cta-strategies";
import {scanDomainDrift} from "../../lib/compliance/domain-drift";
import type {VideoPlan} from "../../types";

const domains = listDomains();

describe("domain declared defaults are internally consistent", () => {
  for (const domain of domains) {
    it(`${domain.id}: defaultContentPresetId exists in contentPresets`, () => {
      const p = domain.contentPresets.find((x) => x.id === domain.defaultContentPresetId);
      expect(p, `${domain.id} default content preset missing`).toBeDefined();
    });

    it(`${domain.id}: defaultTopicTemplateId exists in topicTemplates`, () => {
      const t = domain.topicTemplates.find((x) => x.id === domain.defaultTopicTemplateId);
      expect(t, `${domain.id} default topic template missing`).toBeDefined();
    });

    it(`${domain.id}: defaultPersonaId exists in allowedPersonaIds`, () => {
      expect(domain.presenterConstraint.allowedPersonaIds).toContain(
        domain.presenterConstraint.defaultPersonaId
      );
    });

    it(`${domain.id}: defaultVoiceId exists in allowedVoiceIds`, () => {
      expect(domain.voiceConstraint.allowedVoiceIds).toContain(
        domain.voiceConstraint.defaultVoiceId
      );
    });

    it(`${domain.id}: defaultHookSkeletonId exists in hookSkeletons`, () => {
      const s = domain.hookSkeletons.find((x) => x.id === domain.defaultHookSkeletonId);
      expect(s, `${domain.id} default hook skeleton missing`).toBeDefined();
    });

    it(`${domain.id}: defaultStrategyId exists in ctaPalette.strategies`, () => {
      const s = domain.ctaPalette.strategies.find((x) => x.id === domain.ctaPalette.defaultStrategyId);
      expect(s, `${domain.id} default CTA strategy missing`).toBeDefined();
    });
  }
});

describe("createAgentContext snaps to domain constraints", () => {
  for (const domain of domains) {
    it(`${domain.id}: context uses domain's own default everything`, async () => {
      const ctx = await createAgentContext({
        idea: "测试话题",
        domainId: domain.id
      });
      expect(ctx.domain.id).toBe(domain.id);
      expect(domain.contentPresets.map((p) => p.id)).toContain(ctx.contentPresetId);
      expect(domain.topicTemplates.map((t) => t.id)).toContain(ctx.topicTemplateId);
      expect(domain.presenterConstraint.allowedPersonaIds).toContain(ctx.presenterPresetId);
      expect(domain.voiceConstraint.allowedVoiceIds).toContain(ctx.voicePresetId);
    });

    it(`${domain.id}: context ignores out-of-domain ids and falls back to defaults`, async () => {
      const ctx = await createAgentContext({
        idea: "测试话题",
        domainId: domain.id,
        // Deliberately pass senior-life IDs to every field. A non-senior-life
        // domain should ignore them (unless they happen to be in its own
        // allowed list) and fall back to its declared defaults.
        contentPresetId: "__does_not_exist__",
        topicTemplateId: "__does_not_exist__",
        presenterPresetId: "__does_not_exist__",
        voicePresetId: "__does_not_exist__"
      });
      expect(ctx.contentPresetId).toBe(domain.defaultContentPresetId);
      expect(ctx.topicTemplateId).toBe(domain.defaultTopicTemplateId);
      expect(ctx.presenterPresetId).toBe(domain.presenterConstraint.defaultPersonaId);
      expect(ctx.voicePresetId).toBe(domain.voiceConstraint.defaultVoiceId);
    });
  }
});

describe("hook + CTA renderers don't crash on any domain's own ids", () => {
  for (const domain of domains) {
    it(`${domain.id}: renderHookPrompt accepts every domain hook skeleton id`, () => {
      for (const skeleton of domain.hookSkeletons) {
        const out = renderHookPrompt(skeleton.id, "测试主题", {}, domain);
        expect(out.length).toBeGreaterThan(20);
        expect(out).toContain(skeleton.id);
      }
    });

    it(`${domain.id}: renderCtaPromptClause accepts every domain CTA strategy id`, () => {
      for (const strategy of domain.ctaPalette.strategies) {
        const out = renderCtaPromptClause(strategy.id, "测试主题", domain);
        expect(out.length).toBeGreaterThan(20);
        expect(out).toContain(strategy.id);
      }
    });

    it(`${domain.id}: validateCtaAgainstBannedPhrases flags domain bad examples`, () => {
      for (const strategy of domain.ctaPalette.strategies) {
        if (strategy.badExamples.length === 0) continue;
        const result = validateCtaAgainstBannedPhrases(strategy.badExamples[0], strategy.id, domain);
        expect(result.passed).toBe(false);
        expect(result.detectedBanned.length).toBeGreaterThan(0);
      }
    });
  }
});

describe("drift scanner — the active domain's own default topic example is not flagged", () => {
  // This is a shallow smoke check: the drift scanner is meant to catch
  // "retirement-life video mentions 分格药盒" class of bugs, not to assert
  // zero drift on every synthetic plan. So we only assert that a plan
  // containing ONLY the domain's own seedKeywords is not self-flagged.
  for (const domain of domains) {
    it(`${domain.id}: a plan built from the domain's own seedKeywords is not flagged`, () => {
      const topic = domain.topicTemplates.find((t) => t.id === domain.defaultTopicTemplateId);
      if (!topic) throw new Error(`${domain.id} missing default topic`);
      const ownSeeds = topic.seedKeywords.join("，");
      const plan = {
        title: "测试",
        description: "smoke",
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
            voiceover: ownSeeds,
            imagePrompt: ownSeeds,
            durationInSeconds: 5
          }
        ]
      } as unknown as VideoPlan;
      const report = scanDomainDrift(plan, domain, domains);
      // Drift should be zero — the plan text is verbatim this domain's
      // own seedKeywords.
      if (!report.passed) {
        throw new Error(`${domain.id} self-drift: ${JSON.stringify(report.warnings)}`);
      }
      expect(report.passed).toBe(true);
    });
  }
});

describe("inferDomainFromIdea routes canonical topics to the right domain", () => {
  const canonicalTopics: Record<string, string> = {
    "senior-life": "谷雨防跌三件事，卫生间扶手这样装",
    "family-cooking": "番茄牛腩面的家常做法 + 买菜挑新鲜",
    "retirement-life": "退休第一天我坐在客厅，老两口喝茶聊带孙子",
    "mobile-tutor": "教爸妈用微信视频通话，付款码怎么打开",
    "anti-scam": "扫码送鸡蛋和假冒公安电话诈骗，记住 96110"
  };

  for (const [domainId, idea] of Object.entries(canonicalTopics)) {
    it(`${domainId}: canonical idea is inferred correctly`, async () => {
      const {inferDomainFromIdea} = await import("../../lib/domain-inference");
      const {DEFAULT_DOMAIN_ID} = await import("../index");
      const result = inferDomainFromIdea(idea, domains, DEFAULT_DOMAIN_ID);
      expect(result.domainId, `idea "${idea}" should route to ${domainId} but got ${result.domainId}`).toBe(domainId);
    });
  }
});
