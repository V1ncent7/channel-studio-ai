/**
 * @vitest-environment happy-dom
 *
 * Kbd — single key, multi-key chord, and size toggle.
 */

import {beforeEach, describe, expect, it} from "vitest";

import {Kbd} from "../Kbd";

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
});

describe("Kbd", () => {
  it("renders a single key as one <kbd> element", () => {
    new Kbd(host, {keys: ["?"]});
    const keys = host.querySelectorAll(".kbd__key");
    expect(keys.length).toBe(1);
    expect(keys[0]?.textContent).toBe("?");
    expect(keys[0]?.tagName.toLowerCase()).toBe("kbd");
  });

  it("renders a multi-key chord as separate <kbd> elements in order", () => {
    new Kbd(host, {keys: ["⌘", "K"]});
    const keys = host.querySelectorAll(".kbd__key");
    expect(keys.length).toBe(2);
    expect(keys[0]?.textContent).toBe("⌘");
    expect(keys[1]?.textContent).toBe("K");
  });

  it("respects size='md' (default 'sm' otherwise)", () => {
    new Kbd(host, {keys: ["g", "d"], size: "md"});
    expect(host.querySelector<HTMLElement>(".kbd")?.dataset.size).toBe("md");

    const host2 = document.createElement("div");
    new Kbd(host2, {keys: ["x"]});
    expect(host2.querySelector<HTMLElement>(".kbd")?.dataset.size).toBe("sm");
  });

  it("escapes HTML in key strings (no script injection)", () => {
    new Kbd(host, {keys: ["<b>x</b>"]});
    expect(host.querySelector("b")).toBeNull();
    expect(host.querySelector(".kbd__key")?.textContent).toBe("<b>x</b>");
  });
});
