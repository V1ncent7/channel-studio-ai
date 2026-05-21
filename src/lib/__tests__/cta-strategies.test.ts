import {describe, it, expect} from "vitest";
import {readFileSync} from "node:fs";
import path from "node:path";
import {
  CTA_STRATEGIES,
  COMMENT_HOOK_STRATEGIES,
  ALL_BANNED_CTA_PHRASES,
  pickCtaStrategy,
  pickCommentHookStrategy,
  renderCtaPromptClause,
  renderCommentHookPromptClause,
  validateCtaAgainstBannedPhrases,
  type CtaStrategyId
} from "../cta-strategies";
import "../../domains/bootstrap";
import {resolveDomainProfile} from "../../domains";

// senior-life is the reference domain that surfaces the legacy CTA_STRATEGIES
// via its own ctaPalette subset — so legacy-shaped tests still exercise the
// real code path.
const DOMAIN = resolveDomainProfile("senior-life");

// ── Registry shape ───────────────────────────────────────────────

describe("CTA_STRATEGIES registry", () => {
  it("contains at least 5 strategies", () => {
    expect(Object.keys(CTA_STRATEGIES).length).toBeGreaterThanOrEqual(5);
  });

  it("each entry has required fields (id/label/psychology/template/example/bad_examples)", () => {
    for (const [key, strat] of Object.entries(CTA_STRATEGIES)) {
      expect(strat.id).toBe(key);
      expect(typeof strat.label).toBe("string");
      expect(strat.label.length).toBeGreaterThan(0);
      expect(typeof strat.psychology).toBe("string");
      expect(strat.psychology.length).toBeGreaterThan(0);
      expect(typeof strat.template).toBe("string");
      expect(strat.template.length).toBeGreaterThan(0);
      expect(typeof strat.example).toBe("string");
      expect(strat.example.length).toBeGreaterThan(0);
      expect(Array.isArray(strat.bad_examples)).toBe(true);
      expect(strat.bad_examples.length).toBeGreaterThan(0);
    }
  });

  it("every good example is free of banned phrases (positive example must not trip validator)", () => {
    for (const strat of Object.values(CTA_STRATEGIES)) {
      const res = validateCtaAgainstBannedPhrases(strat.example, strat.id as CtaStrategyId, DOMAIN);
      expect(res.passed, `${strat.id} example should not contain a banned phrase`).toBe(true);
    }
  });
});

describe("COMMENT_HOOK_STRATEGIES registry", () => {
  it("contains at least 3 strategies", () => {
    expect(Object.keys(COMMENT_HOOK_STRATEGIES).length).toBeGreaterThanOrEqual(3);
  });

  it("each entry has required fields", () => {
    for (const [key, strat] of Object.entries(COMMENT_HOOK_STRATEGIES)) {
      expect(strat.id).toBe(key);
      expect(strat.label.length).toBeGreaterThan(0);
      expect(strat.template.length).toBeGreaterThan(0);
      expect(strat.example.length).toBeGreaterThan(0);
    }
  });
});

// ── Determinism ──────────────────────────────────────────────────

describe("pickCtaStrategy — determinism", () => {
  it("returns the same ID for the same inputs", () => {
    const a = pickCtaStrategy("老人补钙避坑", "health_habit_explainer", "你平时怎么补钙呢？");
    const b = pickCtaStrategy("老人补钙避坑", "health_habit_explainer", "你平时怎么补钙呢？");
    expect(a).toBe(b);
  });

  it("dispatches industry-insider topics to insider_secret_v1", () => {
    expect(pickCtaStrategy("药店店员推荐的药", "industry_insider_reveal", undefined)).toBe(
      "insider_secret_v1"
    );
    expect(pickCtaStrategy("体检套餐怎么选", "industry_insider_reveal", undefined)).toBe(
      "insider_secret_v1"
    );
  });

  it("dispatches chronic-disease / medication topics to parenting_elderly_v1", () => {
    expect(pickCtaStrategy("高血压吃药", "chronic_disease_education", undefined)).toBe(
      "parenting_elderly_v1"
    );
  });

  it("dispatches fall/痴呆/safety topics to regret_avoidance_v1", () => {
    expect(pickCtaStrategy("预防老人跌倒", "safety_daily_living", undefined)).toBe(
      "regret_avoidance_v1"
    );
    expect(pickCtaStrategy("预防老年痴呆", "health_habit_explainer", undefined)).toBe(
      "regret_avoidance_v1"
    );
  });

  it("dispatches 别乱吃/买菜 topics to family_protection_v1", () => {
    expect(
      pickCtaStrategy("这5种菜要少吃伤肾又伤胃", "health_habit_explainer", undefined)
    ).toBe("family_protection_v1");
  });

  it("routes self-care / 养生 topics to self_empowerment_v1 (elderly-self audience)", () => {
    // 养生/睡眠/情绪/记忆 are self-care — the elderly viewer IS the subject
    // and will act on the content directly; child-audience framing would be
    // tone-deaf. See data_analysis/phase1 for why audience targeting matters.
    expect(pickCtaStrategy("春季养生小妙招", "health_habit_explainer", undefined)).toBe(
      "self_empowerment_v1"
    );
    expect(pickCtaStrategy("老人睡眠改善", "mental_wellness", undefined)).toBe(
      "self_empowerment_v1"
    );
    expect(pickCtaStrategy("每天练5分钟太极", "health_habit_explainer", undefined)).toBe(
      "self_empowerment_v1"
    );
  });

  it("routes peer-group cues to peer_sharing_v1", () => {
    expect(pickCtaStrategy("广场舞前做这3个拉伸", "health_habit_explainer", undefined)).toBe(
      "peer_sharing_v1"
    );
    expect(pickCtaStrategy("老姐妹聚会常聊的补钙偏方", "health_habit_explainer", undefined)).toBe(
      "peer_sharing_v1"
    );
  });

  it("falls back to shared_experience_v1 for truly generic topics with no signal", () => {
    // Intentionally neutral topic with none of the audience signals —
    // shared_experience (audience="any") is the safest default.
    expect(pickCtaStrategy("清明应季蔬菜怎么挑", "health_habit_explainer", undefined)).toBe(
      "shared_experience_v1"
    );
  });
});

describe("pickCommentHookStrategy — determinism", () => {
  it("returns same ID for same topic", () => {
    expect(pickCommentHookStrategy("老人补钙避坑")).toBe(pickCommentHookStrategy("老人补钙避坑"));
  });

  it("dispatches 误区/坑 topics to regret_share_v1", () => {
    expect(pickCommentHookStrategy("补钙5大误区")).toBe("regret_share_v1");
    expect(pickCommentHookStrategy("老人吃药避坑指南")).toBe("regret_share_v1");
  });

  it("dispatches A-vs-B / choice topics to scenario_choice_v1", () => {
    expect(pickCommentHookStrategy("早餐粥还是鸡蛋")).toBe("scenario_choice_v1");
    expect(pickCommentHookStrategy("温水还是凉白开")).toBe("scenario_choice_v1");
  });

  it("defaults to family_poll_v1 otherwise", () => {
    expect(pickCommentHookStrategy("春季安睡秘诀")).toBe("family_poll_v1");
  });
});

// ── Phase 1 anti-pattern coverage ────────────────────────────────
//
// The actual weak CTAs recorded on the bottom-3 Phase 1 videos MUST each
// trigger at least one strategy's banned_examples list — that's what
// makes these strategies "reverse-engineered from real data".

describe("Phase 1 lineage — anti-patterns must be caught", () => {
  it("at least one strategy's bad_examples catches every bottom-3 Phase-1 CTA", () => {
    const lineagePath = path.resolve(
      __dirname,
      "../../../data_analysis/phase1/lineage.json"
    );
    const lineage: Array<{cta?: string}> = JSON.parse(readFileSync(lineagePath, "utf8"));
    const allCtas = lineage.map((r) => r.cta ?? "").filter((s) => s.length > 0);
    expect(allCtas.length).toBeGreaterThan(0);

    // For the three CTAs with the weakest, most-templated framing, confirm
    // at least one phrase in ALL_BANNED_CTA_PHRASES matches a substring.
    // These are exactly the kinds of CTAs the Phase 1 report flagged.
    const weakTargets = [
      "觉得有用就收藏转发给家人吧",
      "收藏备用，转发给有需要的家人亲友，出门就能照着做",
      "收藏起来，转发给家人亲友，谷雨前后照着做就行"
    ];

    for (const cta of weakTargets) {
      const matched = ALL_BANNED_CTA_PHRASES.some((banned) => cta.includes(banned));
      expect(
        matched,
        `Phase 1 weak CTA "${cta}" should match at least one banned phrase`
      ).toBe(true);
    }
  });

  it("validateCtaAgainstBannedPhrases flags a real weak Phase 1 CTA", () => {
    const result = validateCtaAgainstBannedPhrases(
      "觉得有用就收藏转发，有空照着做",
      "shared_experience_v1",
      DOMAIN
    );
    expect(result.passed).toBe(false);
    expect(result.detectedBanned.length).toBeGreaterThan(0);
  });

  it("passes a well-framed family-protection CTA", () => {
    const result = validateCtaAgainstBannedPhrases(
      "记得发给爸妈，下次他们买菜前先看这条，别再买错了",
      "family_protection_v1",
      DOMAIN
    );
    expect(result.passed).toBe(true);
    expect(result.detectedBanned).toEqual([]);
  });
});

// ── Prompt clause builders ───────────────────────────────────────

describe("renderCtaPromptClause", () => {
  it("embeds the strategy template + psychology + topic", () => {
    const out = renderCtaPromptClause("family_protection_v1", "老人补钙避坑", DOMAIN);
    expect(out).toContain("family_protection_v1");
    expect(out).toContain(CTA_STRATEGIES.family_protection_v1.template);
    expect(out).toContain(CTA_STRATEGIES.family_protection_v1.psychology);
    expect(out).toContain("老人补钙避坑");
  });

  it("lists the banned phrases from the selected strategy", () => {
    const out = renderCtaPromptClause("family_protection_v1", "吃钙片", DOMAIN);
    for (const banned of CTA_STRATEGIES.family_protection_v1.bad_examples) {
      expect(out).toContain(banned);
    }
    expect(out).toContain("BANNED");
  });
});

describe("renderCommentHookPromptClause", () => {
  it("embeds the chosen strategy template and topic", () => {
    const out = renderCommentHookPromptClause("family_poll_v1", "老人膝盖保养");
    expect(out).toContain("family_poll_v1");
    expect(out).toContain(COMMENT_HOOK_STRATEGIES.family_poll_v1.template);
    expect(out).toContain("老人膝盖保养");
  });
});
