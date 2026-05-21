/**
 * @vitest-environment happy-dom
 *
 * OverviewTab — banner + status-driven actions + timeline.
 */

import {beforeEach, describe, expect, it, vi} from "vitest";

import {OverviewTab, type OverviewTabProps} from "../OverviewTab";
import type {ClientEntry} from "../../../../types/api";

let host: HTMLElement;

const mkEntry = (overrides: Partial<ClientEntry> = {}): ClientEntry => ({
  id: "entry-1",
  topicId: "topic-1",
  status: "ready",
  scheduledAt: null,
  updatedAt: "2026-05-14T12:00:00.000Z",
  runId: "job-1",
  metadata: null,
  ...overrides
});

const baseProps = (overrides: Partial<OverviewTabProps> = {}): OverviewTabProps => ({
  entry: mkEntry(),
  job: null,
  title: "示例标题",
  autoFixCount: 0,
  tier: "S",
  ...overrides
});

beforeEach(() => {
  host = document.createElement("div");
});

describe("OverviewTab — banner visibility", () => {
  it("hides the banner when autoFixCount === 0", () => {
    new OverviewTab(host, baseProps({autoFixCount: 0}));
    expect(host.querySelector(".overview-tab__banner")).toBeNull();
  });

  it("shows the banner when autoFixCount > 0", () => {
    new OverviewTab(host, baseProps({autoFixCount: 5}));
    const banner = host.querySelector(".overview-tab__banner");
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toContain("AI 已自动修复 5 项");
  });
});

describe("OverviewTab — action buttons by status", () => {
  it("ready → renders 'schedule-approve' button", () => {
    new OverviewTab(host, baseProps({entry: mkEntry({status: "ready"})}));
    const btn = host.querySelector<HTMLButtonElement>(
      "[data-action='schedule-approve']"
    );
    expect(btn).not.toBeNull();
    expect(btn?.textContent?.trim()).toContain("通过 → 排期");
  });

  it("scheduled → renders 'go-publish' button", () => {
    new OverviewTab(host, baseProps({entry: mkEntry({status: "scheduled"})}));
    expect(
      host.querySelector("[data-action='go-publish']")
    ).not.toBeNull();
  });

  it("failed → renders retry / revive / abandon buttons", () => {
    new OverviewTab(host, baseProps({entry: mkEntry({status: "failed"})}));
    expect(host.querySelector("[data-action='retry']")).not.toBeNull();
    expect(host.querySelector("[data-action='revive']")).not.toBeNull();
    expect(host.querySelector("[data-action='abandon']")).not.toBeNull();
  });

  it("published → renders view-analytics button", () => {
    new OverviewTab(host, baseProps({entry: mkEntry({status: "published"})}));
    expect(
      host.querySelector("[data-action='view-analytics']")
    ).not.toBeNull();
  });
});

describe("OverviewTab — action click dispatches custom event", () => {
  it("clicking 'schedule-approve' dispatches an 'action' event", () => {
    const tab = new OverviewTab(host, baseProps({entry: mkEntry({status: "ready"})}));
    const onAction = vi.fn();
    tab.addEventListener("action", (e) => onAction((e as CustomEvent).detail));
    host
      .querySelector<HTMLButtonElement>("[data-action='schedule-approve']")
      ?.click();
    expect(onAction).toHaveBeenCalledWith({action: "schedule-approve"});
  });
});

describe("OverviewTab — timeline reflects status progression", () => {
  it("status=scheduled marks first 4 steps as reached", () => {
    new OverviewTab(host, baseProps({entry: mkEntry({status: "scheduled"})}));
    const reached = host.querySelectorAll<HTMLElement>(
      ".overview-tab__step[data-reached='true']"
    );
    expect(reached.length).toBe(4);
    const current = host.querySelector<HTMLElement>(
      ".overview-tab__step[data-current='true']"
    );
    expect(current?.dataset.step).toBe("scheduled");
  });
});
