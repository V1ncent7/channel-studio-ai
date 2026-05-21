/**
 * CTA Strategy Registry (Share-Value Agent)
 *
 * Why this module exists
 * ----------------------
 * Phase 1 attribution over 11 recent videos (data_analysis/phase1/report.md)
 * showed a catastrophic social-lever failure — 0.8% share rate, all CTAs
 * interchangeable templates ("快收藏转发给家人", "觉得有用就收藏转发" …).
 *
 * Audience framing (critical)
 * ---------------------------
 * The channel's viewer cohort is TWO-SIDED:
 *   - elderly viewers themselves (50-75+, often the content's subject)
 *   - middle-aged children of elderly parents
 *
 * A CTA framed purely as "发给爸妈" implicitly treats the viewer as the
 * CHILD and is tone-deaf when an elderly viewer is watching. Equally,
 * "咱们自己照顾好自己" alienates the adult-child cohort. Each strategy
 * below declares a target `audience` so the picker and the Prompt
 * clause can tune the addressee appropriately.
 *
 * Observability records the chosen strategy ID on each generated scene
 * so we can correlate strategy → share-rate → audience over time.
 */

// ── CTA Strategies ───────────────────────────────────────────────

/**
 * `audience` dimension:
 *   - "self"   → elderly viewer acts on the content themselves; addressee is 咱/自己
 *   - "peer"   → elderly viewer forwards to their own peer circle (老伙计/老姐妹)
 *   - "child"  → adult-child viewer forwards to their elderly parents
 *   - "any"    → works for all three addressees; Prompt leaves the choice open
 */
export type CtaAudience = "self" | "peer" | "child" | "any";

export const CTA_STRATEGIES = {
  // ── Self-directed (elderly viewer IS the subject and will act) ──
  self_empowerment_v1: {
    id: "self_empowerment_v1",
    label: "自己动手照顾自己",
    audience: "self" as CtaAudience,
    psychology: "咱自己记住几条就够用，不用麻烦谁",
    template: "[记下这几点]+[下次自己就能用]+[不用麻烦别人]",
    example:
      "这三点记下来，下次买菜自己就能挑明白，不用再问儿女",
    bad_examples: [
      "觉得有用就收藏转发",
      "有空照着做",
      "转发给有需要的人",
      "发给爸妈"
    ]
  },
  peer_sharing_v1: {
    id: "peer_sharing_v1",
    label: "老伙计互助",
    audience: "peer" as CtaAudience,
    psychology: "咱们老伙计老姐妹一起避坑",
    template: "[告诉老伙计/老姐妹群]+[大家都少遭罪]",
    example:
      "记得告诉你那些老伙计，打打麻将时聊一句，大家都少遭罪",
    bad_examples: [
      "转发给有需要的人",
      "觉得有用就收藏转发",
      "分享给家人"
    ]
  },
  // ── Child-directed (adult child acts on elderly parents' behalf) ──
  family_protection_v1: {
    id: "family_protection_v1",
    label: "家人保护型",
    audience: "child" as CtaAudience,
    psychology: "避免家人受伤害的使命感",
    template: "[具体家人角色]+[具体场景]+[不做会如何]",
    example:
      "记得发给爸妈，下次他们买菜前先看这条，别再买错了",
    bad_examples: [
      "觉得有用就收藏转发",
      "有空照着做",
      "转发给有需要的人",
      "转发给有需要的"
    ]
  },
  parenting_elderly_v1: {
    id: "parenting_elderly_v1",
    label: "反向照顾父母",
    audience: "child" as CtaAudience,
    psychology: "子女自我定位为长辈健康的把关人",
    template: "[发给父母]+[把关场景]+[让他们放心]",
    example:
      "发给爸妈，让他们吃药前对照一下，我们才放心",
    bad_examples: [
      "转发给有需要的人",
      "快收藏转发给家人",
      "收藏起来慢慢看"
    ]
  },
  // ── Audience-flexible (elder or child both natural) ──
  regret_avoidance_v1: {
    id: "regret_avoidance_v1",
    label: "遗憾规避",
    audience: "any" as CtaAudience,
    psychology: "不做 = 将来后悔",
    template: "[越早知道越好]+[自己记下或转给合适的人]+[等到...才...就晚了]",
    example:
      "越早知道越好，自己记下也转给家里的长辈，等真出事了再重视就晚了",
    bad_examples: [
      "转发学起来",
      "觉得有用就收藏转发",
      "希望能帮到大家"
    ]
  },
  insider_secret_v1: {
    id: "insider_secret_v1",
    label: "圈内揭秘型",
    audience: "any" as CtaAudience,
    psychology: "拥有小圈子才知道的信息",
    template: "[医生/药师/老师傅]+[不会告诉你]+[自己记住或转给合适的家人]",
    example:
      "药师不会主动告诉你，自己记一下，家里吃药的长辈也让他们看看",
    bad_examples: [
      "希望对大家有帮助",
      "觉得有用就收藏转发",
      "转发给有需要的朋友"
    ]
  },
  shared_experience_v1: {
    id: "shared_experience_v1",
    label: "踩坑共同体",
    audience: "any" as CtaAudience,
    psychology: "我也踩过这个坑，别再重蹈覆辙",
    template: "[自己/家人/老朋友也曾踩过]+[听我一次避开]",
    example:
      "我以前也这么做，后来才知道错了，你要是也这样记得改，家里长辈也顺便提醒一下",
    bad_examples: [
      "转发给有需要的人",
      "收藏起来",
      "有空照着做"
    ]
  },
  // ── Gentle nudge (softened from "爸妈不听劝" — no scolding of elderly) ──
  permission_to_intervene_v1: {
    id: "permission_to_intervene_v1",
    label: "温柔提醒",
    audience: "any" as CtaAudience,
    psychology: "借视频把话说明白，不用谁开口伤和气",
    template: "[家里有常...的人]+[发这条让大家都看看]+[自己对着做就明白]",
    example:
      "家里有常吃钙片的，把这条发群里，大家都对着看一遍，省得反复提醒",
    bad_examples: [
      "觉得有用就收藏转发",
      "转发给有需要的人",
      "关注我学更多养生知识",
      "爸妈不听劝",
      "自己不用再当坏人"
    ]
  }
} as const;

export type CtaStrategyId = keyof typeof CTA_STRATEGIES;

/**
 * Universal anti-pattern fragments — ALWAYS banned regardless of strategy.
 *
 * The LLM learned to evade strategy-specific `bad_examples` by rephrasing
 * (e.g. "觉得有用的话先收藏好，再转发给家里的亲戚朋友" — semantically identical
 * to "觉得有用就收藏转发" but dodging the exact string). These shorter
 * fragments catch ANY rephrase that still lands in the generic CTA trap.
 *
 * Unlike per-strategy `bad_examples` (which are only banned when THAT
 * strategy is active — e.g. "发给爸妈" is good for child-audience but bad
 * for self-audience), these phrases are never acceptable in any CTA.
 */
export const UNIVERSAL_BANNED_FRAGMENTS: ReadonlyArray<string> = [
  "觉得有用",         // "觉得有用就" / "觉得有用的话" / "觉得有用记得"
  "先收藏好",
  "收藏起来",
  "再转发给",
  "希望能帮到",
  "希望对大家",
  "希望对你有帮助",
  "有空就看",
  "照着做就行",
  "大家一起",
  "关注我学更多"
];

/** Flattened list of all banned phrases across every CTA strategy. */
export const ALL_BANNED_CTA_PHRASES: ReadonlyArray<string> = Array.from(
  new Set([
    ...UNIVERSAL_BANNED_FRAGMENTS,
    ...Object.values(CTA_STRATEGIES).flatMap((s) => s.bad_examples as ReadonlyArray<string>)
  ])
);

// ── Comment-Hook Strategies ──────────────────────────────────────

export const COMMENT_HOOK_STRATEGIES = {
  family_poll_v1: {
    id: "family_poll_v1",
    label: "家人状况投票",
    template: "[询问观众家里具体家人的状况]+[让家人对号入座]",
    example: "你家老人现在走路膝盖还好吗？评论区聊聊，下期重点讲"
  },
  regret_share_v1: {
    id: "regret_share_v1",
    label: "踩坑经验交换",
    template: "[你踩过哪些坑]+[互相避雷]",
    example: "你家老人以前吃钙片踩过哪些坑？评论区分享一下"
  },
  scenario_choice_v1: {
    id: "scenario_choice_v1",
    label: "场景二选一",
    template: "[A场景 vs B场景]+[你家更像哪个]",
    example: "你家老人更爱喝温水还是凉白开？评论区聊聊"
  }
} as const;

export type CommentHookStrategyId = keyof typeof COMMENT_HOOK_STRATEGIES;

// ── Deterministic strategy selection ─────────────────────────────

/**
 * Lowercase-keyword hit tests are deterministic — same topic + preset +
 * hook → same strategy. Observability can persist the chosen ID without
 * any nondeterministic fallout from LLM output.
 */
const hitsAny = (text: string, needles: ReadonlyArray<string>): boolean => {
  const t = text.toLowerCase();
  return needles.some((n) => t.includes(n.toLowerCase()));
};

export const pickCtaStrategy = (
  topic: string,
  contentPreset: string,
  commentHook: string | undefined
): CtaStrategyId => {
  const bag = `${topic} ${contentPreset} ${commentHook ?? ""}`;

  // Industry-insider topics → 圈内揭秘 (药店店员/体检/保健品 etc.)
  if (
    hitsAny(bag, [
      "industry_insider",
      "揭秘",
      "药店",
      "保健品",
      "体检",
      "内幕",
      "真相",
      "不会告诉",
      "行业"
    ])
  ) {
    return "insider_secret_v1";
  }

  // Chronic-disease / medicine-safety → 反向照顾父母 (子女把关用药).
  // NOTE: 这类话题天然涉及长辈用药风险，child-audience 视角最自然；老人自己看
  //       也能把信息转发到自己的儿女群。
  if (
    hitsAny(bag, [
      "chronic_disease",
      "吃药",
      "用药",
      "高血压",
      "糖尿病",
      "慢病",
      "血糖",
      "血压",
      "骨质疏松"
    ])
  ) {
    return "parenting_elderly_v1";
  }

  // Fall/safety/prevention → 遗憾规避 (audience="any" 自己或家人都适用)
  if (
    hitsAny(bag, [
      "safety_daily_living",
      "防跌",
      "跌倒",
      "摔倒",
      "中风",
      "猝死",
      "危险",
      "预防",
      "痴呆"
    ])
  ) {
    return "regret_avoidance_v1";
  }

  // Peer-group cue comes BEFORE self-care because "广场舞前做5个拉伸"
  // contains both "广场舞" (peer) and "拉伸" (self-care); peer is more
  // specific and encodes a richer social context.
  if (
    hitsAny(bag, [
      "老伙计",
      "老姐妹",
      "广场舞",
      "麻将",
      "太极队",
      "老朋友",
      "老邻居"
    ])
  ) {
    return "peer_sharing_v1";
  }

  // Self-care / 养生 / 记忆 / 睡眠 / 情绪 → 自己动手 (elderly viewer acts solo)
  if (
    hitsAny(bag, [
      "mental_wellness",
      "养生",
      "养肝",
      "养胃",
      "养脾",
      "睡眠",
      "情绪",
      "解压",
      "记忆",
      "脑力",
      "健身",
      "锻炼",
      "散步",
      "气功",
      "太极",
      "瑜伽",
      "拉伸"
    ])
  ) {
    return "self_empowerment_v1";
  }

  // Habit-change / 不听劝 / 改不掉 → 温柔提醒 (softened, no blame)
  if (hitsAny(bag, ["不听劝", "劝不动", "改不掉", "习惯", "爱喝", "爱吃"])) {
    return "permission_to_intervene_v1";
  }

  // Food-warning / 别乱吃 / 买菜 → 家人保护型 (下次买菜前先看).
  // Child-audience framing because the content is usually a parent-facing
  // diet warning; elderly viewers who see it tend to forward upward anyway.
  if (
    hitsAny(bag, [
      "买菜",
      "伤肾",
      "伤胃",
      "伤肝",
      "别乱吃",
      "别买",
      "食物",
      "饮食",
      "food_therapy"
    ])
  ) {
    return "family_protection_v1";
  }

  // Default: 踩坑共同体 (audience="any") — safest all-purpose share frame
  return "shared_experience_v1";
};

export const pickCommentHookStrategy = (topic: string): CommentHookStrategyId => {
  const t = topic.toLowerCase();
  // "哪些坑"/"别再" kinds of content → regret-share
  if (hitsAny(t, ["误区", "坑", "别乱", "错", "误会"])) {
    return "regret_share_v1";
  }
  // "A vs B" / dichotomy-friendly content
  if (hitsAny(t, ["还是", "选", "哪个", "哪种", "对比"])) {
    return "scenario_choice_v1";
  }
  // Default: family-poll (works for nearly everything on this channel)
  return "family_poll_v1";
};

// ── Prompt clause builders ───────────────────────────────────────

/**
 * Returns a Prompt fragment that steers the LLM toward a CTA following
 * the chosen strategy. Explicitly bans the known-weak phrases so the
 * model cannot fall back to templated CTAs.
 */
/** Internal shape used by renderCtaPromptClause to abstract over legacy
 *  CTA_STRATEGIES entries and domain-profile CtaStrategySpec. */
type CtaRenderSpec = {
  id: string;
  label: string;
  audience: CtaAudience;
  psychology: string;
  template: string;
  example: string;
  badExamples: ReadonlyArray<string>;
};

const resolveCtaRenderSpec = (
  strategyId: string,
  domain: import("../domains/types").DomainProfile
): CtaRenderSpec | undefined => {
  // Prefer the domain's own CTA palette FIRST — the legacy CTA_STRATEGIES
  // enum is senior-life-biased and will otherwise capture IDs that happen
  // to collide with its keys (a regression seen when legacy strategies
  // leaked into retirement-life videos).
  const domainSpec = domain.ctaPalette.strategies.find((s) => s.id === strategyId);
  if (domainSpec) {
    return {
      id: domainSpec.id,
      label: domainSpec.label,
      // Domain CTA specs address cohort ids, not the legacy self/peer/child
      // trichotomy. Default to "any" so the generic addressee guidance applies.
      audience: "any" as CtaAudience,
      psychology: domainSpec.psychology,
      template: domainSpec.template,
      example: domainSpec.example,
      badExamples: domainSpec.badExamples
    };
  }
  const legacy = (CTA_STRATEGIES as Record<string, (typeof CTA_STRATEGIES)[keyof typeof CTA_STRATEGIES]>)[strategyId];
  if (legacy) {
    return {
      id: legacy.id,
      label: legacy.label,
      audience: legacy.audience,
      psychology: legacy.psychology,
      template: legacy.template,
      example: legacy.example,
      badExamples: legacy.bad_examples as ReadonlyArray<string>
    };
  }
  return undefined;
};

export const renderCtaPromptClause = (
  strategyId: string,
  topic: string,
  domain: import("../domains/types").DomainProfile
): string => {
  const s = resolveCtaRenderSpec(strategyId, domain);
  if (!s) {
    throw new Error(
      `[cta-strategies] Unknown CTA strategy id "${strategyId}" ` +
        `(not in domain "${domain.id}" palette or legacy enum).`
    );
  }
  const bannedList = s.badExamples.map((p) => `"${p}"`).join("、");

  // Audience-aware addressee guidance. CRITICAL: the channel targets BOTH
  // elderly viewers themselves AND their adult children. A CTA that assumes
  // the viewer is the child ("发给爸妈") alienates elderly viewers who are
  // the content's actual subject. Each strategy declares its intended
  // audience so this clause tailors accordingly.
  const addresseeLine = (() => {
    switch (s.audience) {
      case "self":
        return "    - Address the VIEWER as the one who will act (咱/自己/记下来). Do NOT say \"发给爸妈\" or \"转给家人\" — the viewer IS the elderly person here.";
      case "peer":
        return "    - Address the viewer's PEER circle (老伙计/老姐妹/打麻将的老朋友/广场舞队). Do NOT use \"爸妈\"/\"儿女\" framing.";
      case "child":
        return "    - Address an adult-child viewer forwarding upward. Use specific parental role (爸妈/家里长辈/家里吃药的人) — NOT generic \"家人\"/\"有需要的人\".";
      case "any":
      default:
        return "    - Pick ONE natural addressee: either the viewer themselves (咱/自己) OR a specific family role (家里长辈/家里吃药的人) OR peer circle (老伙计/老姐妹). Do NOT force \"发给爸妈\" if the topic reads as self-care — pick what fits the topic voice.";
    }
  })();

  return [
    `CTA STRATEGY — ${s.label} (id="${s.id}", audience="${s.audience}"):`,
    `  Psychology: ${s.psychology}`,
    `  Template:   ${s.template}`,
    `  Reference example: ${s.example}`,
    `  Topic to adapt to: ${topic}`,
    "  REQUIREMENTS:",
    addresseeLine,
    "    - Mention a concrete scenario (买菜前/吃药前/出门前/睡前/起床后) so the CTA lands in a specific moment, not in the abstract.",
    "    - Imply a downside of NOT acting (买错/吃错/摔了/白遭罪/等真出事就晚了) — the share or action must feel protective, not optional.",
    `    - BANNED generic phrases (do NOT use any of these verbatim or near-verbatim): ${bannedList}.`,
    "    - Keep the CTA under 30 Chinese characters, warm and conversational. No hype words (\"超实用\"/\"绝对有效\"/\"赶紧\"×3)."
  ].join("\n");
};

export const renderCommentHookPromptClause = (
  strategyId: CommentHookStrategyId,
  topic: string
): string => {
  const s = COMMENT_HOOK_STRATEGIES[strategyId];
  return [
    `COMMENT HOOK STRATEGY — ${s.label} (id="${s.id}"):`,
    `  Template: ${s.template}`,
    `  Reference example: ${s.example}`,
    `  Topic to adapt to: ${topic}`,
    "  REQUIREMENTS:",
    "    - Ask about VIEWER'S FAMILY situation, not the viewer in the abstract.",
    "    - Keep it under 25 Chinese characters.",
    "    - Make it easy to answer in one short comment (投票式 / 二选一 / 踩坑分享)."
  ].join("\n");
};

// ── Post-generation validator ────────────────────────────────────

export type CtaValidationResult = {
  passed: boolean;
  strategyId: CtaStrategyId;
  detectedBanned: string[];
};

/**
 * Returns `passed: false` if the generated CTA contains a universally-banned
 * fragment OR a strategy-specific anti-example of the active strategy.
 *
 * Strategy-aware by design: "发给爸妈" is a good phrase for
 * `family_protection_v1` but a bad phrase for `self_empowerment_v1`. The
 * validator only checks the anti-examples that apply to the strategy that
 * actually generated the CTA. Callers should trigger one rewrite retry
 * when this returns false.
 */
export const validateCtaAgainstBannedPhrases = (
  cta: string,
  strategyId: string,
  domain: import("../domains/types").DomainProfile
): CtaValidationResult => {
  // Prefer the domain palette's bad_examples first; fall through to legacy
  // enum only when the strategy id is legacy-shaped (pre-Channel-Studio).
  const domainBanned = domain.ctaPalette.strategies.find((s) => s.id === strategyId)?.badExamples;
  const legacy = (CTA_STRATEGIES as Record<string, (typeof CTA_STRATEGIES)[keyof typeof CTA_STRATEGIES]>)[strategyId];
  const legacyBanned = legacy ? (legacy.bad_examples as ReadonlyArray<string>) : undefined;

  const applicable = [
    ...UNIVERSAL_BANNED_FRAGMENTS,
    ...(domainBanned ?? legacyBanned ?? [])
  ];
  const detected = applicable.filter((p) => cta.includes(p));
  return {
    passed: detected.length === 0,
    strategyId: strategyId as CtaStrategyId,
    detectedBanned: detected
  };
};

// ── Domain-aware CTA selection ──────────────────────────────────
//
// These wrappers honour a DomainProfile's CtaPalette. When the picked
// legacy strategy is not present in the domain's palette, we fall back
// to the palette's default strategy id.

/**
 * Pick a CTA strategy biased by the active domain. Uses the legacy
 * keyword heuristics as a first pass, then constrains the result to the
 * domain's declared palette.
 */
export const pickCtaStrategyForDomain = (
  topic: string,
  contentPreset: string,
  commentHook: string | undefined,
  domain: import("../domains/types").DomainProfile
): string => {
  const legacyPicked = pickCtaStrategy(topic, contentPreset, commentHook);
  const paletteIds = new Set(domain.ctaPalette.strategies.map((s) => s.id));
  if (paletteIds.has(legacyPicked)) {
    return legacyPicked;
  }
  return domain.ctaPalette.defaultStrategyId;
};

/**
 * Domain-agnostic CTA validator. Takes an explicit strategy spec rather
 * than looking it up in the built-in CTA_STRATEGIES enum, so new domains
 * can validate against their own strategy palette.
 */
export const validateCtaAgainstPalette = (
  cta: string,
  strategyId: string,
  domain: import("../domains/types").DomainProfile
): {passed: boolean; strategyId: string; detectedBanned: string[]} => {
  const strategy = domain.ctaPalette.strategies.find((s) => s.id === strategyId);
  const applicable = [
    ...UNIVERSAL_BANNED_FRAGMENTS,
    ...(strategy?.badExamples ?? [])
  ];
  const detected = applicable.filter((p) => cta.includes(p));
  return {
    passed: detected.length === 0,
    strategyId,
    detectedBanned: detected
  };
};
