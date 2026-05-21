/**
 * @vitest-environment happy-dom
 *
 * Icon — locks the props→DOM contract for both delivery modes (inline
 * SVG and external `<img>`), the 4 fixed sizes, and the
 * decorative-vs-labelled accessibility split.
 *
 * We do NOT enumerate every IconName — the inline SVG geometry is
 * curated and reviewed by eye; the test guards the routing logic
 * (which mode we use, how the size flows through, how labels attach).
 */

import {beforeEach, describe, expect, it} from "vitest";

import {Icon, type IconName, type IconSize} from "../Icon";

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
});

describe("Icon — generic icons render inline SVG", () => {
  it.each<IconName>(["dot", "alert", "check", "x", "chevron-right"])(
    "name=%s renders an inline <svg>",
    (name) => {
      new Icon(host, {name});
      const svg = host.querySelector<SVGSVGElement>("svg.icon.icon--inline");
      expect(svg).not.toBeNull();
      expect(svg?.dataset.icon).toBe(name);
      expect(svg?.getAttribute("viewBox")).toBe("0 0 16 16");
      expect(host.querySelector("img")).toBeNull();
    }
  );

  it("inline SVG body contains at least one geometry element", () => {
    new Icon(host, {name: "alert"});
    const svg = host.querySelector<SVGSVGElement>("svg.icon--inline");
    expect(svg).not.toBeNull();
    expect(svg!.querySelectorAll("path,circle,rect,text").length).toBeGreaterThan(0);
  });
});

describe("Icon — domain icons render an <img> from /app/domain-icons/", () => {
  it.each<IconName>([
    "domain-senior-life",
    "domain-family-cooking",
    "domain-retirement-life",
    "domain-mobile-tutor",
    "domain-anti-scam"
  ])("name=%s uses an <img src=…> reference", (name) => {
    new Icon(host, {name});
    const img = host.querySelector<HTMLImageElement>("img.icon.icon--domain");
    expect(img).not.toBeNull();
    expect(img?.dataset.icon).toBe(name);
    const src = img?.getAttribute("src") ?? "";
    expect(src.startsWith("/app/domain-icons/")).toBe(true);
    expect(src.endsWith(".svg")).toBe(true);
    // No inline SVG sibling for domain icons.
    expect(host.querySelector("svg")).toBeNull();
  });
});

describe("Icon — size prop drives width / height attributes", () => {
  it.each<IconSize>([12, 14, 16, 20])("size=%s sets width and height", (size) => {
    new Icon(host, {name: "check", size});
    const el = host.querySelector<HTMLElement>(".icon");
    expect(el?.getAttribute("width")).toBe(String(size));
    expect(el?.getAttribute("height")).toBe(String(size));
    expect(el?.dataset.size).toBe(String(size));
  });

  it("defaults to size=16 when prop is omitted", () => {
    new Icon(host, {name: "dot"});
    expect(host.querySelector<HTMLElement>(".icon")?.getAttribute("width")).toBe(
      "16"
    );
  });

  it("falls back to 16 when an unsupported size is passed", () => {
    new Icon(host, {name: "dot", size: 9 as unknown as IconSize});
    expect(host.querySelector<HTMLElement>(".icon")?.getAttribute("width")).toBe(
      "16"
    );
  });
});

describe("Icon — accessibility surface", () => {
  it("attaches role + aria-label when ariaLabel is provided", () => {
    new Icon(host, {name: "alert", ariaLabel: "警告"});
    const el = host.querySelector<HTMLElement>(".icon");
    expect(el?.getAttribute("role")).toBe("img");
    expect(el?.getAttribute("aria-label")).toBe("警告");
    expect(el?.getAttribute("aria-hidden")).toBeNull();
  });

  it("falls back to aria-hidden when ariaLabel is omitted", () => {
    new Icon(host, {name: "check"});
    const el = host.querySelector<HTMLElement>(".icon");
    expect(el?.getAttribute("aria-hidden")).toBe("true");
    expect(el?.getAttribute("aria-label")).toBeNull();
  });

  it("escapes ariaLabel content so injection is impossible", () => {
    new Icon(host, {name: "alert", ariaLabel: '"><script>alert(1)</script>'});
    const el = host.querySelector<HTMLElement>(".icon");
    // The literal string survives, no <script> sibling is created.
    expect(el?.getAttribute("aria-label")).toContain("<script>");
    expect(host.querySelector("script")).toBeNull();
  });
});

describe("Icon — defensive fallback", () => {
  it("renders a benign placeholder for unknown inline names", () => {
    new Icon(host, {name: "ghost" as unknown as IconName});
    // Unknown name is not domain-prefixed → renders inline svg with empty geometry.
    const svg = host.querySelector<SVGSVGElement>("svg.icon--inline");
    expect(svg).not.toBeNull();
    // No explosion, no crash.
    expect(svg?.dataset.icon).toBe("ghost");
  });
});
