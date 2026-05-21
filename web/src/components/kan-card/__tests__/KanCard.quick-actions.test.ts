/**
 * @vitest-environment happy-dom
 *
 * KanCard hover quick-actions — emit "quick-action" event on inline
 * button click, not "activate".
 *
 * The actions are always in the DOM (hidden by CSS), so we can click
 * them in jsdom even without a real hover.
 */

import {beforeEach, describe, expect, it, vi} from "vitest";
import {KanCard} from "../KanCard";
import type {
  KanCardActivateDetail,
  KanCardQuickActionDetail
} from "../KanCard";

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
});

describe("KanCard — hover quick-actions", () => {
  it("ready entry renders approve + reject inline buttons", () => {
    new KanCard(host, {
      id: "e-1",
      kind: "entry",
      title: "ready entry",
      state: "ready",
      domain: "senior-life",
      updatedAt: new Date().toISOString()
    });
    const approve = host.querySelector("[data-quick-action='approve']");
    const reject = host.querySelector("[data-quick-action='reject']");
    expect(approve).not.toBeNull();
    expect(reject).not.toBeNull();
  });

  it("failed entry renders revive + abandon inline buttons", () => {
    new KanCard(host, {
      id: "e-2",
      kind: "entry",
      title: "failed entry",
      state: "failed",
      domain: "senior-life",
      updatedAt: new Date().toISOString()
    });
    const revive = host.querySelector("[data-quick-action='revive']");
    const abandon = host.querySelector("[data-quick-action='abandon']");
    expect(revive).not.toBeNull();
    expect(abandon).not.toBeNull();
  });

  it("non-actionable state (running) renders NO quick-actions", () => {
    new KanCard(host, {
      id: "j-1",
      kind: "job",
      title: "running job",
      state: "running",
      domain: "senior-life",
      updatedAt: new Date().toISOString()
    });
    expect(host.querySelector("[data-quick-action]")).toBeNull();
  });

  it("clicking approve emits quick-action with action='approve' (not activate)", () => {
    const card = new KanCard(host, {
      id: "e-1",
      kind: "entry",
      title: "ready entry",
      state: "ready",
      domain: "senior-life",
      updatedAt: new Date().toISOString()
    });
    const onActivate = vi.fn();
    const onQuickAction = vi.fn();
    card.addEventListener("activate", (ev) =>
      onActivate((ev as CustomEvent<KanCardActivateDetail>).detail)
    );
    card.addEventListener("quick-action", (ev) =>
      onQuickAction((ev as CustomEvent<KanCardQuickActionDetail>).detail)
    );
    const approveBtn = host.querySelector<HTMLButtonElement>(
      "[data-quick-action='approve']"
    );
    approveBtn!.click();
    expect(onQuickAction).toHaveBeenCalledTimes(1);
    expect(onQuickAction.mock.calls[0][0]).toEqual({
      id: "e-1",
      kind: "entry",
      action: "approve"
    });
    expect(onActivate).not.toHaveBeenCalled();
  });

  it("clicking outside the quick-action buttons still triggers activate", () => {
    const card = new KanCard(host, {
      id: "e-1",
      kind: "entry",
      title: "ready entry",
      state: "ready",
      domain: "senior-life",
      updatedAt: new Date().toISOString()
    });
    const onActivate = vi.fn();
    card.addEventListener("activate", (ev) =>
      onActivate((ev as CustomEvent<KanCardActivateDetail>).detail)
    );
    const title = host.querySelector<HTMLElement>(".kan-card__title");
    title!.click();
    expect(onActivate).toHaveBeenCalledTimes(1);
  });

  it("clicking abandon emits the abandon action", () => {
    const card = new KanCard(host, {
      id: "e-2",
      kind: "entry",
      title: "failed entry",
      state: "failed",
      domain: "senior-life",
      updatedAt: new Date().toISOString()
    });
    const onQuickAction = vi.fn();
    card.addEventListener("quick-action", (ev) =>
      onQuickAction((ev as CustomEvent<KanCardQuickActionDetail>).detail)
    );
    const btn = host.querySelector<HTMLButtonElement>(
      "[data-quick-action='abandon']"
    );
    btn!.click();
    expect(onQuickAction.mock.calls[0][0].action).toBe("abandon");
  });
});
