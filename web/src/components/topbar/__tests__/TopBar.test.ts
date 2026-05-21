/**
 * @vitest-environment happy-dom
 *
 * TopBar — covers:
 *   - mounts brand + counts + sse + cmdk + readonly banner conditionally
 *   - readonly banner appears only on __all__
 *   - banner disappears when domain switches back to a real domain
 *   - cmdk button click logs (placeholder for day-4)
 */

import {beforeEach, describe, expect, it, vi} from "vitest";

import {$activeDomain} from "../../../store/domain";
import {$entries} from "../../../store/entries";
import {$jobs} from "../../../store/jobs";
import {$topics} from "../../../store/topics";
import {TopBar} from "../TopBar";

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  $topics.set({});
  $entries.set({});
  $jobs.set({});
  $activeDomain.set("senior-life");
});

describe("TopBar — initial mount", () => {
  it("renders brand + counts + sse dot + cmdk trigger", () => {
    new TopBar(host);
    expect(host.querySelector(".topbar__brand-mark")?.textContent).toBe(
      "Channel Studio"
    );
    expect(host.querySelector(".sticky-counts")).not.toBeNull();
    expect(host.querySelector(".sse-dot")).not.toBeNull();
    expect(host.querySelector("[data-slot='cmdk-trigger']")).not.toBeNull();
  });

  it("does NOT render the readonly banner on a real domain", () => {
    new TopBar(host);
    expect(host.querySelector(".topbar__readonly-banner")).toBeNull();
  });
});

describe("TopBar — __all__ readonly banner", () => {
  it("renders the warm banner when active domain is __all__", () => {
    $activeDomain.set("__all__");
    new TopBar(host);
    const banner = host.querySelector<HTMLElement>(".topbar__readonly-banner");
    expect(banner).not.toBeNull();
    expect(banner!.textContent).toContain("仅查看");
  });

  it("removes the banner after switching back to a concrete domain", () => {
    $activeDomain.set("__all__");
    new TopBar(host);
    expect(host.querySelector(".topbar__readonly-banner")).not.toBeNull();
    $activeDomain.set("family-cooking");
    expect(host.querySelector(".topbar__readonly-banner")).toBeNull();
  });
});

describe("TopBar — cmdk placeholder", () => {
  it("logs to console on click (day-4 will replace with real palette)", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    new TopBar(host);
    const btn = host.querySelector<HTMLButtonElement>(
      "[data-slot='cmdk-trigger']"
    );
    btn!.click();
    expect(info.mock.calls.some((c) => String(c[0]).includes("[topbar] cmdk"))).toBe(
      true
    );
    info.mockRestore();
  });
});
