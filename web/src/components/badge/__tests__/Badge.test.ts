/**
 * @vitest-environment happy-dom
 *
 * Badge — render assertions for all 4 variants + icon paths.
 *
 * Day-3: Badge no longer ships its own inline SVG geometry. The icon is
 * delegated to the unified `Icon` component, which mounts inside a
 * `.badge__icon-slot` placeholder. Tests now assert on the Icon's
 * `data-icon` attribute rather than raw SVG element structure.
 *
 * Why the tests focus on `data-variant` and label text rather than
 * computed CSS:
 *   - happy-dom does not run a real layout / cascade engine, so
 *     `getComputedStyle(badge).backgroundColor` returns the empty string
 *     for variables. Asserting on the *attribute* (which the CSS keys off)
 *     is the deterministic equivalent.
 *   - This matches the contract: tests guard the props→DOM mapping; the
 *     CSS file is reviewed by eye + by visual regression in S3.
 */

import {beforeEach, describe, expect, it} from "vitest";

import {Badge, type BadgeVariant} from "../Badge";

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
});

describe("Badge — 4 variants render with correct data-variant + label", () => {
  it.each<[BadgeVariant, string]>([
    ["danger", "拦截"],
    ["warn", "需复核"],
    ["success", "已通过"],
    ["neutral", "12"]
  ])("variant=%s renders label %s", (variant, label) => {
    new Badge(host, {variant, label});
    const span = host.querySelector<HTMLElement>(".badge");
    expect(span).not.toBeNull();
    expect(span?.dataset.variant).toBe(variant);
    expect(span?.querySelector(".badge__label")?.textContent).toBe(label);
  });
});

describe("Badge — icon slot delegates to Icon component", () => {
  it("mounts an Icon with data-icon='dot' when icon='dot'", () => {
    new Badge(host, {variant: "neutral", label: "排队中", icon: "dot"});
    const slot = host.querySelector<HTMLElement>(".badge__icon-slot");
    expect(slot).not.toBeNull();
    const icon = slot?.querySelector<HTMLElement>(".icon");
    expect(icon).not.toBeNull();
    expect(icon?.dataset.icon).toBe("dot");
  });

  it("mounts an Icon with data-icon='check' when icon='check'", () => {
    new Badge(host, {variant: "success", label: "OK", icon: "check"});
    const icon = host.querySelector<HTMLElement>(".badge__icon-slot .icon");
    expect(icon).not.toBeNull();
    expect(icon?.dataset.icon).toBe("check");
  });

  it("mounts an Icon with data-icon='alert' when icon='alert'", () => {
    new Badge(host, {variant: "warn", label: "需复核", icon: "alert"});
    const icon = host.querySelector<HTMLElement>(".badge__icon-slot .icon");
    expect(icon).not.toBeNull();
    expect(icon?.dataset.icon).toBe("alert");
  });

  it("renders no icon slot when icon is null/undefined", () => {
    new Badge(host, {variant: "neutral", label: "12"});
    expect(host.querySelector(".badge__icon-slot")).toBeNull();
    expect(host.querySelector(".icon")).toBeNull();
  });
});

describe("Badge — defensive coercion", () => {
  it("falls back to neutral when an unknown variant is passed", () => {
    // Cast through unknown — runtime input may come from JSON / API.
    new Badge(host, {
      variant: "exotic" as unknown as BadgeVariant,
      label: "x"
    });
    expect(host.querySelector(".badge")?.getAttribute("data-variant")).toBe(
      "neutral"
    );
  });

  it("escapes HTML in the label so injection is impossible", () => {
    new Badge(host, {variant: "neutral", label: "<img src=x>"});
    // The injected text should appear as literal text, not as an <img>.
    expect(host.querySelector("img")).toBeNull();
    expect(host.querySelector(".badge__label")?.textContent).toBe(
      "<img src=x>"
    );
  });
});
