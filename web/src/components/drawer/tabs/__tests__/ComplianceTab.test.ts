/**
 * @vitest-environment happy-dom
 *
 * ComplianceTab — stats + list rendering with the fixture-style deltas.
 */

import {beforeEach, describe, expect, it} from "vitest";

import {ComplianceTab} from "../ComplianceTab";
import type {ComplianceDelta} from "../../../../types/compliance-delta";

let host: HTMLElement;

const mkDelta = (over: Partial<ComplianceDelta>): ComplianceDelta => ({
  fieldPath: "scenes[0].voiceover",
  field: "scene.voiceover",
  severity: "warn",
  originalFullText: "示例原文",
  matchedSpan: {start: 0, end: 2},
  rewrittenFullText: null,
  rule: "demo.rule",
  reason: "示例原因",
  source: "compliance",
  ...over
});

beforeEach(() => {
  host = document.createElement("div");
});

describe("ComplianceTab — stats row", () => {
  it("renders the 4 stat cells with given counts", () => {
    new ComplianceTab(host, {
      deltas: [],
      counts: {block: 1, soften: 2, warn: 0, drift: 4}
    });
    const cells = host.querySelectorAll<HTMLElement>(".compliance-tab__stat");
    expect(cells).toHaveLength(4);
    const values = Array.from(
      host.querySelectorAll(".compliance-tab__stat-value")
    ).map((n) => n.textContent);
    expect(values).toEqual(["1", "2", "0", "4"]);
  });
});

describe("ComplianceTab — empty state", () => {
  it("renders the empty placeholder when deltas is []", () => {
    new ComplianceTab(host, {
      deltas: [],
      counts: {block: 0, soften: 0, warn: 0, drift: 0}
    });
    expect(host.querySelector(".compliance-tab__empty")).not.toBeNull();
  });
});

describe("ComplianceTab — list rendering", () => {
  it("mounts one ComplianceLine per delta", () => {
    new ComplianceTab(host, {
      deltas: [
        mkDelta({severity: "block", rule: "r1"}),
        mkDelta({severity: "soften", rule: "r2", rewrittenFullText: "改"}),
        mkDelta({severity: "drift", rule: "foreign-term:x", source: "drift"})
      ],
      counts: {block: 1, soften: 1, warn: 0, drift: 1}
    });
    const lines = host.querySelectorAll<HTMLElement>(".compliance-line");
    expect(lines).toHaveLength(3);
    expect(lines[0]?.dataset.severity).toBe("block");
    expect(lines[1]?.dataset.severity).toBe("soften");
    expect(lines[2]?.dataset.severity).toBe("drift");
  });

  it("passes the matchedSpan through to the line so <mark> renders", () => {
    new ComplianceTab(host, {
      deltas: [
        mkDelta({
          severity: "warn",
          originalFullText: "alpha beta gamma",
          matchedSpan: {start: 6, end: 10}
        })
      ],
      counts: {block: 0, soften: 0, warn: 1, drift: 0}
    });
    expect(host.querySelector(".compliance-line__hit")?.textContent).toBe("beta");
  });
});
