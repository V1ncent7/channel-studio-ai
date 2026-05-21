/**
 * @vitest-environment happy-dom
 *
 * Rail — covers:
 *   - renders 4 nav buttons in canonical order
 *   - active button carries data-active="true" + aria-current="page"
 *   - clicking a non-active button calls onNavigate with the new target
 *   - clicking the active button does NOT fire onNavigate (idempotent)
 */

import {beforeEach, describe, expect, it, vi} from "vitest";

import {Rail} from "../Rail";

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
});

describe("Rail — initial render", () => {
  it("renders 4 nav buttons in canonical order (kanban → editor)", () => {
    new Rail(host, {active: "kanban", onNavigate: vi.fn()});
    const ids = Array.from(
      host.querySelectorAll<HTMLButtonElement>("[data-rail]")
    ).map((b) => b.dataset.rail);
    expect(ids).toEqual(["kanban", "schedule", "analytics", "editor"]);
  });

  it("marks the active button with data-active='true' + aria-current='page'", () => {
    new Rail(host, {active: "analytics", onNavigate: vi.fn()});
    const active = host.querySelector<HTMLButtonElement>(
      "[data-rail='analytics']"
    );
    expect(active?.dataset.active).toBe("true");
    expect(active?.getAttribute("aria-current")).toBe("page");
    // Ensure the others are NOT marked active.
    const inactive = host.querySelector<HTMLButtonElement>(
      "[data-rail='kanban']"
    );
    expect(inactive?.dataset.active).toBe("false");
    expect(inactive?.getAttribute("aria-current")).toBeNull();
  });
});

describe("Rail — navigation callback", () => {
  it("fires onNavigate with the clicked target when it differs from active", () => {
    const onNavigate = vi.fn();
    new Rail(host, {active: "kanban", onNavigate});
    const btn = host.querySelector<HTMLButtonElement>("[data-rail='schedule']");
    btn!.click();
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith("schedule");
  });

  it("does NOT fire onNavigate when the active button is clicked (idempotent)", () => {
    const onNavigate = vi.fn();
    new Rail(host, {active: "kanban", onNavigate});
    const btn = host.querySelector<HTMLButtonElement>("[data-rail='kanban']");
    btn!.click();
    expect(onNavigate).not.toHaveBeenCalled();
  });
});

describe("Rail — __all__ readonly third leg (S2 day-4)", () => {
  it("data-readonly='true' when readonly prop is true (explicit override)", () => {
    new Rail(host, {active: "kanban", onNavigate: vi.fn(), readonly: true});
    const nav = host.querySelector<HTMLElement>(".rail")!;
    expect(nav.dataset.readonly).toBe("true");
  });

  it("data-readonly='false' when readonly prop is false (explicit override)", () => {
    new Rail(host, {active: "kanban", onNavigate: vi.fn(), readonly: false});
    const nav = host.querySelector<HTMLElement>(".rail")!;
    expect(nav.dataset.readonly).toBe("false");
  });

  it("brand mark 'CS' is rendered above the list", () => {
    new Rail(host, {active: "kanban", onNavigate: vi.fn(), readonly: false});
    const brand = host.querySelector<HTMLElement>(".rail__brand")!;
    expect(brand.textContent).toBe("CS");
  });
});
