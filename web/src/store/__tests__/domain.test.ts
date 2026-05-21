/**
 * @vitest-environment happy-dom
 *
 * Active-domain + capability + persistence tests.
 *
 * Covers:
 *   - setActiveDomain validates via safeDomain (rejects junk)
 *   - $capability is null until catalog loads, then mirrors the active
 *     domain's capabilities row
 *   - readPersistedActiveDomain falls back to senior-life when
 *     localStorage holds an unknown id
 *   - __all__ as the special "no filter" pseudo-domain is honoured by
 *     the active store (catalog won't include it; capabilities falls
 *     back to null)
 */

import {beforeEach, describe, expect, it} from "vitest";

import {
  $activeDomain,
  $capability,
  $domainCatalog,
  ACTIVE_DOMAIN_STORAGE_KEY,
  readPersistedActiveDomain,
  setActiveDomain
} from "../domain";

const sampleCatalog = {
  "senior-life": {
    id: "senior-life",
    label: "银龄生活",
    topicTemplateCount: 16,
    safeTopicCount: 10,
    blockedTopicCount: 1,
    complianceRuleCount: 5,
    hashtagExamples: [],
    capabilities: {
      redoFromData: true,
      hasAnalyticsDashboard: true,
      aiTopicSuggestion: true,
      llmTopicClassifier: true
    }
  },
  "family-cooking": {
    id: "family-cooking",
    label: "家常菜 · 买菜厨房",
    topicTemplateCount: 6,
    safeTopicCount: 6,
    blockedTopicCount: 0,
    complianceRuleCount: 3,
    hashtagExamples: [],
    capabilities: {
      redoFromData: false,
      hasAnalyticsDashboard: false,
      aiTopicSuggestion: false,
      llmTopicClassifier: false
    }
  }
};

beforeEach(() => {
  $activeDomain.set("senior-life");
  $domainCatalog.set({});
  try {
    globalThis.localStorage?.removeItem(ACTIVE_DOMAIN_STORAGE_KEY);
  } catch {
    // happy-dom may not have localStorage in node env.
  }
});

describe("$activeDomain + setActiveDomain", () => {
  it("setActiveDomain rejects unknown ids and falls back to senior-life", () => {
    setActiveDomain("totally-bogus" as never);
    expect($activeDomain.get()).toBe("senior-life");
  });

  it("setActiveDomain accepts a valid known domain id", () => {
    setActiveDomain("family-cooking");
    expect($activeDomain.get()).toBe("family-cooking");
  });

  it("setActiveDomain is idempotent — same value does not retrigger", () => {
    let notifyCount = 0;
    const unsubscribe = $activeDomain.subscribe(() => {
      notifyCount += 1;
    });
    notifyCount = 0; // ignore the subscribe-time prime
    setActiveDomain("senior-life");
    expect(notifyCount).toBe(0);
    unsubscribe();
  });
});

describe("$capability (computed)", () => {
  it("returns null while catalog is empty (boot pre-fetch)", () => {
    $domainCatalog.set({});
    $activeDomain.set("senior-life");
    expect($capability.get()).toBeNull();
  });

  it("mirrors the capabilities row for the current active domain", () => {
    $domainCatalog.set(sampleCatalog as never);
    $activeDomain.set("senior-life");
    expect($capability.get()?.aiTopicSuggestion).toBe(true);
    setActiveDomain("family-cooking");
    expect($capability.get()?.aiTopicSuggestion).toBe(false);
  });

  it("__all__ has no catalog row, so $capability stays null", () => {
    $domainCatalog.set(sampleCatalog as never);
    setActiveDomain("__all__");
    expect($capability.get()).toBeNull();
  });
});

describe("readPersistedActiveDomain", () => {
  it("falls back to senior-life when localStorage is empty", () => {
    expect(readPersistedActiveDomain()).toBe("senior-life");
  });

  it("falls back to senior-life when localStorage holds an unknown id", () => {
    try {
      globalThis.localStorage?.setItem(ACTIVE_DOMAIN_STORAGE_KEY, "totally-bogus");
    } catch {
      // skip if localStorage is not available
      return;
    }
    expect(readPersistedActiveDomain()).toBe("senior-life");
  });

  it("returns the persisted value when it's a known domain", () => {
    try {
      globalThis.localStorage?.setItem(ACTIVE_DOMAIN_STORAGE_KEY, "family-cooking");
    } catch {
      return;
    }
    expect(readPersistedActiveDomain()).toBe("family-cooking");
  });
});
