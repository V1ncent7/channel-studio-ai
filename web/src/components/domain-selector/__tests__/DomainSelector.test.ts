/**
 * @vitest-environment happy-dom
 *
 * DomainSelector — covers:
 *   - renders the current-domain pill + label correctly
 *   - lists every domain in catalog order plus __all__ at the head
 *   - includeAll=false suppresses __all__
 *   - clicking an option fires onChange with the new id
 *   - clicking the currently-selected option does NOT fire onChange
 *     (idempotency)
 *   - capability hints render only when the domain advertises them
 *
 * We explicitly do NOT test keyboard navigation — that lands in day-4.
 * Today we cover the click path and the visible-state contract.
 */

import {beforeEach, describe, expect, it, vi} from "vitest";

import type {ClientDomainInfo} from "../../../types/api";
import {DomainSelector} from "../DomainSelector";

const mkDomain = (
  id: ClientDomainInfo["id"],
  label: string,
  caps: Partial<ClientDomainInfo["capabilities"]> = {}
): ClientDomainInfo => ({
  id,
  label,
  topicTemplateCount: 6,
  safeTopicCount: 6,
  blockedTopicCount: 0,
  complianceRuleCount: 0,
  capabilities: {
    redoFromData: false,
    hasAnalyticsDashboard: false,
    aiTopicSuggestion: false,
    llmTopicClassifier: false,
    ...caps
  }
});

const FIVE: ReadonlyArray<ClientDomainInfo> = [
  mkDomain("senior-life", "银龄生活", {aiTopicSuggestion: true, redoFromData: true}),
  mkDomain("family-cooking", "家常菜", {aiTopicSuggestion: true}),
  mkDomain("retirement-life", "退休生活"),
  mkDomain("mobile-tutor", "手机教学"),
  mkDomain("anti-scam", "反诈防骗")
];

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
});

describe("DomainSelector — current value display", () => {
  it("shows the canonical Chinese label of the active domain", () => {
    new DomainSelector(host, {
      value: "family-cooking",
      catalog: FIVE,
      onChange: vi.fn()
    });
    const summary = host.querySelector<HTMLElement>(".domain-selector__summary");
    expect(summary?.textContent).toContain("家常菜");
    const root = host.querySelector<HTMLElement>(".domain-selector");
    expect(root?.dataset.value).toBe("family-cooking");
  });

  it("falls back to senior-life when given an unknown domain id", () => {
    new DomainSelector(host, {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      value: "made-up" as any,
      catalog: FIVE,
      onChange: vi.fn()
    });
    expect(
      host.querySelector<HTMLElement>(".domain-selector")?.dataset.value
    ).toBe("senior-life");
  });
});

describe("DomainSelector — popover contents", () => {
  it("lists all 5 domains plus __all__ at the head when includeAll defaults true", () => {
    new DomainSelector(host, {
      value: "senior-life",
      catalog: FIVE,
      onChange: vi.fn()
    });
    const opts = Array.from(
      host.querySelectorAll<HTMLButtonElement>("[data-domain-option]")
    ).map((b) => b.dataset.domainOption);
    expect(opts).toEqual([
      "__all__",
      "senior-life",
      "family-cooking",
      "retirement-life",
      "mobile-tutor",
      "anti-scam"
    ]);
  });

  it("omits __all__ when includeAll=false", () => {
    new DomainSelector(host, {
      value: "senior-life",
      catalog: FIVE,
      includeAll: false,
      onChange: vi.fn()
    });
    const opts = Array.from(
      host.querySelectorAll<HTMLButtonElement>("[data-domain-option]")
    ).map((b) => b.dataset.domainOption);
    expect(opts).not.toContain("__all__");
    expect(opts).toHaveLength(5);
  });

  it("marks the currently-selected option with data-selected='true'", () => {
    new DomainSelector(host, {
      value: "retirement-life",
      catalog: FIVE,
      onChange: vi.fn()
    });
    const selected = host.querySelector<HTMLButtonElement>(
      "[data-domain-option][data-selected='true']"
    );
    expect(selected?.dataset.domainOption).toBe("retirement-life");
  });
});

describe("DomainSelector — capability markers", () => {
  it("renders the AI marker only on domains with aiTopicSuggestion", () => {
    new DomainSelector(host, {
      value: "senior-life",
      catalog: FIVE,
      onChange: vi.fn()
    });
    const opts = host.querySelectorAll<HTMLButtonElement>("[data-domain-option]");
    // Map domain → has AI marker.
    const haveAi: Record<string, boolean> = {};
    opts.forEach((o) => {
      const id = o.dataset.domainOption ?? "";
      haveAi[id] = !!o.querySelector("[data-cap='ai']");
    });
    expect(haveAi["senior-life"]).toBe(true);
    expect(haveAi["family-cooking"]).toBe(true);
    expect(haveAi["retirement-life"]).toBe(false);
    expect(haveAi["anti-scam"]).toBe(false);
    expect(haveAi.__all__).toBe(false);
  });
});

describe("DomainSelector — selection callback", () => {
  it("fires onChange with the picked id when a different option is clicked", () => {
    const onChange = vi.fn();
    new DomainSelector(host, {
      value: "senior-life",
      catalog: FIVE,
      onChange
    });
    const target = host.querySelector<HTMLButtonElement>(
      "[data-domain-option='family-cooking']"
    );
    expect(target).not.toBeNull();
    target!.click();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("family-cooking");
  });

  it("does NOT fire onChange when the user clicks the already-selected option (idempotent)", () => {
    const onChange = vi.fn();
    new DomainSelector(host, {
      value: "senior-life",
      catalog: FIVE,
      onChange
    });
    const target = host.querySelector<HTMLButtonElement>(
      "[data-domain-option='senior-life']"
    );
    target!.click();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("closes the popover after a selection so a second click doesn't double-fire", () => {
    const onChange = vi.fn();
    new DomainSelector(host, {
      value: "senior-life",
      catalog: FIVE,
      onChange
    });
    const details = host.querySelector<HTMLDetailsElement>(".domain-selector");
    expect(details).not.toBeNull();
    details!.open = true;
    const target = host.querySelector<HTMLButtonElement>(
      "[data-domain-option='anti-scam']"
    );
    target!.click();
    expect(details!.open).toBe(false);
  });
});

describe("DomainSelector — popover keyboard (S2 day-4)", () => {
  const dispatchKey = (target: HTMLElement, key: string, init?: KeyboardEventInit): void => {
    target.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true, ...init}));
  };

  it("ArrowDown on closed details opens it", async () => {
    new DomainSelector(host, {value: "senior-life", catalog: FIVE, onChange: () => {}});
    const details = host.querySelector<HTMLDetailsElement>(".domain-selector")!;
    expect(details.open).toBe(false);
    dispatchKey(details, "ArrowDown");
    // open is sync flip on the element; focus arrives next frame
    expect(details.open).toBe(true);
  });

  it("Escape closes the popover when open", () => {
    new DomainSelector(host, {value: "senior-life", catalog: FIVE, onChange: () => {}});
    const details = host.querySelector<HTMLDetailsElement>(".domain-selector")!;
    details.open = true;
    dispatchKey(details, "Escape");
    expect(details.open).toBe(false);
  });

  it("Home / End focus first / last option when open", () => {
    new DomainSelector(host, {value: "senior-life", catalog: FIVE, onChange: () => {}});
    const details = host.querySelector<HTMLDetailsElement>(".domain-selector")!;
    details.open = true;
    const opts = host.querySelectorAll<HTMLButtonElement>("[data-domain-option]");
    expect(opts.length).toBeGreaterThan(1);
    dispatchKey(details, "End");
    expect(document.activeElement).toBe(opts[opts.length - 1]);
    dispatchKey(details, "Home");
    expect(document.activeElement).toBe(opts[0]);
  });

  it("ArrowDown when open advances focus through options (wraps around)", () => {
    new DomainSelector(host, {value: "senior-life", catalog: FIVE, onChange: () => {}});
    const details = host.querySelector<HTMLDetailsElement>(".domain-selector")!;
    details.open = true;
    const opts = host.querySelectorAll<HTMLButtonElement>("[data-domain-option]");
    opts[opts.length - 1]!.focus();
    dispatchKey(details, "ArrowDown");
    expect(document.activeElement).toBe(opts[0]);
  });
});
