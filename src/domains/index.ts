/**
 * Channel Studio — Domain registry
 * ================================
 *
 * Central lookup for the installed DomainProfiles. Keep this file thin:
 * each domain lives in its own subdirectory and exports a
 * `domainProfile: DomainProfile` binding from its `index.ts`.
 *
 * New domains are added by:
 *   1. Creating src/domains/<id>/index.ts exporting a DomainProfile
 *   2. Importing and adding it to the `DOMAINS` array below
 *   3. Verifying `resolveDomainProfile("<id>")` returns it
 *
 * The registry is evaluation-order stable: the first entry is the
 * fallback default. Keep `senior-life` first until the team is ready to
 * change the fallback, because legacy plan JSON files and CLI calls that
 * omit `--domain` will fall through to the default.
 */

import type {DomainProfile} from "./types";

export type {
  AssetStylePack,
  AudienceCohort,
  AudienceLanguageTone,
  AudienceSignal,
  ComplianceProfile,
  ComplianceRule,
  ComplianceSeverity,
  ContentPresetSpec,
  CtaPalette,
  CtaStrategySpec,
  DomainCapabilities,
  DomainProfile,
  HookDictionary,
  HookScoreBiasProfile,
  HookSkeletonSpec,
  PresenterConstraint,
  TopicRiskLevel,
  TopicTemplateSpec,
  VoiceConstraint
} from "./types";

// Domain imports are wired up in Phase 1+ as each domain is seeded. Keep
// this list sorted by stability: load-bearing domains first, experimental
// last.
const DOMAINS: DomainProfile[] = [];

export const DEFAULT_DOMAIN_ID = "senior-life";

export const registerDomain = (profile: DomainProfile): void => {
  const existing = DOMAINS.findIndex((d) => d.id === profile.id);
  if (existing >= 0) {
    DOMAINS[existing] = profile;
  } else {
    DOMAINS.push(profile);
  }
};

export const listDomains = (): readonly DomainProfile[] => DOMAINS;

export const resolveDomainProfile = (id?: string): DomainProfile => {
  const wanted = id ?? DEFAULT_DOMAIN_ID;
  const found = DOMAINS.find((d) => d.id === wanted);
  if (found) return found;

  const fallback = DOMAINS.find((d) => d.id === DEFAULT_DOMAIN_ID);
  if (fallback) return fallback;

  if (DOMAINS.length === 0) {
    throw new Error(
      "[channel-studio] No domain profiles registered. Import at least one " +
        "domain module (e.g. src/domains/senior-life) before resolving."
    );
  }
  return DOMAINS[0];
};

export const hasDomain = (id: string): boolean =>
  DOMAINS.some((d) => d.id === id);
