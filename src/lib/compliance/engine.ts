/**
 * Channel Studio — Compliance engine
 * ==================================
 *
 * Generic per-domain compliance runner. Given a ComplianceProfile and
 * a piece of text (or a whole VideoPlan), returns structured flags +
 * a sanitized version where `soften` rules have been applied.
 *
 * Why this is a separate module
 * -----------------------------
 * The legacy codebase had compliance knowledge scattered across a
 * domain-specific `health-content-compliance.ts` file and inline checks
 * in various generators. As Channel Studio grows to 5+ verticals (each
 * with its own platform rules — WeChat 医疗 / 金融 / 教育培训 etc.), we
 * need a single engine parameterised by a ComplianceProfile instead of
 * per-domain branching.
 *
 * Severity contract
 * -----------------
 *   block  → hard fail. Caller MUST rewrite before publish.
 *   soften → substituted in-place; caller SHOULD log the change for
 *            human review but can publish.
 *   warn   → returned as a flag but no text modification; caller
 *            decides whether to gate.
 *
 * This file is domain-agnostic. All vertical-specific word lists live
 * in src/domains/<id>/compliance-profile.ts.
 */

import type {ComplianceProfile, ComplianceSeverity} from "../../domains/types";
import type {VideoPlan, VideoScene} from "../../types";

export type ComplianceFieldKind =
  | "title"
  | "subtitle"
  | "hook"
  | "callToAction"
  | "commentHookQuestion"
  | "scene.title"
  | "scene.summary"
  | "scene.voiceover"
  | "scene.imagePrompt"
  | "scene.bullet"
  | "tag"
  | "free-text";

export type ComplianceFlag = {
  field: ComplianceFieldKind;
  /** Dot/bracket path to the flagged field, e.g. "scenes[2].voiceover". */
  fieldPath: string;
  ruleId: string;
  severity: ComplianceSeverity;
  matchedText: string;
  reason: string;
  suggestion?: string;
};

export type SanitizeTextResult = {
  original: string;
  cleaned: string;
  flags: ComplianceFlag[];
};

export type ComplianceReport = {
  domainProfileId: string;
  profileId: string;
  flags: ComplianceFlag[];
  blockingCount: number;
  softenCount: number;
  warnCount: number;
  /** True iff no block-severity flags. A report with only soften/warn
   *  passes — the soften rules have already rewritten the text. */
  passed: boolean;
  /** Map of fieldPath → rewritten text. Empty when no soften rules fired. */
  rewrites: Record<string, string>;
};

type CompiledRule = {
  id: string;
  regex: RegExp;
  severity: ComplianceSeverity;
  reason: string;
  replacement?: string;
};

const compileProfile = (profile: ComplianceProfile): CompiledRule[] => {
  return profile.rules.map((rule) => ({
    id: rule.id,
    regex: new RegExp(rule.pattern, rule.patternFlags ?? "g"),
    severity: rule.severity,
    reason: rule.reason,
    replacement: rule.replacement
  }));
};

const PROFILE_CACHE = new WeakMap<ComplianceProfile, CompiledRule[]>();

const getCompiledRules = (profile: ComplianceProfile): CompiledRule[] => {
  const cached = PROFILE_CACHE.get(profile);
  if (cached) return cached;
  const compiled = compileProfile(profile);
  PROFILE_CACHE.set(profile, compiled);
  return compiled;
};

/**
 * Scan a single string against a ComplianceProfile. Returns the
 * sanitized version (soften rules applied) plus structured flags for
 * every hit. Does not throw on block-severity matches — callers decide
 * what to do with them.
 */
export const sanitizeText = (
  text: string,
  profile: ComplianceProfile,
  field: ComplianceFieldKind = "free-text",
  fieldPath: string = field
): SanitizeTextResult => {
  if (!text || text.length === 0) {
    return {original: text, cleaned: text, flags: []};
  }

  const rules = getCompiledRules(profile);
  const flags: ComplianceFlag[] = [];
  let cleaned = text;

  for (const rule of rules) {
    rule.regex.lastIndex = 0;
    const matches: RegExpExecArray[] = [];
    let m: RegExpExecArray | null;
    while ((m = rule.regex.exec(text)) !== null) {
      matches.push(m);
      if (!rule.regex.global) break;
    }
    if (matches.length === 0) continue;

    for (const match of matches) {
      flags.push({
        field,
        fieldPath,
        ruleId: rule.id,
        severity: rule.severity,
        matchedText: match[0],
        reason: rule.reason,
        suggestion: rule.replacement
      });
    }

    if (rule.severity === "soften" && rule.replacement !== undefined) {
      const globalRegex = new RegExp(rule.regex.source, "g");
      cleaned = cleaned.replace(globalRegex, rule.replacement);
    }
  }

  return {original: text, cleaned, flags};
};

const sanitizeField = (
  text: string | undefined,
  profile: ComplianceProfile,
  field: ComplianceFieldKind,
  fieldPath: string,
  flagsOut: ComplianceFlag[],
  rewritesOut: Record<string, string>
): string | undefined => {
  if (text === undefined || text === null || text.length === 0) return text;
  const {cleaned, flags} = sanitizeText(text, profile, field, fieldPath);
  if (flags.length > 0) {
    flagsOut.push(...flags);
  }
  if (cleaned !== text) {
    rewritesOut[fieldPath] = cleaned;
  }
  return cleaned;
};

/**
 * Scan every user-visible text field in a VideoPlan. Returns a report
 * summarising flags and the rewrites the soften rules would apply.
 * Callers decide whether to apply the rewrites in-place or surface them
 * for human review (UI audit drawer).
 */
export const validatePlan = (
  plan: VideoPlan,
  profile: ComplianceProfile,
  domainProfileId: string = "unknown"
): ComplianceReport => {
  const flags: ComplianceFlag[] = [];
  const rewrites: Record<string, string> = {};

  sanitizeField(plan.title, profile, "title", "title", flags, rewrites);
  sanitizeField(plan.subtitle, profile, "subtitle", "subtitle", flags, rewrites);
  sanitizeField(plan.hook, profile, "hook", "hook", flags, rewrites);
  sanitizeField(
    plan.callToAction,
    profile,
    "callToAction",
    "callToAction",
    flags,
    rewrites
  );
  sanitizeField(
    plan.commentHookQuestion,
    profile,
    "commentHookQuestion",
    "commentHookQuestion",
    flags,
    rewrites
  );

  plan.scenes.forEach((scene: VideoScene, index: number) => {
    const prefix = `scenes[${index}]`;
    sanitizeField(scene.title, profile, "scene.title", `${prefix}.title`, flags, rewrites);
    sanitizeField(
      scene.summary,
      profile,
      "scene.summary",
      `${prefix}.summary`,
      flags,
      rewrites
    );
    sanitizeField(
      scene.voiceover,
      profile,
      "scene.voiceover",
      `${prefix}.voiceover`,
      flags,
      rewrites
    );
    sanitizeField(
      scene.imagePrompt,
      profile,
      "scene.imagePrompt",
      `${prefix}.imagePrompt`,
      flags,
      rewrites
    );
    scene.bullets?.forEach((bullet, bi) => {
      sanitizeField(
        bullet,
        profile,
        "scene.bullet",
        `${prefix}.bullets[${bi}]`,
        flags,
        rewrites
      );
    });
  });

  const blockingCount = flags.filter((f) => f.severity === "block").length;
  const softenCount = flags.filter((f) => f.severity === "soften").length;
  const warnCount = flags.filter((f) => f.severity === "warn").length;

  return {
    domainProfileId,
    profileId: profile.id,
    flags,
    blockingCount,
    softenCount,
    warnCount,
    passed: blockingCount === 0,
    rewrites
  };
};

/**
 * Apply the soften rewrites from a ComplianceReport back into a plan.
 * Returns a shallow-new VideoPlan — does not mutate the input.
 */
export const applyRewrites = (
  plan: VideoPlan,
  report: ComplianceReport
): VideoPlan => {
  if (Object.keys(report.rewrites).length === 0) return plan;

  const next: VideoPlan = {
    ...plan,
    scenes: plan.scenes.map((s) => ({...s, bullets: [...s.bullets]}))
  };

  for (const [path, newText] of Object.entries(report.rewrites)) {
    applyPath(next, path, newText);
  }

  return next;
};

const applyPath = (plan: VideoPlan, path: string, newText: string): void => {
  // Supported paths: title | subtitle | hook | callToAction | commentHookQuestion |
  // scenes[i].<field> | scenes[i].bullets[j]
  if (path === "title") {
    plan.title = newText;
    return;
  }
  if (path === "subtitle") {
    plan.subtitle = newText;
    return;
  }
  if (path === "hook") {
    plan.hook = newText;
    return;
  }
  if (path === "callToAction") {
    plan.callToAction = newText;
    return;
  }
  if (path === "commentHookQuestion") {
    plan.commentHookQuestion = newText;
    return;
  }
  const sceneMatch = path.match(/^scenes\[(\d+)\]\.(.+)$/);
  if (!sceneMatch) return;
  const sceneIndex = Number(sceneMatch[1]);
  const remainder = sceneMatch[2];
  const scene = plan.scenes[sceneIndex];
  if (!scene) return;

  const bulletMatch = remainder.match(/^bullets\[(\d+)\]$/);
  if (bulletMatch) {
    const bi = Number(bulletMatch[1]);
    if (scene.bullets[bi] !== undefined) {
      scene.bullets[bi] = newText;
    }
    return;
  }
  if (remainder === "title") scene.title = newText;
  else if (remainder === "summary") scene.summary = newText;
  else if (remainder === "voiceover") scene.voiceover = newText;
  else if (remainder === "imagePrompt") scene.imagePrompt = newText;
};
