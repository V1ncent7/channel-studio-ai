/**
 * @vitest-environment happy-dom
 *
 * ComplianceLine — render assertions for the 4 severities + matchedSpan
 * highlight + COMPLIANCE-DELTA-FINAL §4 severity/variant alias.
 *
 * We avoid CSS / computed-style assertions: happy-dom does not run a
 * full cascade. Tests key off `data-severity` and structural slots, which
 * is the contract the CSS file consumes.
 */

import {beforeEach, describe, expect, it} from "vitest";

import {ComplianceLine, type ComplianceLineProps} from "../ComplianceLine";

let host: HTMLElement;

const baseProps = (
  overrides: Partial<ComplianceLineProps>
): ComplianceLineProps => ({
  severity: "warn",
  fieldPath: "scenes[0].voiceover",
  originalFullText: "示例原文",
  matchedSpan: {start: 0, end: 2},
  rewrittenFullText: null,
  rule: "demo.rule",
  reason: "示例原因",
  source: "compliance",
  ...overrides
});

beforeEach(() => {
  host = document.createElement("div");
});

describe("ComplianceLine — 4 severities render with data-severity", () => {
  it.each<[ComplianceLineProps["severity"], string]>([
    ["block", "block"],
    ["soften", "soften"],
    ["warn", "warn"],
    ["drift", "drift"]
  ])("severity=%s sets data-severity=%s", (severity, expected) => {
    new ComplianceLine(host, baseProps({severity, rewrittenFullText: severity === "soften" ? "改写后" : null}));
    const node = host.querySelector<HTMLElement>(".compliance-line");
    expect(node).not.toBeNull();
    expect(node?.dataset.severity).toBe(expected);
    expect(node?.dataset.variant).toBe(expected);
  });
});

describe("ComplianceLine — soften renders before/arrow/after slots", () => {
  it("shows strikethrough original + arrow + rewritten body", () => {
    new ComplianceLine(host, baseProps({
      severity: "soften",
      originalFullText: "每天喝可以彻底降低血糖，特别是老年人。",
      matchedSpan: {start: 5, end: 9},
      rewrittenFullText: "喝水有助于身体舒服，特别是老年人。"
    }));
    expect(host.querySelector(".compliance-line__before s")).not.toBeNull();
    expect(host.querySelector(".compliance-line__arrow")).not.toBeNull();
    expect(host.querySelector(".compliance-line__after")?.textContent).toBe(
      "喝水有助于身体舒服，特别是老年人。"
    );
    expect(host.querySelector(".compliance-line__hit")?.textContent).toBe(
      "彻底降低"
    );
  });
});

describe("ComplianceLine — block uses pill + details expander", () => {
  it("renders the red pill replacing the inline content", () => {
    new ComplianceLine(host, baseProps({
      severity: "block",
      originalFullText: "三天根治高血压，无副作用！",
      matchedSpan: {start: 0, end: 4},
      rewrittenFullText: null
    }));
    expect(host.querySelector(".compliance-line__pill")?.textContent).toContain(
      "已被合规拦截"
    );
    // The original is still reachable through the <details> for QA.
    const details = host.querySelector<HTMLDetailsElement>(
      ".compliance-line__expand"
    );
    expect(details).not.toBeNull();
    expect(details?.querySelector(".compliance-line__hit")?.textContent).toBe(
      "三天根治"
    );
  });
});

describe("ComplianceLine — drift adds italic meta + foreign-term rule", () => {
  it("renders source=drift and the matched term as the <mark>", () => {
    new ComplianceLine(host, baseProps({
      severity: "drift",
      source: "drift",
      originalFullText: "记得用分格药盒提前分好，吃饭后再来一勺红烧肉。",
      matchedSpan: {start: 3, end: 7},
      rule: "foreign-term:分格药盒",
      reason: "该词汇属于 senior-life 域，请人工确认"
    }));
    const node = host.querySelector<HTMLElement>(".compliance-line");
    expect(node?.dataset.severity).toBe("drift");
    expect(node?.dataset.source).toBe("drift");
    expect(
      host.querySelector(".compliance-line__source--drift")
    ).not.toBeNull();
    expect(host.querySelector(".compliance-line__hit")?.textContent).toBe(
      "分格药盒"
    );
  });
});

describe("ComplianceLine — variant alias is equivalent to severity", () => {
  // TEST-MATRIX U12 hard requirement.
  it("variant='block' renders the same data-severity as severity='block'", () => {
    const hostA = document.createElement("div");
    const hostB = document.createElement("div");
    new ComplianceLine(hostA, {
      ...baseProps({rewrittenFullText: null}),
      severity: "block"
    });
    new ComplianceLine(hostB, {
      ...baseProps({rewrittenFullText: null}),
      severity: undefined,
      variant: "block"
    });
    expect(
      hostA.querySelector<HTMLElement>(".compliance-line")?.dataset.severity
    ).toBe("block");
    expect(
      hostB.querySelector<HTMLElement>(".compliance-line")?.dataset.severity
    ).toBe("block");
  });
});

describe("ComplianceLine — out-of-bounds matchedSpan falls back to full highlight", () => {
  it("highlights the entire original when start>=end", () => {
    new ComplianceLine(host, baseProps({
      severity: "warn",
      originalFullText: "abc",
      matchedSpan: {start: 5, end: 5}
    }));
    const hit = host.querySelector(".compliance-line__hit");
    expect(hit?.textContent).toBe("abc");
  });

  it("escapes HTML inside originalFullText", () => {
    new ComplianceLine(host, baseProps({
      severity: "warn",
      originalFullText: "<img src=x>",
      matchedSpan: {start: 0, end: 11}
    }));
    expect(host.querySelector("img")).toBeNull();
  });
});
