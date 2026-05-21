/**
 * @vitest-environment happy-dom
 *
 * BatchActionBar — bottom-center floating bar for batch operations.
 *
 * Covers:
 *   - state="ready" renders 通过 + 驳回 (no 复活/放弃)
 *   - state="failed" renders 复活 + 永久放弃 (no 通过)
 *   - empty ids list renders nothing
 *   - clicking an action emits `action` with the ids + state
 *   - clicking close emits `clear`
 *   - destructive abandon requires confirm()
 *   - count label updates with ids length on update()
 */

import {beforeEach, describe, expect, it, vi} from "vitest";
import {BatchActionBar} from "../BatchActionBar";
import type {BatchActionDetail} from "../BatchActionBar";

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
});

describe("BatchActionBar — render", () => {
  it("ready state renders 通过 + 驳回 buttons", () => {
    new BatchActionBar(host, {ids: ["e-1", "e-2"], state: "ready"});
    const labels = Array.from(
      host.querySelectorAll<HTMLElement>(".batch-action-bar__btn")
    ).map((b) => b.textContent?.trim());
    expect(labels).toContain("通过");
    expect(labels).toContain("驳回");
    expect(labels).not.toContain("复活");
  });

  it("failed state renders 复活 + 永久放弃 buttons", () => {
    new BatchActionBar(host, {ids: ["e-1"], state: "failed"});
    const labels = Array.from(
      host.querySelectorAll<HTMLElement>(".batch-action-bar__btn")
    ).map((b) => b.textContent?.trim());
    expect(labels).toContain("复活");
    expect(labels).toContain("永久放弃");
    expect(labels).not.toContain("通过");
  });

  it("empty ids list renders nothing", () => {
    new BatchActionBar(host, {ids: [], state: "ready"});
    expect(host.querySelector(".batch-action-bar")).toBeNull();
  });

  it("count label reflects ids length", () => {
    new BatchActionBar(host, {ids: ["a", "b", "c"], state: "ready"});
    const count = host.querySelector<HTMLElement>(".batch-action-bar__count");
    expect(count?.textContent).toContain("3");
  });

  it("update() re-renders with new ids count", () => {
    const bar = new BatchActionBar(host, {ids: ["a"], state: "ready"});
    bar.update({ids: ["a", "b", "c", "d", "e"], state: "ready"});
    const count = host.querySelector<HTMLElement>(".batch-action-bar__count");
    expect(count?.textContent).toContain("5");
  });

  it("update() to empty ids tears down the bar DOM", () => {
    const bar = new BatchActionBar(host, {ids: ["a"], state: "ready"});
    bar.update({ids: [], state: "ready"});
    expect(host.querySelector(".batch-action-bar")).toBeNull();
  });
});

describe("BatchActionBar — events", () => {
  it("clicking 通过 emits action with action='approve' and the ids", () => {
    const bar = new BatchActionBar(host, {
      ids: ["e-1", "e-2"],
      state: "ready"
    });
    const onAction = vi.fn();
    bar.addEventListener("action", (ev) =>
      onAction((ev as CustomEvent<BatchActionDetail>).detail)
    );
    const approveBtn = Array.from(
      host.querySelectorAll<HTMLButtonElement>(".batch-action-bar__btn")
    ).find((b) => b.textContent?.includes("通过"));
    approveBtn!.click();
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction.mock.calls[0][0]).toEqual({
      action: "approve",
      ids: ["e-1", "e-2"],
      state: "ready"
    });
  });

  it("clicking close button emits clear", () => {
    const bar = new BatchActionBar(host, {ids: ["e-1"], state: "ready"});
    const onClear = vi.fn();
    bar.addEventListener("clear", () => onClear());
    const closeBtn = host.querySelector<HTMLButtonElement>(
      ".batch-action-bar__close"
    );
    closeBtn!.click();
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("abandon action requires confirm() and aborts on cancel", () => {
    const bar = new BatchActionBar(host, {ids: ["e-1"], state: "failed"});
    const onAction = vi.fn();
    bar.addEventListener("action", (ev) =>
      onAction((ev as CustomEvent<BatchActionDetail>).detail)
    );
    const originalConfirm = window.confirm;
    window.confirm = vi.fn().mockReturnValue(false);
    try {
      const abandonBtn = Array.from(
        host.querySelectorAll<HTMLButtonElement>(".batch-action-bar__btn")
      ).find((b) => b.textContent?.includes("永久放弃"));
      abandonBtn!.click();
      expect(onAction).not.toHaveBeenCalled();
    } finally {
      window.confirm = originalConfirm;
    }
  });

  it("abandon emits action when confirm returns true", () => {
    const bar = new BatchActionBar(host, {
      ids: ["e-1", "e-2"],
      state: "failed"
    });
    const onAction = vi.fn();
    bar.addEventListener("action", (ev) =>
      onAction((ev as CustomEvent<BatchActionDetail>).detail)
    );
    const originalConfirm = window.confirm;
    window.confirm = vi.fn().mockReturnValue(true);
    try {
      const abandonBtn = Array.from(
        host.querySelectorAll<HTMLButtonElement>(".batch-action-bar__btn")
      ).find((b) => b.textContent?.includes("永久放弃"));
      abandonBtn!.click();
      expect(onAction).toHaveBeenCalledTimes(1);
      expect(onAction.mock.calls[0][0]).toMatchObject({
        action: "abandon",
        state: "failed"
      });
    } finally {
      window.confirm = originalConfirm;
    }
  });
});
