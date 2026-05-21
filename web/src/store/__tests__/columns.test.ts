/**
 * `buildColumns` regression tests — pin every dedup heuristic ported
 * from `web/dashboard.js columnItems()`.
 *
 * Why a fixture file inside the test instead of importing from
 * `web/__fixtures__/`: the legacy fixtures cover ML pipeline only.
 * For the kanban port we want narrowly-scoped data the test author
 * can read at a glance — large fixture files hide the real assertion.
 */

import {beforeEach, describe, expect, it} from "vitest";

import {$activeDomain} from "../domain";
import {$entries} from "../entries";
import {$jobs} from "../jobs";
import {$topics} from "../topics";
import {$columns, buildColumns} from "../columns";
import type {ClientEntry, ClientJob, ClientTopic} from "../../types/api";

const ts = (s: string): string => `2026-04-25T${s}.000Z`;

const topic = (id: string, priority = 50, opts: Partial<ClientTopic> = {}): ClientTopic => ({
  id,
  title: `topic-${id}`,
  priority,
  consumed: false,
  createdAt: ts("00:00:00"),
  metadata: null,
  ...opts
});

const entry = (id: string, status: ClientEntry["status"], opts: Partial<ClientEntry> = {}): ClientEntry => ({
  id,
  topicId: opts.topicId ?? `t-${id}`,
  status,
  scheduledAt: null,
  updatedAt: ts("00:01:00"),
  runId: null,
  metadata: null,
  ...opts
});

const job = (id: string, status: ClientJob["status"], opts: Partial<ClientJob> = {}): ClientJob => ({
  id,
  status,
  createdAt: ts("00:02:00"),
  updatedAt: ts("00:02:00"),
  request: {topic: "x", domainId: "senior-life"},
  ...opts
});

beforeEach(() => {
  $topics.set({});
  $entries.set({});
  $jobs.set({});
  $activeDomain.set("senior-life");
});

describe("buildColumns", () => {
  it("empty input → empty snapshot for every column", () => {
    const snap = buildColumns({}, {}, {}, "senior-life");
    expect(snap.pool).toEqual([]);
    expect(snap.generating).toEqual([]);
    expect(snap.review).toEqual([]);
    expect(snap.queue).toEqual([]);
    expect(snap.failed).toEqual([]);
  });

  it("topics → pool, sorted by priority desc then createdAt desc", () => {
    const t1 = topic("a", 10, {createdAt: ts("00:00:00")});
    const t2 = topic("b", 50, {createdAt: ts("00:00:00")});
    const t3 = topic("c", 50, {createdAt: ts("00:01:00")});
    const snap = buildColumns(
      {a: t1, b: t2, c: t3},
      {},
      {},
      "senior-life"
    );
    expect(snap.pool.map((i) => i.data.id)).toEqual(["c", "b", "a"]);
  });

  it("entry status → kanban column mapping", () => {
    const e1 = entry("e1", "pending");
    const e2 = entry("e2", "ready");
    const e3 = entry("e3", "scheduled");
    const e4 = entry("e4", "failed");
    const snap = buildColumns(
      {},
      {e1, e2, e3, e4},
      {},
      "senior-life"
    );
    expect(snap.generating.map((i) => i.data.id)).toEqual(["e1"]);
    expect(snap.review.map((i) => i.data.id)).toEqual(["e2"]);
    expect(snap.queue.map((i) => i.data.id)).toEqual(["e3"]);
    expect(snap.failed.map((i) => i.data.id)).toEqual(["e4"]);
  });

  it("active domain filters topics + entries; other domains hide", () => {
    const t1 = topic("a", 50, {metadata: {domainId: "senior-life"}});
    const t2 = topic("b", 50, {metadata: {domainId: "family-cooking"}});
    const snap = buildColumns(
      {a: t1, b: t2},
      {},
      {},
      "senior-life"
    );
    expect(snap.pool.map((i) => i.data.id)).toEqual(["a"]);

    const all = buildColumns(
      {a: t1, b: t2},
      {},
      {},
      "__all__"
    );
    expect(all.pool.map((i) => i.data.id).sort()).toEqual(["a", "b"]);
  });

  it("dedup: passive entry hides when linked job is review_ready, job is force-shown in review", () => {
    const e1 = entry("e1", "generating", {runId: "j1"});
    const j1 = job("j1", "review_ready", {result: {manifestPath: "/x/manifest.json"}});
    const snap = buildColumns(
      {},
      {e1},
      {j1},
      "senior-life"
    );
    // Entry must NOT show in generating.
    expect(snap.generating.find((i) => i.kind === "entry" && i.data.id === "e1")).toBeUndefined();
    // Job appears in review.
    const found = snap.review.find((i) => i.kind === "job" && i.data.id === "j1");
    expect(found).toBeTruthy();
  });

  it("succeeded job WITHOUT real bundle demotes to failed column", () => {
    const j1 = job("j1", "succeeded", {result: {manifestPath: "/x/assets.json"}});
    const snap = buildColumns({}, {}, {j1}, "senior-life");
    expect(snap.failed.map((i) => i.data.id)).toEqual(["j1"]);
    expect(snap.review.map((i) => i.data.id)).toEqual([]);
  });

  it("review_ready job WITHOUT real bundle stays in generating (so render button stays discoverable)", () => {
    const j1 = job("j1", "review_ready", {result: {manifestPath: "/x/assets.json"}});
    const snap = buildColumns({}, {}, {j1}, "senior-life");
    expect(snap.generating.map((i) => i.data.id)).toEqual(["j1"]);
    expect(snap.review.map((i) => i.data.id)).toEqual([]);
  });

  it("$columns reactive computed reflects changes to underlying stores", () => {
    expect($columns.get().pool).toEqual([]);
    $topics.set({a: topic("a", 99)});
    expect($columns.get().pool.map((i) => i.data.id)).toEqual(["a"]);
    $activeDomain.set("family-cooking");
    expect($columns.get().pool).toEqual([]);
  });
});
