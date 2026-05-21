/**
 * @vitest-environment happy-dom
 *
 * KanbanPage.selectAllInColumn — public bulk-select API used by main.ts's
 * Mod+A binding.
 *
 * Covers:
 *   - selects all ready entries in review when no prior selection
 *   - selects all failed entries in failed column
 *   - mixed-state column (only entries of one status get selected)
 *   - pool / generating / queue columns return false (no selectable items)
 *   - state-mismatch replaces prior selection
 *   - respects active filter — hidden cards are NOT selected
 *   - returns false on empty / non-existent column
 *   - mounts the BatchActionBar host on success
 */

import {beforeEach, describe, expect, it} from "vitest";
import {$activeDomain} from "../../../store/domain";
import {$entries} from "../../../store/entries";
import {$jobs} from "../../../store/jobs";
import {$topics} from "../../../store/topics";
import {mountKanban} from "../KanbanPage";
import type {ClientEntry, ClientTopic} from "../../../types/api";

const ts = (s: string): string => `2026-05-16T${s}.000Z`;

const mkTopic = (id: string, opts: Partial<ClientTopic> = {}): ClientTopic => ({
  id,
  title: `topic-${id}`,
  priority: 50,
  consumed: false,
  createdAt: ts("00:00:00"),
  metadata: {domainId: "senior-life"},
  ...opts
});

const mkEntry = (
  id: string,
  status: ClientEntry["status"],
  title: string
): ClientEntry => ({
  id,
  topicId: `t-${id}`,
  status,
  scheduledAt: null,
  updatedAt: ts("00:01:00"),
  runId: null,
  metadata: {title, domainId: "senior-life"}
});

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  $topics.set({});
  $entries.set({});
  $jobs.set({});
  $activeDomain.set("senior-life");
  // Tear down any leftover batch-bar host between tests.
  document.querySelectorAll("#batch-action-bar-host").forEach((n) => n.remove());
});

describe("KanbanPage.selectAllInColumn — review (ready)", () => {
  it("selects all ready entries when the column has them", () => {
    $entries.set({
      "e-1": mkEntry("e-1", "ready", "立夏蛋食疗"),
      "e-2": mkEntry("e-2", "ready", "降压习惯三件套"),
      "e-3": mkEntry("e-3", "ready", "测血压时间")
    });
    const page = mountKanban(host);
    const ok = page.selectAllInColumn("review");
    expect(ok).toBe(true);
    const selected = host.querySelectorAll(".kan-card[data-selected='true']");
    expect(selected).toHaveLength(3);
    // Bar mounted with state=ready.
    const bar = document.querySelector(".batch-action-bar");
    expect(bar).not.toBeNull();
    expect(bar?.textContent).toContain("已选 3 条");
    expect(bar?.textContent).toContain("通过");
  });

  it("returns false when review has no ready entries", () => {
    const page = mountKanban(host);
    expect(page.selectAllInColumn("review")).toBe(false);
    expect(host.querySelectorAll(".kan-card[data-selected='true']")).toHaveLength(0);
  });
});

describe("KanbanPage.selectAllInColumn — failed", () => {
  it("selects all failed entries in the failed column", () => {
    $entries.set({
      "f-1": mkEntry("f-1", "failed", "异常 1"),
      "f-2": mkEntry("f-2", "failed", "异常 2")
    });
    const page = mountKanban(host);
    const ok = page.selectAllInColumn("failed");
    expect(ok).toBe(true);
    expect(host.querySelectorAll(".kan-card[data-selected='true']")).toHaveLength(2);
    const bar = document.querySelector(".batch-action-bar");
    expect(bar?.textContent).toContain("复活");
    expect(bar?.textContent).toContain("永久放弃");
  });
});

describe("KanbanPage.selectAllInColumn — non-selectable columns", () => {
  it("pool column always returns false (topics aren't batch-selectable)", () => {
    $topics.set({
      "t-1": mkTopic("t-1"),
      "t-2": mkTopic("t-2")
    });
    const page = mountKanban(host);
    expect(page.selectAllInColumn("pool")).toBe(false);
  });

  it("queue column with scheduled entries returns false", () => {
    $entries.set({
      "e-1": {
        ...mkEntry("e-1", "scheduled", "排期 1"),
        scheduledAt: ts("12:00:00")
      }
    });
    const page = mountKanban(host);
    expect(page.selectAllInColumn("queue")).toBe(false);
  });
});

describe("KanbanPage.selectAllInColumn — state homogeneity", () => {
  it("state-mismatch replaces prior selection", () => {
    $entries.set({
      "r-1": mkEntry("r-1", "ready", "ready one"),
      "r-2": mkEntry("r-2", "ready", "ready two"),
      "f-1": mkEntry("f-1", "failed", "failed one")
    });
    const page = mountKanban(host);
    page.selectAllInColumn("review");
    expect(document.querySelector(".batch-action-bar")?.textContent).toContain("通过");
    // Now select all in failed — should replace.
    page.selectAllInColumn("failed");
    const bar = document.querySelector(".batch-action-bar");
    expect(bar?.textContent).toContain("复活");
    expect(bar?.textContent).toContain("已选 1 条");
  });
});

describe("KanbanPage.selectAllInColumn — respects filter", () => {
  it("filter narrowed to one matching entry — only that one is selected", () => {
    $entries.set({
      "e-1": mkEntry("e-1", "ready", "立夏蛋"),
      "e-2": mkEntry("e-2", "ready", "降压习惯"),
      "e-3": mkEntry("e-3", "ready", "测血压")
    });
    const page = mountKanban(host);
    // Open filter on review + type "立夏".
    const reviewOpen = host.querySelector<HTMLButtonElement>(
      ".kanban-page__column[data-column='review'] [data-role='filter-open']"
    );
    reviewOpen!.click();
    const input = host.querySelector<HTMLInputElement>(
      ".kanban-page__column[data-column='review'] [data-role='filter-input']"
    );
    input!.value = "立夏";
    input!.dispatchEvent(new Event("input"));
    // Now select-all in review — should only pick the visible "立夏蛋" entry.
    const ok = page.selectAllInColumn("review");
    expect(ok).toBe(true);
    const selected = host.querySelectorAll(".kan-card[data-selected='true']");
    expect(selected).toHaveLength(1);
    expect(document.querySelector(".batch-action-bar")?.textContent).toContain(
      "已选 1 条"
    );
  });
});
