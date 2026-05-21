/**
 * @vitest-environment happy-dom
 *
 * hotkey.ts — global keyboard registry. Covers UIUX §6 contract:
 *   - single-key triggers (Escape, "?")
 *   - Mod+combo (cross-platform)
 *   - chord sequences (g d) with 800ms timeout
 *   - input-focus guard (default OFF, allowInInput=true override)
 *   - dispose unregisters
 *   - FIFO firing order when same spec is bound twice
 */

import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

import {hotkey} from "../hotkey";

const dispatchKey = (
  key: string,
  init: KeyboardEventInit = {},
  target: EventTarget = document
): KeyboardEvent => {
  const ev = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ...init
  });
  target.dispatchEvent(ev);
  return ev;
};

beforeEach(() => {
  hotkey.reset();
  document.body.innerHTML = "";
});

afterEach(() => {
  hotkey.reset();
});

describe("hotkey — single-key bindings", () => {
  it("fires on a plain Escape", () => {
    const handler = vi.fn();
    hotkey.register("Escape", handler);
    dispatchKey("Escape");
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("fires on a printable single key", () => {
    const handler = vi.fn();
    hotkey.register("?", handler);
    dispatchKey("?");
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe("hotkey — Mod+combo", () => {
  it("matches Mod+Enter (meta on macOS, ctrl elsewhere)", () => {
    const handler = vi.fn();
    hotkey.register("Mod+Enter", handler, {allowInInput: true});
    // Try BOTH metaKey and ctrlKey — exactly one will match.
    dispatchKey("Enter", {metaKey: true});
    dispatchKey("Enter", {ctrlKey: true});
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("rejects unmodified Enter when binding requires Mod+Enter", () => {
    const handler = vi.fn();
    hotkey.register("Mod+Enter", handler);
    dispatchKey("Enter");
    expect(handler).not.toHaveBeenCalled();
  });

  it("rejects Mod+Enter with extra Shift when binding does not include Shift", () => {
    const handler = vi.fn();
    hotkey.register("Mod+Enter", handler, {allowInInput: true});
    dispatchKey("Enter", {metaKey: true, shiftKey: true});
    dispatchKey("Enter", {ctrlKey: true, shiftKey: true});
    expect(handler).not.toHaveBeenCalled();
  });
});

describe("hotkey — chord sequences", () => {
  it("fires only after the matching follower lands within timeout", () => {
    vi.useFakeTimers();
    const handler = vi.fn();
    hotkey.register("g d", handler);
    dispatchKey("g");
    expect(handler).not.toHaveBeenCalled();
    dispatchKey("d");
    expect(handler).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("disarms after the 800ms window so a late follower does not fire", () => {
    vi.useFakeTimers();
    const handler = vi.fn();
    hotkey.register("g d", handler);
    dispatchKey("g");
    vi.advanceTimersByTime(801);
    dispatchKey("d");
    expect(handler).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("disarms when the follower does not match (no fall-through fire)", () => {
    const handler = vi.fn();
    hotkey.register("g d", handler);
    dispatchKey("g");
    dispatchKey("x"); // wrong follower
    dispatchKey("d"); // late "d" should now NOT fire
    expect(handler).not.toHaveBeenCalled();
  });
});

describe("hotkey — input focus guard", () => {
  it("skips bindings by default when focus is inside an <input>", () => {
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    const handler = vi.fn();
    hotkey.register("?", handler);
    dispatchKey("?");
    expect(handler).not.toHaveBeenCalled();
  });

  it("fires bindings with allowInInput=true even when typing in an input", () => {
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    const handler = vi.fn();
    hotkey.register("Mod+Enter", handler, {allowInInput: true});
    dispatchKey("Enter", {metaKey: true});
    dispatchKey("Enter", {ctrlKey: true});
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("treats [contenteditable] as input-like", () => {
    const ce = document.createElement("div");
    ce.setAttribute("contenteditable", "true");
    document.body.appendChild(ce);
    ce.focus();
    const handler = vi.fn();
    hotkey.register("Escape", handler);
    dispatchKey("Escape");
    expect(handler).not.toHaveBeenCalled();
  });
});

describe("hotkey — dispose", () => {
  it("unregisters the binding so subsequent presses do not fire", () => {
    const handler = vi.fn();
    const dispose = hotkey.register("Escape", handler);
    dispatchKey("Escape");
    dispose();
    dispatchKey("Escape");
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("uninstalls the doc listener once the last binding is disposed", () => {
    const dispose = hotkey.register("Escape", vi.fn());
    expect(hotkey.hasBindings()).toBe(true);
    dispose();
    expect(hotkey.hasBindings()).toBe(false);
  });
});

describe("hotkey — multiple handlers, FIFO", () => {
  it("fires the first-registered binding and stops when it does not return false", () => {
    const a = vi.fn(() => undefined);
    const b = vi.fn(() => undefined);
    hotkey.register("Escape", a);
    hotkey.register("Escape", b);
    dispatchKey("Escape");
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveBeenCalled();
  });
});
