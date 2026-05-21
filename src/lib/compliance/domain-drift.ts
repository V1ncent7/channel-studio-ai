/**
 * Domain drift scanner — detects when a generated plan contains vocabulary
 * that visibly belongs to a DIFFERENT domain than the one it was generated
 * for. This is the test-time backstop for the "retirement-life video ends
 * up talking about 分格药盒 / 老人机" class of regression — the LLM was
 * trained on senior-life-adjacent language and will leak it when no other
 * signal holds it back.
 *
 * The scanner is strictly additive. It does NOT rewrite or block — it
 * emits warnings on draft.domainDrift so the UI can highlight and so that
 * downstream tests can assert "no drift" invariants.
 */

import type {DomainProfile} from "../../domains/types";
import type {VideoPlan} from "../../types";

export type DomainDriftReport = {
  /** The domain the plan was supposed to honour. */
  domainId: string;
  /** Raw hit count across every scanned field. 0 == clean. */
  totalHits: number;
  /** Per-warning breakdown — each entry is one foreign term + the scene
   *  id where it was found. Useful for audit log + UI highlighting. */
  warnings: Array<{
    term: string;
    sceneId: string;
    field: "voiceover" | "imagePrompt" | "title" | "planHook" | "planTitle" | "cta";
    /** The domain that the foreign term best matches (nearest neighbour
     *  by seed-keyword inclusion). "unknown" when no domain owns it. */
    owningDomainId: string;
  }>;
  /** Convenience: `warnings.length === 0` — safe to auto-ship. */
  passed: boolean;
};

/**
 * Build a set of "foreign terms" — every term in every OTHER domain's
 * seedKeywords / objectAnchors / forbidden visuals that isn't also in the
 * active domain's own vocabulary. Keywords shared across domains (e.g.
 * "老人") are excluded so we don't over-flag legitimate usage.
 */
const buildForeignTermMap = (
  activeDomain: DomainProfile,
  allDomains: ReadonlyArray<DomainProfile>
): Map<string, string> => {
  // Build every domain's own vocabulary upfront so we can detect shared
  // terms (terms that appear in 2+ domains) and exclude them — they are
  // ambient elder-audience vocabulary, not drift.
  const termToDomains = new Map<string, Set<string>>();
  const addTerm = (term: string, domainId: string): void => {
    if (!term || term.length < 2) return;
    let set = termToDomains.get(term);
    if (!set) {
      set = new Set();
      termToDomains.set(term, set);
    }
    set.add(domainId);
  };

  // Only the curated, explicit lexicon counts — labels/descriptions are
  // too noisy (they contain shared pronouns / fillers that would trigger
  // drift false positives across every domain).
  for (const d of allDomains) {
    for (const t of d.topicTemplates) {
      for (const kw of t.seedKeywords) addTerm(kw, d.id);
    }
    for (const kw of d.hookDictionary.objectAnchors) addTerm(kw, d.id);
    for (const kw of d.hookDictionary.dailyLifeTerms) addTerm(kw, d.id);
    for (const tag of d.tagPalette) addTerm(tag.replace(/^#/, ""), d.id);
    for (const preset of d.contentPresets) {
      for (const topic of preset.recommendedTopics) addTerm(topic, d.id);
    }
  }

  const foreignTerms = new Map<string, string>();
  for (const [term, owners] of termToDomains) {
    // Only flag as foreign when exactly one domain owns the term AND it's
    // not the active domain. Shared terms (owned by 2+ domains) are
    // ambient and too lossy to flag.
    if (owners.size !== 1) continue;
    const owner = [...owners][0];
    if (owner === activeDomain.id) continue;
    foreignTerms.set(term, owner);
  }

  // The active domain's OWN forbidden visuals are always drift signals
  // (the domain explicitly said "never include this").
  for (const forbidden of activeDomain.assetStylePack.forbiddenVisuals) {
    if (forbidden.length >= 2) {
      foreignTerms.set(forbidden, "self-forbidden");
    }
  }

  return foreignTerms;
};

/**
 * Scan the plan for domain drift. Checks the literal text of every scene
 * voiceover, every imagePrompt, the plan title and hook, against foreign
 * terms. Returns a warnings report.
 */
export const scanDomainDrift = (
  plan: VideoPlan,
  activeDomain: DomainProfile,
  allDomains: ReadonlyArray<DomainProfile>
): DomainDriftReport => {
  const foreign = buildForeignTermMap(activeDomain, allDomains);
  const warnings: DomainDriftReport["warnings"] = [];

  const scanField = (
    text: string,
    sceneId: string,
    field: DomainDriftReport["warnings"][number]["field"]
  ): void => {
    if (!text) return;
    const seen = new Set<string>();
    for (const [term, owner] of foreign) {
      if (seen.has(term)) continue;
      if (text.includes(term)) {
        seen.add(term);
        warnings.push({term, sceneId, field, owningDomainId: owner});
      }
    }
  };

  scanField(plan.title, "plan", "planTitle");
  scanField(plan.hook ?? "", "plan", "planHook");

  const lastSceneIdx = plan.scenes.length - 1;
  plan.scenes.forEach((scene, idx) => {
    scanField(scene.title ?? "", scene.id, "title");
    scanField(scene.voiceover ?? "", scene.id, idx === lastSceneIdx ? "cta" : "voiceover");
    scanField(scene.imagePrompt ?? "", scene.id, "imagePrompt");
  });

  return {
    domainId: activeDomain.id,
    totalHits: warnings.length,
    warnings,
    passed: warnings.length === 0
  };
};
