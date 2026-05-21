/**
 * @vitest-environment happy-dom
 *
 * List<T> — render assertions across direct + virtualised paths,
 * focus retention, and listener cleanup.
 *
 * happy-dom does not implement IntersectionObserver / ResizeObserver,
 * but `@tanstack/virtual-core` calls them through the helpers we pass
 * (`observeElementRect`, `observeElementOffset`). Those are no-ops in
 * happy-dom because `getBoundingClientRect` returns 0×0 — the
 * virtualizer still computes a measurement window from `count` +
 * `estimateSize`, which is enough for our visibility assertions.
 */

import {beforeEach, describe, expect, it, vi} from "vitest";

import {List, VIRTUALIZE_THRESHOLD} from "../List";

interface Item {
  id: string;
  label: string;
}

const make = (n: number): Item[] =>
  Array.from({length: n}, (_, i) => ({id: `i-${i}`, label: `item ${i}`}));

const renderItem = (it: Item): HTMLElement => {
  const el = document.createElement("article");
  el.className = "test-card";
  el.dataset.id = it.id;
  el.textContent = it.label;
  return el;
};

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
});

describe("List — empty state", () => {
  it("renders the supplied empty node when items is empty", () => {
    const empty = document.createElement("p");
    empty.textContent = "暂无";
    new List<Item>(host, {
      items: [],
      getKey: (i) => i.id,
      renderItem,
      emptyState: empty
    });
    expect(host.querySelector(".list")).not.toBeNull();
    expect(host.querySelector("p")?.textContent).toBe("暂无");
    expect(host.querySelectorAll(".test-card")).toHaveLength(0);
  });
});

describe("List — direct DOM rendering for small N", () => {
  it("mounts every item directly when N <= threshold", () => {
    const items = make(10);
    new List<Item>(host, {
      items,
      getKey: (i) => i.id,
      renderItem
    });
    const list = host.querySelector<HTMLElement>(".list");
    expect(list?.dataset.virtualised).toBe("false");
    expect(host.querySelectorAll(".test-card")).toHaveLength(10);
    // Direct path doesn't create the inner spacer.
    expect(host.querySelector(".list__inner")).toBeNull();
  });
});

describe("List — virtualised rendering for large N", () => {
  it("creates inner spacer + only mounts visible window for N > threshold", () => {
    const items = make(VIRTUALIZE_THRESHOLD + 50);
    new List<Item>(host, {
      items,
      getKey: (i) => i.id,
      renderItem,
      estimateSize: 64
    });
    const list = host.querySelector<HTMLElement>(".list");
    expect(list?.dataset.virtualised).toBe("true");
    expect(host.querySelector(".list__inner")).not.toBeNull();
    // We never mount all N — strictly fewer than total items.
    const mounted = host.querySelectorAll(".test-card").length;
    expect(mounted).toBeLessThan(items.length);
  });
});

describe("List — onItemActivate", () => {
  it("calls onItemActivate with item + index on click", () => {
    const items = make(5);
    const spy = vi.fn();
    new List<Item>(host, {
      items,
      getKey: (i) => i.id,
      renderItem,
      onItemActivate: spy
    });
    const target = host.querySelectorAll<HTMLElement>(".test-card")[2]!;
    target.click();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(items[2], 2);
  });
});

describe("List — focus API", () => {
  it("focusFirst sets focused index to 0 and getFocusedItem returns it", () => {
    const items = make(5);
    const list = new List<Item>(host, {
      items,
      getKey: (i) => i.id,
      renderItem
    });
    list.focusFirst();
    expect(list.getFocusedItem()).toEqual(items[0]);
  });

  it("focusByKey jumps to the matching index", () => {
    const items = make(5);
    const list = new List<Item>(host, {
      items,
      getKey: (i) => i.id,
      renderItem
    });
    list.focusByKey("i-3");
    expect(list.getFocusedItem()).toEqual(items[3]);
  });
});

describe("List — focus retention across update", () => {
  it("retains focus on the same key when items array is replaced", () => {
    const a = make(5);
    const list = new List<Item>(host, {
      items: a,
      getKey: (i) => i.id,
      renderItem
    });
    list.focusByKey("i-2");
    expect(list.getFocusedItem()).toEqual(a[2]);

    // Replace with a re-ordered list — the same key must still be found.
    const reordered: Item[] = [a[4]!, a[2]!, a[0]!];
    list.update({
      items: reordered,
      getKey: (i) => i.id,
      renderItem
    });
    // i-2 is now at index 1.
    expect(list.getFocusedItem()).toEqual(a[2]);
  });
});

describe("List — listener cleanup", () => {
  it("removes click listeners on update so they do not double-fire", () => {
    const items = make(5);
    const spy = vi.fn();
    const list = new List<Item>(host, {
      items,
      getKey: (i) => i.id,
      renderItem,
      onItemActivate: spy
    });
    list.update({
      items,
      getKey: (i) => i.id,
      renderItem,
      onItemActivate: spy
    });
    const target = host.querySelectorAll<HTMLElement>(".test-card")[0]!;
    target.click();
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("List — keyboard navigation (S2 day-4)", () => {
  const dispatchKey = (target: HTMLElement, key: string): void => {
    target.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true}));
  };

  it("ArrowDown moves focusedIndex forward, clamped at length-1", () => {
    const items = make(5);
    const list = new List<Item>(host, {items, getKey: (i) => i.id, renderItem});
    list.focusFirst();
    const scroll = host.querySelector<HTMLElement>(".list")!;
    dispatchKey(scroll, "ArrowDown");
    expect(list.getFocusedItem()).toEqual(items[1]);
    for (let i = 0; i < 10; i++) dispatchKey(scroll, "ArrowDown");
    expect(list.getFocusedItem()).toEqual(items[4]); // clamped
  });

  it("ArrowUp moves focusedIndex back, clamped at 0", () => {
    const items = make(5);
    const list = new List<Item>(host, {items, getKey: (i) => i.id, renderItem});
    list.focusFirst();
    const scroll = host.querySelector<HTMLElement>(".list")!;
    dispatchKey(scroll, "ArrowDown");
    dispatchKey(scroll, "ArrowUp");
    expect(list.getFocusedItem()).toEqual(items[0]);
    dispatchKey(scroll, "ArrowUp");
    expect(list.getFocusedItem()).toEqual(items[0]); // clamped
  });

  it("Enter triggers onItemActivate with focused item", () => {
    const items = make(5);
    const spy = vi.fn();
    const list = new List<Item>(host, {
      items, getKey: (i) => i.id, renderItem, onItemActivate: spy
    });
    list.focusFirst();
    const scroll = host.querySelector<HTMLElement>(".list")!;
    dispatchKey(scroll, "ArrowDown");  // focus index 1
    dispatchKey(scroll, "Enter");
    expect(spy).toHaveBeenCalledWith(items[1], 1);
  });

  it("Escape clears focusedIndex", () => {
    const items = make(5);
    const list = new List<Item>(host, {items, getKey: (i) => i.id, renderItem});
    list.focusFirst();
    expect(list.getFocusedItem()).toEqual(items[0]);
    dispatchKey(host.querySelector<HTMLElement>(".list")!, "Escape");
    expect(list.getFocusedItem()).toBeNull();
  });

  it("Home/End jump to first/last", () => {
    const items = make(8);
    const list = new List<Item>(host, {items, getKey: (i) => i.id, renderItem});
    list.focusFirst();
    const scroll = host.querySelector<HTMLElement>(".list")!;
    dispatchKey(scroll, "End");
    expect(list.getFocusedItem()).toEqual(items[7]);
    dispatchKey(scroll, "Home");
    expect(list.getFocusedItem()).toEqual(items[0]);
  });
});
