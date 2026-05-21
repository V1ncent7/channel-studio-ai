/**
 * @vitest-environment happy-dom
 *
 * PublishTab — half-manual fields + checklist + mark buttons.
 */

import {beforeEach, describe, expect, it, vi} from "vitest";

import {PublishTab, type PublishTabFields, type PublishTabProps} from "../PublishTab";
import type {ClientEntry} from "../../../../types/api";

let host: HTMLElement;

const mkEntry = (over: Partial<ClientEntry> = {}): ClientEntry => ({
  id: "entry-pub-1",
  topicId: "t-1",
  status: "scheduled",
  scheduledAt: "2026-05-15T09:00:00.000Z",
  updatedAt: "2026-05-14T08:00:00.000Z",
  runId: "job-1",
  metadata: null,
  ...over
});

const mkFields = (over: Partial<PublishTabFields> = {}): PublishTabFields => ({
  title: "番茄牛腩面做法",
  description: "今天教你三步搞定番茄牛腩面",
  hashtags: "#家常菜 #牛腩面",
  coverUrl: "/files/out/cover.png",
  videoUrl: "/files/out/final.mp4",
  bundleDirHref: "/files/out/run-001",
  ...over
});

const mkProps = (over: Partial<PublishTabProps> = {}): PublishTabProps => ({
  entry: mkEntry(),
  fields: mkFields(),
  ...over
});

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  globalThis.localStorage?.clear?.();
});

describe("PublishTab — status banner", () => {
  it("renders 等待发布 for scheduled", () => {
    new PublishTab(host, mkProps({entry: mkEntry({status: "scheduled"})}));
    expect(host.querySelector(".publish-tab__status")?.textContent).toContain(
      "等待发布"
    );
  });

  it("renders 上次发布失败 with errorHint", () => {
    new PublishTab(host, mkProps({
      entry: mkEntry({status: "failed"}),
      errorHint: "网络超时"
    }));
    expect(host.querySelector(".publish-tab__status")?.textContent).toContain(
      "网络超时"
    );
  });
});

describe("PublishTab — 5 copyable fields", () => {
  it("renders all 5 fields", () => {
    new PublishTab(host, mkProps());
    const fields = host.querySelectorAll<HTMLElement>(".publish-tab__field");
    expect(fields).toHaveLength(5);
    const keys = Array.from(fields).map((f) => f.dataset.field);
    expect(keys).toEqual([
      "title",
      "description",
      "hashtags",
      "cover",
      "video"
    ]);
  });

  it("shows '打开目录' link when bundleDirHref is set", () => {
    new PublishTab(host, mkProps());
    const dirs = host.querySelectorAll<HTMLAnchorElement>(
      ".publish-tab__open-dir"
    );
    // cover + video both expose 打开目录
    expect(dirs.length).toBeGreaterThanOrEqual(2);
  });
});

describe("PublishTab — checklist", () => {
  it("renders 6 checklist items", () => {
    new PublishTab(host, mkProps());
    expect(
      host.querySelectorAll<HTMLInputElement>("[data-check-id]")
    ).toHaveLength(6);
  });

  it("mark-published button is disabled until all 6 boxes are checked", () => {
    new PublishTab(host, mkProps());
    const ok = host.querySelector<HTMLButtonElement>(
      "[data-action='mark-published']"
    );
    expect(ok?.disabled).toBe(true);
    // Tick all 6
    host
      .querySelectorAll<HTMLInputElement>("[data-check-id]")
      .forEach((cb) => {
        cb.checked = true;
        cb.dispatchEvent(new Event("change", {bubbles: true}));
      });
    expect(ok?.disabled).toBe(false);
  });
});

describe("PublishTab — emits events", () => {
  it("clicking 标记已发布 (after all checks) emits 'mark-published'", () => {
    const tab = new PublishTab(host, mkProps());
    const onPub = vi.fn();
    tab.addEventListener("mark-published", (e) =>
      onPub((e as CustomEvent).detail)
    );
    // Tick all 6
    host
      .querySelectorAll<HTMLInputElement>("[data-check-id]")
      .forEach((cb) => {
        cb.checked = true;
        cb.dispatchEvent(new Event("change", {bubbles: true}));
      });
    // Stub prompt
    const origPrompt = globalThis.prompt;
    globalThis.prompt = () => "FEED_123";
    host
      .querySelector<HTMLButtonElement>("[data-action='mark-published']")
      ?.click();
    globalThis.prompt = origPrompt;
    expect(onPub).toHaveBeenCalledWith({feedId: "FEED_123"});
  });

  it("clicking 标记失败 emits 'mark-failed' with the reason", () => {
    const tab = new PublishTab(host, mkProps());
    const onFail = vi.fn();
    tab.addEventListener("mark-failed", (e) =>
      onFail((e as CustomEvent).detail)
    );
    const origPrompt = globalThis.prompt;
    globalThis.prompt = () => "服务端 5xx";
    host
      .querySelector<HTMLButtonElement>("[data-action='mark-failed']")
      ?.click();
    globalThis.prompt = origPrompt;
    expect(onFail).toHaveBeenCalledWith({reason: "服务端 5xx"});
  });
});

describe("PublishTab — defensive (no auto-upload)", () => {
  it("does NOT render any assist-upload control", () => {
    new PublishTab(host, mkProps());
    // The component must not bring back any auto-upload affordance.
    const allButtons = Array.from(host.querySelectorAll("button")).map((b) =>
      b.textContent?.trim() ?? ""
    );
    for (const t of allButtons) {
      expect(t).not.toContain("唤起辅助发布");
      expect(t).not.toContain("自动发布");
    }
  });
});
