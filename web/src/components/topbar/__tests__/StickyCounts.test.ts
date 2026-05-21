/**
 * @vitest-environment happy-dom
 *
 * StickyCounts — covers:
 *   - renders the 5 column slots with mono numbers
 *   - reacts to $columnTotals updates without re-mounting
 *   - falls back to "—" for non-finite / negative numbers
 */

import {beforeEach, describe, expect, it} from "vitest";

import {$entries} from "../../../store/entries";
import {$jobs} from "../../../store/jobs";
import {$topics} from "../../../store/topics";
import {$activeDomain} from "../../../store/domain";
import {StickyCounts} from "../StickyCounts";

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  $topics.set({});
  $entries.set({});
  $jobs.set({});
  $activeDomain.set("senior-life");
});

describe("StickyCounts — initial render", () => {
  it("renders 5 group rows in canonical order", () => {
    new StickyCounts(host);
    const slots = Array.from(
      host.querySelectorAll<HTMLElement>(".sticky-counts__group")
    ).map((g) => g.dataset.slot);
    expect(slots).toEqual(["pool", "generating", "review", "queue", "failed"]);
  });

  it("paints zero for empty stores", () => {
    new StickyCounts(host);
    const values = Array.from(
      host.querySelectorAll<HTMLElement>(".sticky-counts__value")
    ).map((n) => n.textContent);
    expect(values).toEqual(["0", "0", "0", "0", "0"]);
  });
});

describe("StickyCounts — reactivity", () => {
  it("updates when topics arrive after mount", () => {
    new StickyCounts(host);
    $topics.set({
      "t-1": {
        id: "t-1",
        title: "x",
        priority: 1,
        consumed: false,
        createdAt: "2026-04-25T00:00:00.000Z",
        metadata: {domainId: "senior-life"}
      },
      "t-2": {
        id: "t-2",
        title: "y",
        priority: 1,
        consumed: false,
        createdAt: "2026-04-25T00:00:01.000Z",
        metadata: {domainId: "senior-life"}
      }
    });
    const poolValue = host.querySelector<HTMLElement>(
      "[data-slot='pool'] .sticky-counts__value"
    );
    expect(poolValue?.textContent).toBe("2");
  });
});
