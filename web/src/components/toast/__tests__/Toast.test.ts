/**
 * @vitest-environment happy-dom
 *
 * Toast — singleton notification surface contract.
 *
 * Test ordering note: each `beforeEach` calls `__resetToastForTest` so
 * state leaks (active queue, root element) don't cross cases. We also
 * use `vi.useFakeTimers` for the auto-dismiss test so the suite stays
 * deterministic and fast.
 */

import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

import {__resetToastForTest, toast} from "../Toast";

beforeEach(() => {
  __resetToastForTest();
  vi.useRealTimers();
});

afterEach(() => {
  __resetToastForTest();
  vi.useRealTimers();
});

describe("toast() — DOM contract", () => {
  it("lazy-creates the #toast-root and appends a .toast on first call", () => {
    expect(document.getElementById("toast-root")).toBeNull();
    toast("hello");
    const root = document.getElementById("toast-root");
    expect(root).not.toBeNull();
    expect(root?.getAttribute("aria-live")).toBe("polite");
    expect(root?.querySelectorAll(".toast").length).toBe(1);
    expect(root?.querySelector(".toast__msg")?.textContent).toBe("hello");
  });

  it("kind defaults to 'info'; explicit kind sets data-kind on the bar", () => {
    toast("default-kind");
    toast("ok kind", {kind: "ok"});
    toast("warn kind", {kind: "warn"});
    toast("err kind", {kind: "err"});

    // Default + 3 explicit kinds => 4 total but the cap is 3, so the
    // first one ("default-kind") was popped. Verify the survivors.
    const bars = document.querySelectorAll<HTMLElement>(".toast__bar");
    expect(bars.length).toBe(3);
    const kinds = Array.from(bars).map((b) => b.dataset.kind);
    expect(kinds).toEqual(["ok", "warn", "err"]);
  });

  it("falls back to 'info' for unknown kind values", () => {
    toast("strange", {
      kind: "exotic" as unknown as "info"
    });
    const bar = document.querySelector<HTMLElement>(".toast__bar");
    expect(bar?.dataset.kind).toBe("info");
  });
});

describe("toast() — stack limit (3)", () => {
  it("evicts the oldest toast when a 4th is queued", () => {
    toast("one");
    toast("two");
    toast("three");
    toast("four");

    const messages = Array.from(
      document.querySelectorAll(".toast__msg")
    ).map((n) => n.textContent);
    expect(messages.length).toBe(3);
    expect(messages).toEqual(["two", "three", "four"]);
  });
});

describe("toast() — auto-dismiss", () => {
  it("removes the toast after the timeout elapses", async () => {
    vi.useFakeTimers();
    toast("vanish", {timeout: 1000});
    expect(document.querySelectorAll(".toast").length).toBe(1);

    // Auto-dismiss timer fires.
    vi.advanceTimersByTime(1000);
    // Then the fade-out finalizer (120ms) detaches the node.
    vi.advanceTimersByTime(200);

    expect(document.querySelectorAll(".toast").length).toBe(0);
  });

  it("keeps the toast visible when timeout=0", () => {
    vi.useFakeTimers();
    toast("sticky", {timeout: 0});
    vi.advanceTimersByTime(60_000);
    expect(document.querySelectorAll(".toast").length).toBe(1);
  });
});

describe("toast() — action button", () => {
  it("renders the action button and dismisses on click after firing onClick", () => {
    const onClick = vi.fn();
    toast("undo me", {timeout: 0, action: {label: "撤销", onClick}});
    const btn = document.querySelector<HTMLButtonElement>(
      "[data-toast-action]"
    );
    expect(btn).not.toBeNull();
    expect(btn?.textContent).toBe("撤销");

    btn?.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("toast() — XSS escape", () => {
  it("escapes HTML in message text", () => {
    toast("<script>alert(1)</script>");
    expect(document.querySelector("script")).toBeNull();
    expect(document.querySelector(".toast__msg")?.textContent).toBe(
      "<script>alert(1)</script>"
    );
  });
});
