/**
 * @vitest-environment happy-dom
 *
 * KanCard multi-select checkbox — emit "select-toggle" event on checkbox
 * change OR on Ctrl/Cmd/Shift + card click. Activate event should not fire
 * when the user is interacting with the checkbox.
 */

import {beforeEach, describe, expect, it, vi} from "vitest";
import {KanCard} from "../KanCard";
import type {
  KanCardActivateDetail,
  KanCardSelectToggleDetail
} from "../KanCard";

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
});

describe("KanCard — multi-select checkbox", () => {
  it("ready entry renders a selection checkbox", () => {
    new KanCard(host, {
      id: "e-1",
      kind: "entry",
      title: "ready entry",
      state: "ready",
      domain: "senior-life",
      updatedAt: new Date().toISOString()
    });
    expect(
      host.querySelector("[data-role='select-toggle']")
    ).not.toBeNull();
  });

  it("failed entry renders a selection checkbox", () => {
    new KanCard(host, {
      id: "e-2",
      kind: "entry",
      title: "failed entry",
      state: "failed",
      domain: "senior-life",
      updatedAt: new Date().toISOString()
    });
    expect(
      host.querySelector("[data-role='select-toggle']")
    ).not.toBeNull();
  });

  it("running job does NOT render a selection checkbox", () => {
    new KanCard(host, {
      id: "j-1",
      kind: "job",
      title: "running job",
      state: "running",
      domain: "senior-life",
      updatedAt: new Date().toISOString()
    });
    expect(host.querySelector("[data-role='select-toggle']")).toBeNull();
  });

  it("topic card does NOT render a selection checkbox", () => {
    new KanCard(host, {
      id: "t-1",
      kind: "topic",
      title: "topic",
      state: "pending",
      domain: "senior-life",
      updatedAt: new Date().toISOString()
    });
    expect(host.querySelector("[data-role='select-toggle']")).toBeNull();
  });

  it("selected=true reflects in data-selected + aria-selected + checked state", () => {
    new KanCard(host, {
      id: "e-1",
      kind: "entry",
      title: "ready entry",
      state: "ready",
      domain: "senior-life",
      updatedAt: new Date().toISOString(),
      selected: true
    });
    const article = host.querySelector<HTMLElement>(".kan-card")!;
    expect(article.dataset.selected).toBe("true");
    expect(article.getAttribute("aria-selected")).toBe("true");
    const cb = host.querySelector<HTMLInputElement>("[data-role='select-toggle']")!;
    expect(cb.checked).toBe(true);
  });

  it("checkbox change emits select-toggle, NOT activate", () => {
    const card = new KanCard(host, {
      id: "e-1",
      kind: "entry",
      title: "ready entry",
      state: "ready",
      domain: "senior-life",
      updatedAt: new Date().toISOString()
    });
    const onSelect = vi.fn();
    const onActivate = vi.fn();
    card.addEventListener("select-toggle", (ev) =>
      onSelect((ev as CustomEvent<KanCardSelectToggleDetail>).detail)
    );
    card.addEventListener("activate", (ev) =>
      onActivate((ev as CustomEvent<KanCardActivateDetail>).detail)
    );
    const cb = host.querySelector<HTMLInputElement>("[data-role='select-toggle']")!;
    cb.checked = true;
    cb.dispatchEvent(new Event("change"));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0]).toMatchObject({
      id: "e-1",
      kind: "entry",
      state: "ready",
      selected: true,
      additive: true
    });
    expect(onActivate).not.toHaveBeenCalled();
  });

  it("Shift+click on the card body emits select-toggle (not activate)", () => {
    const card = new KanCard(host, {
      id: "e-1",
      kind: "entry",
      title: "ready entry",
      state: "ready",
      domain: "senior-life",
      updatedAt: new Date().toISOString()
    });
    const onSelect = vi.fn();
    const onActivate = vi.fn();
    card.addEventListener("select-toggle", (ev) =>
      onSelect((ev as CustomEvent<KanCardSelectToggleDetail>).detail)
    );
    card.addEventListener("activate", () => onActivate());
    const title = host.querySelector<HTMLElement>(".kan-card__title")!;
    title.dispatchEvent(
      new MouseEvent("click", {bubbles: true, shiftKey: true})
    );
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onActivate).not.toHaveBeenCalled();
  });

  it("plain card body click still triggers activate (not select-toggle)", () => {
    const card = new KanCard(host, {
      id: "e-1",
      kind: "entry",
      title: "ready entry",
      state: "ready",
      domain: "senior-life",
      updatedAt: new Date().toISOString()
    });
    const onSelect = vi.fn();
    const onActivate = vi.fn();
    card.addEventListener("select-toggle", () => onSelect());
    card.addEventListener("activate", () => onActivate());
    const title = host.querySelector<HTMLElement>(".kan-card__title")!;
    title.click();
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
