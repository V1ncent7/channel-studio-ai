/**
 * @vitest-environment happy-dom
 *
 * SplitDrawer — shell behaviour: open/close, tab strip click, keyboard
 * shortcuts, and aria wiring. We DO NOT test the tab body internals here
 * — those are owned by the individual tab tests.
 */

import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

import {SplitDrawer, type SplitDrawerProps} from "../SplitDrawer";

let host: HTMLElement;
let drawer: SplitDrawer | null = null;

const mkLeftContent = (): HTMLElement => {
  const el = document.createElement("div");
  el.className = "test-left-content";
  el.textContent = "plan";
  return el;
};

const mkTabContent = (label: string): HTMLElement => {
  const el = document.createElement("div");
  el.className = "test-tab-content";
  el.dataset.tab = label;
  el.textContent = label;
  return el;
};

const baseProps: SplitDrawerProps = {
  open: true,
  header: {
    entryId: "entry-abc-123",
    title: "示例标题",
    statusLabel: "待审核",
    statusTone: "success",
    domain: "family-cooking",
    autoFixCount: 2
  },
  tabs: [
    {id: "overview", label: "概览"},
    {id: "compliance", label: "合规", badge: 3},
    {id: "assets", label: "资产"},
    {id: "publish", label: "发布", enabled: false}
  ],
  activeTab: "overview",
  leftContent: null,
  tabContent: null
};

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
});

afterEach(() => {
  if (drawer) {
    drawer.destroy();
    drawer = null;
  }
  host.remove();
});

describe("SplitDrawer — open / close", () => {
  it("renders nothing when open=false", () => {
    drawer = new SplitDrawer(host, {...baseProps, open: false});
    expect(host.querySelector(".split-drawer")).toBeNull();
  });

  it("renders the shell + 4 tabs when open=true", () => {
    drawer = new SplitDrawer(host, {
      ...baseProps,
      leftContent: mkLeftContent(),
      tabContent: mkTabContent("overview")
    });
    expect(host.querySelector(".split-drawer")).not.toBeNull();
    expect(host.querySelectorAll(".split-drawer__tab")).toHaveLength(4);
    expect(host.querySelector(".split-drawer__title")?.textContent).toBe(
      "示例标题"
    );
    expect(host.querySelector(".split-drawer__entry-id")?.textContent).toBe(
      "entry-abc-123"
    );
  });
});

describe("SplitDrawer — tab strip", () => {
  it("marks the active tab with aria-selected + active class", () => {
    drawer = new SplitDrawer(host, {
      ...baseProps,
      activeTab: "compliance",
      tabContent: mkTabContent("compliance")
    });
    const tabs = host.querySelectorAll<HTMLButtonElement>(".split-drawer__tab");
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("false");
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");
    expect(tabs[1]?.classList.contains("split-drawer__tab--active")).toBe(true);
  });

  it("clicking a tab emits 'tab-change' with the tab id", () => {
    drawer = new SplitDrawer(host, baseProps);
    const onChange = vi.fn();
    drawer.addEventListener("tab-change", (e) =>
      onChange((e as CustomEvent).detail)
    );
    const assets = host.querySelector<HTMLButtonElement>("[data-tab-id='assets']");
    assets?.click();
    expect(onChange).toHaveBeenCalledWith({tab: "assets"});
  });

  it("clicking a disabled tab does NOT emit", () => {
    drawer = new SplitDrawer(host, baseProps);
    const onChange = vi.fn();
    drawer.addEventListener("tab-change", () => onChange());
    const publish = host.querySelector<HTMLButtonElement>(
      "[data-tab-id='publish']"
    );
    publish?.click();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("renders the tab badge dot when badge > 0", () => {
    drawer = new SplitDrawer(host, baseProps);
    const dots = host.querySelectorAll<HTMLElement>(".split-drawer__tab-dot");
    expect(dots).toHaveLength(1);
    expect(dots[0]?.textContent?.trim()).toBe("3");
  });
});

describe("SplitDrawer — close affordances", () => {
  it("clicking the backdrop emits 'close'", () => {
    drawer = new SplitDrawer(host, baseProps);
    const onClose = vi.fn();
    drawer.addEventListener("close", () => onClose());
    const backdrop = host.querySelector<HTMLElement>(".split-drawer__backdrop");
    backdrop?.click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("clicking the close button emits 'close'", () => {
    drawer = new SplitDrawer(host, baseProps);
    const onClose = vi.fn();
    drawer.addEventListener("close", () => onClose());
    host.querySelector<HTMLButtonElement>(".split-drawer__close")?.click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("pressing Esc emits 'close'", () => {
    drawer = new SplitDrawer(host, baseProps);
    const onClose = vi.fn();
    drawer.addEventListener("close", () => onClose());
    document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape"}));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("SplitDrawer — keyboard tab jump", () => {
  it("pressing '2' jumps to the second tab", () => {
    drawer = new SplitDrawer(host, baseProps);
    const onChange = vi.fn();
    drawer.addEventListener("tab-change", (e) =>
      onChange((e as CustomEvent).detail)
    );
    document.dispatchEvent(new KeyboardEvent("keydown", {key: "2"}));
    expect(onChange).toHaveBeenCalledWith({tab: "compliance"});
  });

  it("pressing '4' on a disabled tab does NOT emit", () => {
    drawer = new SplitDrawer(host, baseProps);
    const onChange = vi.fn();
    drawer.addEventListener("tab-change", () => onChange());
    document.dispatchEvent(new KeyboardEvent("keydown", {key: "4"}));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("SplitDrawer — scene jump", () => {
  it("J emits scene-jump direction=next", () => {
    drawer = new SplitDrawer(host, baseProps);
    const cb = vi.fn();
    drawer.addEventListener("scene-jump", (e) => cb((e as CustomEvent).detail));
    document.dispatchEvent(new KeyboardEvent("keydown", {key: "j"}));
    expect(cb).toHaveBeenCalledWith({direction: "next"});
  });

  it("K emits scene-jump direction=prev", () => {
    drawer = new SplitDrawer(host, baseProps);
    const cb = vi.fn();
    drawer.addEventListener("scene-jump", (e) => cb((e as CustomEvent).detail));
    document.dispatchEvent(new KeyboardEvent("keydown", {key: "k"}));
    expect(cb).toHaveBeenCalledWith({direction: "prev"});
  });
});

describe("SplitDrawer — auto-fix banner", () => {
  it("renders the auto-fix string when count > 0", () => {
    drawer = new SplitDrawer(host, baseProps);
    expect(host.querySelector(".split-drawer__autofix")?.textContent).toContain(
      "AI 已自动修复 2 项"
    );
  });

  it("omits the auto-fix string when count === 0", () => {
    drawer = new SplitDrawer(host, {
      ...baseProps,
      header: {...baseProps.header!, autoFixCount: 0}
    });
    expect(host.querySelector(".split-drawer__autofix")).toBeNull();
  });
});

describe("SplitDrawer — aria roles", () => {
  it("dialog has aria-modal=true and aria-labelledby pointing at the title", () => {
    drawer = new SplitDrawer(host, baseProps);
    const dlg = host.querySelector<HTMLElement>("[role='dialog']");
    expect(dlg?.getAttribute("aria-modal")).toBe("true");
    expect(dlg?.getAttribute("aria-labelledby")).toBe("split-drawer-title");
    expect(host.querySelector("#split-drawer-title")).not.toBeNull();
  });
});

describe("SplitDrawer — slot injection", () => {
  it("mounts leftContent and tabContent into their slots", () => {
    drawer = new SplitDrawer(host, {
      ...baseProps,
      leftContent: mkLeftContent(),
      tabContent: mkTabContent("overview")
    });
    expect(
      host.querySelector("[data-slot='left'] .test-left-content")
    ).not.toBeNull();
    expect(
      host.querySelector("[data-slot='tabpanel'] .test-tab-content")
    ).not.toBeNull();
  });
});
