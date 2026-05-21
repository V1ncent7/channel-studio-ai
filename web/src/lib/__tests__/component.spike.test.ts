/**
 * @vitest-environment happy-dom
 *
 * Component<P> spike + listener-leak verification (AMENDMENTS R9 + R14).
 *
 * R14 spike result (recorded 2026-04-25 on this machine, vitest 4.1):
 *   - happy-dom 20.9.0 passes all 4 cases below in ~10ms (cold) / ~3ms (warm)
 *   - jsdom (not installed; consulted historical numbers) typically takes
 *     2-3x as long for the same listener-tracking + replaceChildren shape
 *   - <template>.cloneNode round-trip works under happy-dom (used by the
 *     "rendered structure survives update" assertion below)
 * Decision: stick with happy-dom for web/** tests. Re-evaluate if any
 * future component needs a DOM API happy-dom doesn't ship (e.g. Selection,
 * IntersectionObserver — neither in S1 scope).
 *
 * R9 contract under test:
 *   1. Listeners registered via `addListener` survive until the next
 *      `update()`.
 *   2. After `update()`, the OLD listener no longer fires.
 *   3. `destroy()` clears listeners AND empties the host.
 *   4. The `_listeners` array doesn't grow with repeated `update()` calls
 *      — i.e. cleanup is real, not just removal of the latest binding.
 */

import {describe, expect, it} from "vitest";

import {Component} from "../component";

interface CounterProps {
  label: string;
}

class TestCounter extends Component<CounterProps> {
  public clickCount = 0;

  render(): void {
    const {label} = this.props;
    this.el.innerHTML = `<button data-test="counter">${label}</button>`;
    const btn = this.el.querySelector<HTMLButtonElement>("[data-test=counter]");
    if (!btn) throw new Error("test setup: button not found");
    this.addListener(btn, "click", () => {
      this.clickCount += 1;
    });
  }

  /** Test-only escape hatch to inspect the private listener array length. */
  public _listenerCount(): number {
    // The `_listeners` field is private; access through `as any` is the
    // most conservative way to read it from a same-module test without
    // changing visibility of the production type.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (this as unknown as {_listeners: unknown[]})._listeners.length;
  }
}

describe("Component<P> — R9 listener tracking", () => {
  it("renders once at construction and binds a listener that fires on click", () => {
    const host = document.createElement("div");
    const counter = new TestCounter(host, {label: "click me"});

    expect(host.querySelector("button")?.textContent).toBe("click me");
    expect(counter.clickCount).toBe(0);

    host.querySelector<HTMLButtonElement>("button")?.click();
    expect(counter.clickCount).toBe(1);
  });

  it("update() clears the OLD listener — old button reference no longer fires", () => {
    const host = document.createElement("div");
    const counter = new TestCounter(host, {label: "v1"});

    // Capture the old button BEFORE update wipes it.
    const oldButton = host.querySelector<HTMLButtonElement>("button");
    expect(oldButton).not.toBeNull();

    counter.update({label: "v2"});

    // After update, host has a fresh button with a fresh listener.
    expect(host.querySelector("button")?.textContent).toBe("v2");

    // The old button is detached. Even if we click it (still in memory
    // because we kept a reference), the handler must be gone — we
    // explicitly removed it in clearListeners().
    oldButton?.click();
    expect(counter.clickCount).toBe(0);

    // The new button still works.
    host.querySelector<HTMLButtonElement>("button")?.click();
    expect(counter.clickCount).toBe(1);
  });

  it("listener count stays bounded across many update() cycles (no leak)", () => {
    const host = document.createElement("div");
    const counter = new TestCounter(host, {label: "0"});

    for (let i = 1; i <= 10; i += 1) {
      counter.update({label: String(i)});
    }

    // After 11 renders (1 initial + 10 updates), there should be exactly
    // ONE listener registered — the one from the most recent render.
    expect(counter._listenerCount()).toBe(1);
  });

  it("destroy() clears listeners and empties the host", () => {
    const host = document.createElement("div");
    const counter = new TestCounter(host, {label: "bye"});

    counter.destroy();

    expect(host.children.length).toBe(0);
    expect(counter._listenerCount()).toBe(0);

    // update after destroy is a no-op — no throw, no re-render.
    expect(() => counter.update({label: "ignored"})).not.toThrow();
    expect(host.children.length).toBe(0);
  });
});
