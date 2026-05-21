/**
 * @vitest-environment happy-dom
 *
 * StatusDot — covers the 3 representative state buckets, both sizes, and
 * the pulse on/off toggle. We don't enumerate all 12 states (the colour
 * mapping is enforced by CSS attribute selectors; one test per group is
 * enough to lock the contract).
 */

import {beforeEach, describe, expect, it} from "vitest";

import {StatusDot} from "../StatusDot";
import type {StateId} from "../../../types/index";

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
});

describe("StatusDot — state attribute is mirrored to data-state", () => {
  it.each<StateId>([
    "pending",
    "running",
    "succeeded",
    "failed"
  ])("state=%s renders data-state correctly", (state) => {
    new StatusDot(host, {state});
    expect(
      host.querySelector<HTMLElement>(".status-dot")?.dataset.state
    ).toBe(state);
  });
});

describe("StatusDot — size variants", () => {
  it("defaults to size='md'", () => {
    new StatusDot(host, {state: "queued"});
    expect(
      host.querySelector<HTMLElement>(".status-dot")?.dataset.size
    ).toBe("md");
  });

  it("respects size='sm'", () => {
    new StatusDot(host, {state: "queued", size: "sm"});
    expect(
      host.querySelector<HTMLElement>(".status-dot")?.dataset.size
    ).toBe("sm");
  });
});

describe("StatusDot — pulse toggle", () => {
  it("does not set pulse attribute when prop is omitted", () => {
    new StatusDot(host, {state: "running"});
    expect(
      host.querySelector<HTMLElement>(".status-dot")?.dataset.pulse
    ).toBe("false");
  });

  it("sets data-pulse='true' when pulse is true", () => {
    new StatusDot(host, {state: "running", pulse: true});
    expect(
      host.querySelector<HTMLElement>(".status-dot")?.dataset.pulse
    ).toBe("true");
  });
});

describe("StatusDot — defensive coercion", () => {
  it("falls back to 'pending' for unknown state strings", () => {
    new StatusDot(host, {
      state: "exotic" as unknown as StateId
    });
    expect(
      host.querySelector<HTMLElement>(".status-dot")?.dataset.state
    ).toBe("pending");
  });

  it("attaches role='img' + aria-label so the dot is screen-reader audible", () => {
    new StatusDot(host, {state: "succeeded"});
    const dot = host.querySelector<HTMLElement>(".status-dot");
    expect(dot?.getAttribute("role")).toBe("img");
    expect(dot?.getAttribute("aria-label")).toContain("succeeded");
  });
});
