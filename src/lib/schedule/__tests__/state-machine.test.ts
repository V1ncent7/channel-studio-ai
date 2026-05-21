import {describe, it, expect} from "vitest";
import {canTransition, assertTransition, isTerminal, IN_FLIGHT_STATUSES} from "../state-machine";

describe("state-machine", () => {
  it("allows canonical happy path", () => {
    expect(canTransition("pending", "generating")).toBe(true);
    expect(canTransition("generating", "ready")).toBe(true);
    expect(canTransition("ready", "publishing")).toBe(true);
    expect(canTransition("publishing", "published")).toBe(true);
  });

  it("allows failure from any in-flight state", () => {
    expect(canTransition("pending", "failed")).toBe(true);
    expect(canTransition("generating", "failed")).toBe(true);
    expect(canTransition("ready", "failed")).toBe(true);
    expect(canTransition("publishing", "failed")).toBe(true);
  });

  it("allows retry from failed back to pending", () => {
    expect(canTransition("failed", "pending")).toBe(true);
  });

  it("treats published as terminal", () => {
    expect(isTerminal("published")).toBe(true);
    expect(canTransition("published", "pending")).toBe(false);
    expect(canTransition("published", "generating")).toBe(false);
  });

  it("rejects skipping steps", () => {
    expect(canTransition("pending", "published")).toBe(false);
    expect(canTransition("pending", "publishing")).toBe(false);
    expect(() => assertTransition("pending", "published")).toThrow();
  });

  it("IN_FLIGHT_STATUSES captures mid-pipeline states", () => {
    expect(IN_FLIGHT_STATUSES.has("generating")).toBe(true);
    expect(IN_FLIGHT_STATUSES.has("ready")).toBe(true);
    expect(IN_FLIGHT_STATUSES.has("publishing")).toBe(true);
    expect(IN_FLIGHT_STATUSES.has("pending")).toBe(false);
    expect(IN_FLIGHT_STATUSES.has("published")).toBe(false);
  });
});
