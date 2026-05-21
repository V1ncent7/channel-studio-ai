/**
 * @vitest-environment happy-dom
 *
 * ColumnHeader filter-mode — count button, input mode, filter events.
 *
 * Covers:
 *   - default: count rendered as a clickable button (data-role="filter-open")
 *   - clicking count emits "filter-open"
 *   - passing filter="foo" swaps to input mode with the value pre-filled
 *   - passing filter="" still puts the header in input mode (empty)
 *   - typing in the input emits "filter-change" with the new value
 *   - clicking × emits "filter-clear"
 *   - Esc in input emits "filter-clear" (and stops propagation)
 *   - filter active + originalTotal > total renders count as "N/M"
 */

import {beforeEach, describe, expect, it, vi} from "vitest";
import {ColumnHeader} from "../ColumnHeader";
import type {ColumnHeaderFilterDetail} from "../ColumnHeader";

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
});

describe("ColumnHeader — filter-closed (label/count mode)", () => {
  it("renders count as a clickable button with data-role='filter-open'", () => {
    new ColumnHeader(host, {
      columnId: "pool",
      label: "热点池",
      total: 12,
      activeDomain: "senior-life"
    });
    const btn = host.querySelector<HTMLButtonElement>(
      "[data-role='filter-open']"
    );
    expect(btn).not.toBeNull();
    expect(btn?.textContent).toContain("12");
  });

  it("clicking the count emits filter-open", () => {
    const header = new ColumnHeader(host, {
      columnId: "review",
      label: "待审核",
      total: 3,
      activeDomain: "senior-life"
    });
    const onOpen = vi.fn();
    header.addEventListener("filter-open", () => onOpen());
    const btn = host.querySelector<HTMLButtonElement>(
      "[data-role='filter-open']"
    );
    btn!.click();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("data-filter-active=false on the header when filter is closed", () => {
    new ColumnHeader(host, {
      columnId: "pool",
      label: "热点池",
      total: 5,
      activeDomain: "senior-life"
    });
    const h = host.querySelector<HTMLElement>(".column-header");
    expect(h?.dataset.filterActive).toBe("false");
  });
});

describe("ColumnHeader — filter-open (input mode)", () => {
  it("filter='' opens the input in empty mode", () => {
    new ColumnHeader(host, {
      columnId: "pool",
      label: "热点池",
      total: 12,
      activeDomain: "senior-life",
      filter: ""
    });
    const input = host.querySelector<HTMLInputElement>(
      "[data-role='filter-input']"
    );
    expect(input).not.toBeNull();
    expect(input?.value).toBe("");
    const h = host.querySelector<HTMLElement>(".column-header");
    expect(h?.dataset.filterActive).toBe("true");
  });

  it("filter='foo' pre-fills the input with foo", () => {
    new ColumnHeader(host, {
      columnId: "pool",
      label: "热点池",
      total: 4,
      originalTotal: 12,
      activeDomain: "senior-life",
      filter: "foo"
    });
    const input = host.querySelector<HTMLInputElement>(
      "[data-role='filter-input']"
    );
    expect(input?.value).toBe("foo");
  });

  it("count badge renders as 'N/M' when filter narrows the list", () => {
    new ColumnHeader(host, {
      columnId: "pool",
      label: "热点池",
      total: 4,
      originalTotal: 12,
      activeDomain: "senior-life",
      filter: "foo"
    });
    const count = host.querySelector<HTMLElement>(
      "[data-role='filter-count']"
    );
    expect(count?.textContent?.trim()).toBe("4/12");
  });

  it("typing in the input emits filter-change with the new value", () => {
    const header = new ColumnHeader(host, {
      columnId: "queue",
      label: "发布排期",
      total: 3,
      activeDomain: "senior-life",
      filter: ""
    });
    const onChange = vi.fn();
    header.addEventListener("filter-change", (ev) =>
      onChange((ev as CustomEvent<ColumnHeaderFilterDetail>).detail)
    );
    const input = host.querySelector<HTMLInputElement>(
      "[data-role='filter-input']"
    )!;
    input.value = "立夏";
    input.dispatchEvent(new Event("input"));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toEqual({
      columnId: "queue",
      value: "立夏"
    });
  });

  it("clicking × emits filter-clear", () => {
    const header = new ColumnHeader(host, {
      columnId: "pool",
      label: "热点池",
      total: 3,
      activeDomain: "senior-life",
      filter: "foo"
    });
    const onClear = vi.fn();
    header.addEventListener("filter-clear", () => onClear());
    const clearBtn = host.querySelector<HTMLButtonElement>(
      "[data-role='filter-clear']"
    );
    clearBtn!.click();
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it("Esc in input emits filter-clear and stops propagation", () => {
    const header = new ColumnHeader(host, {
      columnId: "pool",
      label: "热点池",
      total: 3,
      activeDomain: "senior-life",
      filter: "foo"
    });
    const onClear = vi.fn();
    const onDocEsc = vi.fn();
    header.addEventListener("filter-clear", () => onClear());
    document.addEventListener("keydown", () => onDocEsc());
    const input = host.querySelector<HTMLInputElement>(
      "[data-role='filter-input']"
    )!;
    input.dispatchEvent(
      new KeyboardEvent("keydown", {key: "Escape", bubbles: true})
    );
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(onDocEsc).not.toHaveBeenCalled();
  });
});
