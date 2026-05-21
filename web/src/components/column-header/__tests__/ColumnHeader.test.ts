/**
 * @vitest-environment happy-dom
 *
 * ColumnHeader — render assertions for label/total + breakdown row.
 */

import {beforeEach, describe, expect, it, vi} from "vitest";

import {ColumnHeader} from "../ColumnHeader";

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
});

describe("ColumnHeader — single domain (no breakdown)", () => {
  it("does not render the breakdown row when activeDomain is a real domain", () => {
    new ColumnHeader(host, {
      columnId: "pool",
      label: "热点池",
      total: 12,
      activeDomain: "senior-life"
    });
    expect(host.querySelector(".column-header__label")?.textContent).toBe("热点池");
    expect(host.querySelector(".column-header__count")?.textContent).toBe("12");
    expect(host.querySelector(".column-header__breakdown")).toBeNull();
  });
});

describe("ColumnHeader — __all__ shows breakdown", () => {
  it("renders one DomainPill + count per breakdown row", () => {
    new ColumnHeader(host, {
      columnId: "pool",
      label: "热点池",
      total: 7,
      activeDomain: "__all__",
      breakdown: [
        {domain: "senior-life", count: 3},
        {domain: "family-cooking", count: 4}
      ]
    });
    const slot = host.querySelector(".column-header__breakdown");
    expect(slot).not.toBeNull();
    const rows = slot!.querySelectorAll(".column-header__breakdown-row");
    expect(rows).toHaveLength(2);
    // Each row has its own DomainPill.
    expect(slot!.querySelectorAll(".domain-pill")).toHaveLength(2);
    const counts = Array.from(
      slot!.querySelectorAll(".column-header__breakdown-count")
    ).map((n) => n.textContent);
    expect(counts).toEqual(["3", "4"]);
  });
});

describe("ColumnHeader — total=0 still renders", () => {
  it("renders the header even when there are zero items", () => {
    new ColumnHeader(host, {
      columnId: "failed",
      label: "异常",
      total: 0,
      activeDomain: "senior-life"
    });
    expect(host.querySelector(".column-header__label")?.textContent).toBe("异常");
    expect(host.querySelector(".column-header__count")?.textContent).toBe("0");
  });
});

describe("ColumnHeader — defensive console.warn on data drift", () => {
  it("warns but still renders when breakdown does not sum to total", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    new ColumnHeader(host, {
      columnId: "pool",
      label: "热点池",
      total: 10,
      activeDomain: "__all__",
      breakdown: [
        {domain: "senior-life", count: 3},
        {domain: "family-cooking", count: 2}
      ]
    });
    expect(warn).toHaveBeenCalled();
    expect(host.querySelector(".column-header__breakdown")).not.toBeNull();
    warn.mockRestore();
  });
});
