/**
 * WeChat 视频号 — platform-level common compliance layer.
 *
 * These rules apply to EVERY domain on the WeChat platform. Before this
 * module existed, they were copy-pasted into each per-domain
 * compliance-profile file, so fixing a leaked rule meant touching 5
 * files AND one of them was forgotten half the time. The engine now
 * merges this layer with each domain's increment rules transparently.
 *
 * What belongs here:
 *   • Absolute-phrasing violations that Chinese marketing law (广告法)
 *     bans regardless of topic ("100%安全", "一定能治好", "绝对").
 *   • Medical treatment / disease-prevention claims that WeChat 医疗资质
 *     gating always flags ("治愈", "根治", "治病", "防癌", "抗癌",
 *     "降血压", "降血糖", "补肾").
 *   • Medical-identity framing ("神医", "偏方", "药方", "作为医生").
 *   • Presenter constraints every non-credentialed account must honour
 *     (no white coats, no hospital / clinic / lab backgrounds).
 *
 * What does NOT belong here:
 *   • Domain-specific rules (senior-life's 伤肝/伤肾 organ-damage variants;
 *     anti-scam's 傻子才信 / 手把手教你怎么骗; mobile-tutor's
 *     金融绝对承诺 / 躺着赚钱; retirement-life's 贬低老年群体).
 *   • Soften rewrites that only make sense in one vertical.
 *
 * Domains can override the softening for a platform rule by declaring a
 * rule with the SAME `id` — the engine dedupes by id, giving domain
 * precedence. Domains can add their own presenter constraints / tags on
 * top; platform ones are always appended.
 */

import type {ComplianceProfile, ComplianceRule} from "../../domains/types";

/**
 * Platform-wide block / soften rules. Ordered block-first so engine logs
 * hard fails before softening suggestions. Rule ids are namespaced with
 * `wechat.` so domain rules can override by using the same id.
 */
export const WECHAT_PLATFORM_COMPLIANCE_RULES: ReadonlyArray<ComplianceRule> = [
  // ── 绝对化承诺（广告法禁区，跨垂类通用） ──
  {
    id: "wechat.absolute-100-safe",
    pattern: "100%安全",
    severity: "block",
    reason: "绝对化承诺（广告法禁用）"
  },
  {
    id: "wechat.absolute-will-not-be-scammed",
    pattern: "绝对不会被骗",
    severity: "block",
    reason: "绝对化承诺"
  },
  {
    id: "wechat.absolute-must-cure",
    pattern: "一定能治好",
    severity: "block",
    reason: "治疗承诺 + 绝对化"
  },
  // ── 疾病治疗声称（医疗资质受限区） ──
  {
    id: "wechat.cure",
    pattern: "治愈",
    severity: "block",
    reason: "治疗承诺"
  },
  {
    id: "wechat.cure-root",
    pattern: "根治",
    severity: "block",
    reason: "治疗承诺"
  },
  {
    id: "wechat.cure-disease",
    pattern: "治病",
    severity: "block",
    reason: "治疗承诺"
  },
  // ── 强疾病词（健康科普资质受限） ──
  {
    id: "wechat.prevent-cancer",
    pattern: "防癌",
    severity: "block",
    reason: "疾病预防声称（需医疗资质）"
  },
  {
    id: "wechat.anti-cancer",
    pattern: "抗癌",
    severity: "block",
    reason: "疾病治疗声称"
  },
  {
    id: "wechat.lower-blood-pressure",
    pattern: "降血压",
    severity: "block",
    reason: "疾病治疗声称"
  },
  {
    id: "wechat.lower-blood-sugar",
    pattern: "降血糖",
    severity: "block",
    reason: "疾病治疗声称"
  },
  {
    id: "wechat.nourish-kidney",
    pattern: "补肾",
    severity: "block",
    reason: "医疗疗效声称"
  },
  // ── 医疗身份营造 ──
  {
    id: "wechat.miracle-doctor",
    pattern: "神医",
    severity: "block",
    reason: "营造医疗身份"
  },
  {
    id: "wechat.as-doctor",
    pattern: "作为医生",
    severity: "block",
    reason: "营造医疗身份"
  },
  {
    id: "wechat.secret-recipe",
    pattern: "偏方",
    severity: "block",
    reason: "具有治疗效果的偏方"
  },
  {
    id: "wechat.prescription",
    pattern: "药方",
    severity: "block",
    reason: "具有治疗效果的药方"
  }
];

/**
 * Soften map entries that apply platform-wide. Kept small — most
 * softening is vertical-specific ("排毒" reads differently in cooking
 * vs. medical). Platform softens only phrases whose repair is universal.
 */
export const WECHAT_PLATFORM_SOFTEN_MAP: Readonly<Record<string, string>> = {
  // Intentionally minimal — rules above are hard-blocks with no one-size
  // substitute. Domains that want to accept a softening (e.g. retirement
  // wants to soften "养肝" to "春天吃得舒坦") declare it locally.
};

/**
 * Presenter / visual constraints every WeChat non-credentialed account
 * must honour. Domains append their own on top.
 */
export const WECHAT_PLATFORM_PRESENTER_CONSTRAINTS: ReadonlyArray<string> = [
  "禁止白大褂、听诊器、医院走廊、药品特写",
  "禁止自称医生/药师/专家",
  "禁止在演播厅/诊所/实验室背景里出镜"
];

/**
 * Hashtags the platform's 医疗资质 审核 tends to flag across every
 * vertical — even in non-medical content they trigger elevated review.
 */
export const WECHAT_PLATFORM_TAG_BLACKLIST: ReadonlyArray<string> = [
  "#抗癌",
  "#防癌",
  "#补肾",
  "#降血压",
  "#降血糖",
  "#100%安全",
  "#一定管用",
  "#官方推荐"
];

/**
 * Merge a domain compliance profile with the WeChat platform layer.
 * Returns a NEW profile — never mutates the input. Dedupe strategy:
 *   • rules: domain wins on id collision (domain can override platform)
 *   • softenMap: domain wins on key collision
 *   • presenterConstraints / tagBlacklist: union with platform first, dedupe
 *
 * The merged profile carries the DOMAIN's id + label so existing
 * telemetry / test assertions on profile.id keep working.
 */
export const mergeWithWechatPlatform = (
  domainProfile: ComplianceProfile
): ComplianceProfile => {
  const platformRuleIds = new Set(
    WECHAT_PLATFORM_COMPLIANCE_RULES.map((r) => r.id)
  );
  const domainRuleIds = new Set(domainProfile.rules.map((r) => r.id));

  // Platform rules that the domain did NOT override; domain rules always
  // come through (they may have replacements / different severity).
  const platformRulesNotOverridden = WECHAT_PLATFORM_COMPLIANCE_RULES.filter(
    (r) => !domainRuleIds.has(r.id)
  );

  const rules: ComplianceRule[] = [
    ...platformRulesNotOverridden,
    ...domainProfile.rules
  ];

  const softenMap: Record<string, string> = {
    ...WECHAT_PLATFORM_SOFTEN_MAP,
    ...domainProfile.softenMap
  };

  const dedupe = <T>(items: ReadonlyArray<T>): T[] => {
    const seen = new Set<T>();
    const out: T[] = [];
    for (const item of items) {
      if (seen.has(item)) continue;
      seen.add(item);
      out.push(item);
    }
    return out;
  };

  const presenterConstraints = dedupe([
    ...WECHAT_PLATFORM_PRESENTER_CONSTRAINTS,
    ...domainProfile.presenterConstraints
  ]);

  const tagBlacklist = dedupe([
    ...WECHAT_PLATFORM_TAG_BLACKLIST,
    ...domainProfile.tagBlacklist
  ]);

  return {
    id: domainProfile.id,
    label: domainProfile.label,
    description: domainProfile.description,
    rules,
    softenMap,
    presenterConstraints,
    tagBlacklist,
    disclaimerRequired: domainProfile.disclaimerRequired,
    disclaimerText: domainProfile.disclaimerText
  };
};

/**
 * Introspection helper — used by tests to assert that every domain
 * compliance profile, once merged, enforces the platform rule ids.
 */
export const listPlatformRuleIds = (): string[] =>
  WECHAT_PLATFORM_COMPLIANCE_RULES.map((r) => r.id);
