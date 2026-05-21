/**
 * @vitest-environment happy-dom
 *
 * DomainPill — covers the 5 domains, the __all__ read-only ring, and the
 * size + showLabel toggles.
 *
 * Why we don't snapshot-test:
 *   The visual differentiation lives in CSS (per-domain dot colour,
 *   __all__ ring vs filled). Snapshot would lock the markup but miss the
 *   CSS contract. The tests here assert the *attributes* the CSS keys
 *   off, which is the actual contract between component and styles.
 */

import {beforeEach, describe, expect, it} from "vitest";

import {DomainPill} from "../DomainPill";
import type {DomainId} from "../../../types/index";

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
});

describe("DomainPill — each of the 5 domains renders the right id + label", () => {
  it.each<[DomainId, string]>([
    ["senior-life", "银龄生活"],
    ["family-cooking", "家常菜"],
    ["retirement-life", "退休生活"],
    ["mobile-tutor", "手机教学"],
    ["anti-scam", "反诈防骗"]
  ])("domain=%s renders label %s", (domain, label) => {
    new DomainPill(host, {domain});
    const pill = host.querySelector<HTMLElement>(".domain-pill");
    expect(pill).not.toBeNull();
    expect(pill?.dataset.domain).toBe(domain);
    expect(pill?.querySelector(".domain-pill__label")?.textContent).toBe(
      label
    );
  });
});

describe("DomainPill — __all__ pseudo-domain", () => {
  it("renders __all__ with the read-only Chinese label", () => {
    new DomainPill(host, {domain: "__all__"});
    const pill = host.querySelector<HTMLElement>(".domain-pill");
    expect(pill?.dataset.domain).toBe("__all__");
    expect(pill?.querySelector(".domain-pill__label")?.textContent).toBe(
      "全部垂类（只读）"
    );
  });
});

describe("DomainPill — size variants", () => {
  it("defaults to size='md'", () => {
    new DomainPill(host, {domain: "family-cooking"});
    expect(
      host.querySelector<HTMLElement>(".domain-pill")?.dataset.size
    ).toBe("md");
  });

  it("respects size='sm'", () => {
    new DomainPill(host, {domain: "family-cooking", size: "sm"});
    expect(
      host.querySelector<HTMLElement>(".domain-pill")?.dataset.size
    ).toBe("sm");
  });
});

describe("DomainPill — showLabel toggle", () => {
  it("hides the label text node when showLabel is false (a11y label still set)", () => {
    new DomainPill(host, {domain: "anti-scam", showLabel: false});
    const pill = host.querySelector<HTMLElement>(".domain-pill");
    expect(pill?.querySelector(".domain-pill__label")).toBeNull();
    // The aria-label keeps the human label so screen readers still hear
    // it even when the visible label is suppressed.
    expect(pill?.getAttribute("aria-label")).toBe("反诈防骗");
    // The dot is still in the DOM.
    expect(pill?.querySelector(".domain-pill__dot")).not.toBeNull();
  });
});

describe("DomainPill — defensive coercion", () => {
  it("falls back to senior-life for unknown ids (matches state-guards.safeDomain)", () => {
    new DomainPill(host, {
      domain: "made-up-domain" as unknown as DomainId
    });
    expect(
      host.querySelector<HTMLElement>(".domain-pill")?.dataset.domain
    ).toBe("senior-life");
  });
});
