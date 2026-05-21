/**
 * @vitest-environment happy-dom
 *
 * KanCard — render + activation + escape contract tests.
 */

import {beforeEach, describe, expect, it, vi} from "vitest";

import {KanCard} from "../KanCard";
import type {KanCardActivateDetail, KanCardKind} from "../KanCard";

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
});

describe("KanCard — kind × state matrix", () => {
  it.each<[KanCardKind, "running" | "review_ready" | "failed"]>([
    ["topic", "running"],
    ["topic", "review_ready"],
    ["entry", "running"],
    ["entry", "failed"],
    ["job", "review_ready"],
    ["job", "failed"]
  ])("kind=%s state=%s renders article + bar + body", (kind, state) => {
    new KanCard(host, {
      id: `card-${kind}-${state}`,
      kind,
      title: "标题示例",
      state,
      domain: "senior-life",
      updatedAt: new Date().toISOString()
    });
    const article = host.querySelector<HTMLElement>(".kan-card");
    expect(article).not.toBeNull();
    expect(article?.dataset.state).toBe(state);
    expect(article?.dataset.kind).toBe(kind);
    expect(article?.dataset.domain).toBe("senior-life");
    expect(host.querySelector(".kan-card__bar")).not.toBeNull();
    expect(host.querySelector(".kan-card__title")?.textContent).toBe(
      "标题示例"
    );
  });
});

describe("KanCard — DomainPill colour follows domain prop", () => {
  it("renders the DomainPill with the correct data-domain", () => {
    new KanCard(host, {
      id: "k-1",
      kind: "entry",
      title: "今日做番茄牛腩",
      state: "scheduled",
      domain: "family-cooking",
      updatedAt: new Date().toISOString()
    });
    const pill = host.querySelector<HTMLElement>(".domain-pill");
    expect(pill).not.toBeNull();
    expect(pill?.dataset.domain).toBe("family-cooking");
  });
});

describe("KanCard — failed state tinting", () => {
  it("sets data-state='failed' so the CSS bg-tint applies", () => {
    new KanCard(host, {
      id: "k-fail",
      kind: "job",
      title: "渲染失败",
      state: "failed",
      domain: "senior-life",
      updatedAt: new Date().toISOString()
    });
    const article = host.querySelector<HTMLElement>(".kan-card");
    expect(article?.dataset.state).toBe("failed");
  });
});

describe("KanCard — published dim", () => {
  it("sets data-state='published' so CSS opacity 0.6 applies", () => {
    new KanCard(host, {
      id: "k-pub",
      kind: "entry",
      title: "已发布条目",
      state: "published",
      domain: "anti-scam",
      updatedAt: new Date().toISOString()
    });
    const article = host.querySelector<HTMLElement>(".kan-card");
    expect(article?.dataset.state).toBe("published");
  });
});

describe("KanCard — XSS defence on title", () => {
  it("renders <script> as literal text, never as a tag", () => {
    new KanCard(host, {
      id: "k-xss",
      kind: "topic",
      title: "<script>alert(1)</script>",
      state: "pending",
      domain: "senior-life"
    });
    expect(host.querySelector("script")).toBeNull();
    expect(host.querySelector(".kan-card__title")?.textContent).toBe(
      "<script>alert(1)</script>"
    );
  });
});

describe("KanCard — compliance dot", () => {
  it("renders the compliance dot when complianceCount > 0", () => {
    new KanCard(host, {
      id: "k-c1",
      kind: "entry",
      title: "已扫描合规",
      state: "review_ready",
      domain: "senior-life",
      complianceCount: 3,
      updatedAt: new Date().toISOString()
    });
    expect(host.querySelector(".kan-card__compliance")).not.toBeNull();
  });

  it("omits the compliance dot when complianceCount is 0/undefined", () => {
    new KanCard(host, {
      id: "k-c0",
      kind: "entry",
      title: "无合规扫描",
      state: "pending",
      domain: "senior-life"
    });
    expect(host.querySelector(".kan-card__compliance")).toBeNull();
  });
});

describe("KanCard — retry meta", () => {
  it("renders × N when retryCount > 0", () => {
    new KanCard(host, {
      id: "k-r",
      kind: "job",
      title: "重试两次",
      state: "failed",
      domain: "mobile-tutor",
      retryCount: 2
    });
    const retry = host.querySelector(".kan-card__retry");
    expect(retry?.textContent).toContain("× 2");
  });
});

describe("KanCard — tier badge", () => {
  it("renders the tier badge for topic cards", () => {
    new KanCard(host, {
      id: "k-tier",
      kind: "topic",
      title: "S 级选题",
      state: "pending",
      domain: "retirement-life",
      tier: "S"
    });
    const tier = host.querySelector<HTMLElement>(".kan-card__tier");
    expect(tier).not.toBeNull();
    expect(tier?.dataset.tier).toBe("S");
    expect(tier?.textContent).toBe("S");
  });
});

describe("KanCard — click emits activate", () => {
  it("dispatches an 'activate' CustomEvent with id + kind", () => {
    const card = new KanCard(host, {
      id: "k-click",
      kind: "entry",
      title: "点我",
      state: "ready" as never,
      domain: "senior-life"
    });
    const spy = vi.fn();
    card.addEventListener("activate", (ev) => {
      const detail = (ev as CustomEvent<KanCardActivateDetail>).detail;
      spy(detail);
    });
    const article = host.querySelector<HTMLElement>(".kan-card")!;
    article.click();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith({id: "k-click", kind: "entry"});
  });
});

describe("KanCard — listener cleanup on update", () => {
  it("does not double-fire activate after update", () => {
    const card = new KanCard(host, {
      id: "k-up",
      kind: "topic",
      title: "first",
      state: "pending",
      domain: "senior-life"
    });
    const spy = vi.fn();
    card.addEventListener("activate", () => spy());
    card.update({title: "updated"});
    const article = host.querySelector<HTMLElement>(".kan-card")!;
    article.click();
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
