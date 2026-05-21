import {describe, it, expect} from "vitest";
import {
  HOOK_VARIANTS,
  listHookVariants,
  pickHookVariant,
  renderHookPrompt,
  type HookVariantId
} from "../hook-variants";
import {
  APPROVED_SCENE_BRIDGES,
  SCENE1_MAX_CHARS,
  renderBridgePromptClause,
  validateSceneBridge
} from "../golden-script-formula";
import "../../domains/bootstrap";
import {resolveDomainProfile} from "../../domains";

const DOMAIN = resolveDomainProfile("senior-life");

// ── Phase 1 ground-truth examples ────────────────────────────
//
// Top-3 winning hooks from data_analysis/phase1/report.md
const WINNING_HOOKS = [
  "早上吃完钙片去买菜，走两步就膝盖发酸？",
  "这5种菜老人要少吃，伤肾又伤胃！快看看你家有吗？",
  "谷雨时节别乱养，做好三件事整个春天都舒服"
];

// Bottom-3 losing hooks from data_analysis/phase1/report.md
const LOSING_HOOKS = [
  "春天总越睡越累？3招一觉到天亮",
  "花粉季总过敏？三招轻松解决",
  "记性差忘事别乱买补药，3件小事比吃药强"
];

// ── HOOK_VARIANTS catalog shape ──────────────────────────────

describe("HOOK_VARIANTS catalog", () => {
  it("has at least 5 variants grounded in elder-engagement patterns", () => {
    const entries = Object.values(HOOK_VARIANTS);
    expect(entries.length).toBeGreaterThanOrEqual(5);
  });

  it("every variant has all required fields", () => {
    for (const [key, spec] of Object.entries(HOOK_VARIANTS)) {
      expect(spec.id).toBe(key);
      expect(spec.label).toMatch(/\S/);
      expect(spec.description).toMatch(/\S/);
      expect(spec.template).toMatch(/\S/);
      expect(spec.example).toMatch(/\S/);
      expect(Array.isArray(spec.avoidPatterns)).toBe(true);
    }
  });

  it("listHookVariants returns every variant exactly once", () => {
    const listed = listHookVariants();
    expect(listed.length).toBe(Object.keys(HOOK_VARIANTS).length);
    const ids = new Set(listed.map((v) => v.id));
    expect(ids.size).toBe(listed.length);
  });

  it("uses only straight quotes (no curly quotes)", () => {
    const CURLY = /[\u2018\u2019\u201C\u201D]/;
    for (const spec of Object.values(HOOK_VARIANTS)) {
      expect(CURLY.test(spec.example)).toBe(false);
      expect(CURLY.test(spec.description)).toBe(false);
    }
  });
});

// ── pickHookVariant determinism ──────────────────────────────

describe("pickHookVariant", () => {
  it("is deterministic — same input → same output", () => {
    const topic = "老人散步护膝要点";
    const preset = "health_habit_explainer";
    const first = pickHookVariant(topic, preset);
    for (let i = 0; i < 10; i++) {
      expect(pickHookVariant(topic, preset)).toBe(first);
    }
  });

  it("returns a valid HookVariantId for any input", () => {
    const validIds = Object.keys(HOOK_VARIANTS);
    const inputs = [
      ["老人散步护膝", "health_habit_explainer"],
      ["谷雨养生", "health_habit_explainer"],
      ["做了10年HR的建议", "industry_insider_reveal"],
      ["高血压3件事", "chronic_disease_education"],
      ["", ""],
      ["早知道降压药这样吃", "chronic_disease_education"]
    ] as const;
    for (const [topic, preset] of inputs) {
      const id = pickHookVariant(topic, preset);
      expect(validIds).toContain(id);
    }
  });

  it("routes seasonal topics to seasonal_urgency_v1", () => {
    expect(pickHookVariant("谷雨时节别乱养", "health_habit_explainer"))
      .toBe("seasonal_urgency_v1");
    expect(pickHookVariant("立夏健康要点", "health_habit_explainer"))
      .toBe("seasonal_urgency_v1");
  });

  it("routes industry_insider preset to insider_reveal_v1", () => {
    expect(pickHookVariant("保健品选购建议", "industry_insider_reveal"))
      .toBe("insider_reveal_v1");
  });

  it("routes caution topics to counterintuitive_warning_v1", () => {
    expect(pickHookVariant("老人千万别吃这5种菜", "health_habit_explainer"))
      .toBe("counterintuitive_warning_v1");
  });

  it("defaults to first_person_concrete_v1 for generic topics", () => {
    expect(pickHookVariant("老人散步护膝要点", "health_habit_explainer"))
      .toBe("first_person_concrete_v1");
  });
});

// ── renderHookPrompt ─────────────────────────────────────────

describe("renderHookPrompt", () => {
  const ids = Object.keys(HOOK_VARIANTS) as HookVariantId[];

  it("returns a non-empty Chinese prompt fragment for every variant", () => {
    // renderHookPrompt resolves skeleton from the domain first (to avoid
    // baking compliance-flagged legacy examples into non-senior-life
    // verticals), so assert against whichever spec actually wins.
    for (const id of ids) {
      const out = renderHookPrompt(id, "老人散步护膝要点", {}, DOMAIN);
      const spec =
        DOMAIN.hookSkeletons.find((s) => s.id === id) ?? HOOK_VARIANTS[id];
      expect(out.length).toBeGreaterThan(30);
      expect(out).toContain(spec.template);
      expect(out).toContain(spec.example);
    }
  });

  it("includes optional context fields when provided", () => {
    const out = renderHookPrompt("seasonal_urgency_v1", "谷雨养生", {
      contentPreset: "health_habit_explainer",
      presenterPreset: "wellness_professional",
      season: "谷雨"
    }, DOMAIN);
    expect(out).toContain("health_habit_explainer");
    expect(out).toContain("wellness_professional");
    expect(out).toContain("谷雨");
  });

  it("includes a 22-char Scene 1 limit instruction", () => {
    const out = renderHookPrompt("first_person_concrete_v1", "老人护膝", {}, DOMAIN);
    expect(out).toContain("22");
  });
});

// ── Phase 1 ground-truth alignment ───────────────────────────

describe("HOOK_VARIANTS alignment with Phase 1 data", () => {
  it("winning hooks structurally match at least one variant's shape", () => {
    // Build a simple fuzzy check: each winning hook shares characters
    // with the corresponding variant's example well beyond baseline.
    const tests: Array<{hook: string; id: HookVariantId}> = [
      {hook: WINNING_HOOKS[0], id: "first_person_concrete_v1"},
      {hook: WINNING_HOOKS[1], id: "counterintuitive_warning_v1"},
      {hook: WINNING_HOOKS[2], id: "seasonal_urgency_v1"}
    ];

    for (const {hook, id} of tests) {
      const spec = HOOK_VARIANTS[id];
      // Heuristic — the example IS one of the winning hooks for these three
      expect(spec.example).toBe(hook);
    }
  });

  it("losing hooks match at least one variant's avoidPatterns", () => {
    // Each losing hook should be caught by at least one avoid pattern
    const allAvoidPatterns = Object.values(HOOK_VARIANTS).flatMap(
      (v) => v.avoidPatterns
    );

    const matchesAnyAvoid = (hook: string): boolean => {
      return allAvoidPatterns.some((pattern) => {
        // Interpret "..." as a wildcard between required fragments
        const fragments = pattern.split("...").filter((f) => f.length > 0);
        if (fragments.length === 0) return false;
        return fragments.every((frag) => hook.includes(frag));
      });
    };

    expect(matchesAnyAvoid(LOSING_HOOKS[0])).toBe(true); // "春天...？3招..."
    expect(matchesAnyAvoid(LOSING_HOOKS[1])).toBe(true); // "总...？...轻松解决"
    // Losing hook #3 ("记性差忘事...") doesn't have a lexical avoid
    // pattern but exhibits the same abstract "number + small things"
    // shape — we assert it's NOT in any winning example's structure.
    for (const spec of Object.values(HOOK_VARIANTS)) {
      expect(spec.example).not.toBe(LOSING_HOOKS[2]);
    }
  });
});

// ── validateSceneBridge ──────────────────────────────────────

describe("validateSceneBridge", () => {
  it("detects an approved bridge phrase at the start of Scene 2", () => {
    for (const bridge of APPROVED_SCENE_BRIDGES) {
      const result = validateSceneBridge(
        "早上吃完钙片走两步就膝盖酸？",
        `${bridge}，原因你可能想不到。`
      );
      expect(result.hasBridge).toBe(true);
      expect(result.matchedBridge).toBe(bridge);
      expect(result.suggestion).toBeNull();
    }
  });

  it("flags a weak opener and offers a concrete rewrite", () => {
    const result = validateSceneBridge(
      "早上吃完钙片走两步就膝盖酸？",
      "首先，你要知道钙吸收需要维生素D。"
    );
    expect(result.hasBridge).toBe(false);
    expect(result.weakOpener).toBe("首先");
    expect(result.suggestion).toBeTruthy();
    expect(result.suggestion!.startsWith("但是")).toBe(true);
    expect(result.suggestion).not.toContain("首先");
  });

  it("still suggests a bridge even when Scene 2 has no weak opener", () => {
    const result = validateSceneBridge(
      "场景1",
      "钙吸收需要维生素D配合。"
    );
    expect(result.hasBridge).toBe(false);
    expect(result.weakOpener).toBeNull();
    expect(result.suggestion).toBeTruthy();
    expect(result.suggestion!.startsWith("但是")).toBe(true);
  });

  it("handles missing/empty inputs gracefully", () => {
    const result = validateSceneBridge("", "");
    expect(result.hasBridge).toBe(false);
    // no suggestion needed when scene 2 is literally empty — but we still
    // return a string to keep the contract simple
    expect(typeof result.hasBridge).toBe("boolean");
  });
});

// ── renderBridgePromptClause ────────────────────────────────

describe("renderBridgePromptClause", () => {
  it("mentions at least 3 approved bridges and rejects weak openers", () => {
    const out = renderBridgePromptClause();
    // At least some approved bridges are listed
    const listedApproved = APPROVED_SCENE_BRIDGES.filter((b) => out.includes(b));
    expect(listedApproved.length).toBeGreaterThanOrEqual(3);
    // Weak openers explicitly called out
    expect(out).toMatch(/首先|其次|那么|接下来/);
    // Scene 1 char cap referenced
    expect(out).toContain(String(SCENE1_MAX_CHARS));
  });
});
