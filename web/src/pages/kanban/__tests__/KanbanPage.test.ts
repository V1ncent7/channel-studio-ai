/**
 * @vitest-environment happy-dom
 *
 * KanbanPage — assembly + reactivity tests.
 *
 * We drive the underlying nanostores directly to avoid coupling the
 * test to the API layer. Each test resets the stores in `beforeEach`
 * so prior runs do not leak.
 */

import {beforeEach, describe, expect, it, vi} from "vitest";

import {$activeDomain} from "../../../store/domain";
import {$entries} from "../../../store/entries";
import {$jobs} from "../../../store/jobs";
import {$topics} from "../../../store/topics";

import {mountKanban} from "../KanbanPage";
import type {ClientEntry, ClientJob, ClientTopic} from "../../../types/api";

const ts = (s: string): string => `2026-04-25T${s}.000Z`;

const mkTopic = (id: string, opts: Partial<ClientTopic> = {}): ClientTopic => ({
  id,
  title: `topic-${id}`,
  priority: 50,
  consumed: false,
  createdAt: ts("00:00:00"),
  metadata: null,
  ...opts
});

const mkEntry = (
  id: string,
  status: ClientEntry["status"],
  opts: Partial<ClientEntry> = {}
): ClientEntry => ({
  id,
  topicId: opts.topicId ?? `t-${id}`,
  status,
  scheduledAt: null,
  updatedAt: ts("00:01:00"),
  runId: null,
  metadata: null,
  ...opts
});

const mkJob = (
  id: string,
  status: ClientJob["status"],
  opts: Partial<ClientJob> = {}
): ClientJob => ({
  id,
  status,
  createdAt: ts("00:02:00"),
  updatedAt: ts("00:02:00"),
  request: {topic: "x", domainId: "senior-life"},
  ...opts
});

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  $topics.set({});
  $entries.set({});
  $jobs.set({});
  $activeDomain.set("senior-life");
});

describe("KanbanPage — initial mount", () => {
  it("renders 5 ColumnHeaders with the expected labels", () => {
    mountKanban(host);
    const headers = host.querySelectorAll(".column-header");
    expect(headers).toHaveLength(5);
    const labels = Array.from(host.querySelectorAll(".column-header__label")).map(
      (n) => n.textContent
    );
    expect(labels).toEqual(["热点池", "生成管线", "待审核", "发布排期", "异常"]);
  });
});

describe("KanbanPage — re-renders on $columns change", () => {
  it("paints new cards when topics arrive after mount", () => {
    mountKanban(host);
    expect(host.querySelectorAll(".kan-card")).toHaveLength(0);
    $topics.set({
      "t-1": mkTopic("t-1", {metadata: {domainId: "senior-life"}}),
      "t-2": mkTopic("t-2", {metadata: {domainId: "senior-life"}})
    });
    // The pool column should now hold 2 cards.
    const poolCol = host.querySelector<HTMLElement>(
      "[data-column='pool']"
    );
    expect(poolCol?.querySelectorAll(".kan-card")).toHaveLength(2);
  });
});

describe("KanbanPage — __all__ shows breakdown row", () => {
  it("renders breakdown rows after switching activeDomain to __all__", () => {
    $topics.set({
      "t-1": mkTopic("t-1", {metadata: {domainId: "senior-life"}}),
      "t-2": mkTopic("t-2", {metadata: {domainId: "family-cooking"}})
    });
    mountKanban(host);
    // Single domain → no breakdown.
    expect(host.querySelector(".column-header__breakdown")).toBeNull();
    // Switch to __all__.
    $activeDomain.set("__all__");
    const poolHeader = host.querySelector<HTMLElement>(
      "[data-column='pool'] .column-header__breakdown"
    );
    expect(poolHeader).not.toBeNull();
    // Two distinct domains in pool — both rows should appear.
    expect(
      poolHeader!.querySelectorAll(".column-header__breakdown-row")
    ).toHaveLength(2);
  });
});

describe("KanbanPage — onItemActivate routes to drawer", () => {
  it("BP-7: redirects topic card clicks to legacy / with topic deep-link param", () => {
    // BP-7 (急救 sprint, product decision ①): until S3 SplitDrawer lands,
    // topic activation on the v2 shell falls through to / so the user can
    // actually do something. Assert the redirect side-effect instead of a
    // console stub.
    const originalHref = window.location.href;
    let assigned: string | null = null;
    // happy-dom allows direct .href set; capture the assignment via a getter/setter
    Object.defineProperty(window.location, "href", {
      configurable: true,
      set(v: string) {
        assigned = v;
      },
      get() {
        return originalHref;
      }
    });
    $topics.set({
      "t-click": mkTopic("t-click", {metadata: {domainId: "senior-life"}})
    });
    mountKanban(host);
    const card = host.querySelector<HTMLElement>(".kan-card");
    expect(card).not.toBeNull();
    card!.click();
    expect(assigned).toBeTruthy();
    expect(assigned).toContain("/?topic=t-click");
  });

  it("calls router.setDrawer when an entry card is clicked", async () => {
    const {router} = await import("../../../router");
    const setDrawer = vi.spyOn(router, "setDrawer").mockImplementation(() => {});
    $entries.set({
      "e-click": mkEntry("e-click", "ready", {
        metadata: {domainId: "senior-life", title: "click target"}
      })
    });
    mountKanban(host);
    const card = host.querySelector<HTMLElement>(".kan-card");
    expect(card).not.toBeNull();
    card!.click();
    expect(setDrawer).toHaveBeenCalledTimes(1);
    expect(setDrawer).toHaveBeenCalledWith({entryId: "e-click", tab: "overview"});
    setDrawer.mockRestore();
  });
});

describe("KanbanPage — entries + jobs land in the right column", () => {
  it("places generating entries in the 生成管线 column", () => {
    $entries.set({
      "e-1": mkEntry("e-1", "generating", {
        metadata: {domainId: "senior-life", title: "进行中"}
      })
    });
    $jobs.set({
      "j-1": mkJob("j-1", "running", {
        request: {topic: "running", domainId: "senior-life"}
      })
    });
    mountKanban(host);
    const genCol = host.querySelector<HTMLElement>(
      "[data-column='generating']"
    );
    expect(genCol).not.toBeNull();
    expect(genCol!.querySelectorAll(".kan-card").length).toBeGreaterThanOrEqual(1);
  });
});
