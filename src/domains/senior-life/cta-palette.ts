import type {CtaPalette, CtaStrategySpec} from "../types";
import {CTA_STRATEGIES} from "../../lib/cta-strategies";

/**
 * Map legacy CTA strategies (audience: "self"|"peer"|"child"|"any") to
 * the generic CtaStrategySpec shape keyed on audienceCohortId. The
 * cohort ids reference SENIOR_LIFE_AUDIENCE_SIGNAL.primaryCohorts.
 */
const AUDIENCE_TO_COHORT: Record<string, string> = {
  self: "elderly-self",
  peer: "elderly-self",
  child: "adult-child-forwarder",
  any: "elderly-self"
};

const LEGACY_STRATEGIES = Object.values(CTA_STRATEGIES);

export const SENIOR_LIFE_CTA_STRATEGIES: CtaStrategySpec[] =
  LEGACY_STRATEGIES.map((s) => ({
    id: s.id,
    label: s.label,
    audienceCohortId: AUDIENCE_TO_COHORT[s.audience] ?? "elderly-self",
    psychology: s.psychology,
    template: s.template,
    example: s.example,
    badExamples: [...s.bad_examples]
  }));

export const SENIOR_LIFE_CTA_PALETTE: CtaPalette = {
  strategies: SENIOR_LIFE_CTA_STRATEGIES,
  defaultStrategyId: "shared_experience_v1"
};
