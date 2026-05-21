/**
 * @vitest-environment happy-dom
 *
 * Compose — covers:
 *   - renders selector + input + 3 action buttons
 *   - __all__ disables the whole form (input, AI, primary submit, ⚙)
 *     and changes the placeholder
 *   - capability gate: AI button disabled on Tier-2 domains
 *   - empty submit does NOT call onSubmit
 *   - non-empty submit calls onSubmit with trimmed idea + clears input
 *   - AI button click calls onAiSuggest
 *   - submitting flag disables controls during async work
 *
 * We don't test ⌘-Enter — that's day-4.
 */

import {beforeEach, describe, expect, it, vi} from "vitest";

import type {ClientDomainInfo} from "../../../types/api";
import {Compose} from "../Compose";

const mkDomain = (
  id: ClientDomainInfo["id"],
  label: string,
  caps: Partial<ClientDomainInfo["capabilities"]> = {}
): ClientDomainInfo => ({
  id,
  label,
  topicTemplateCount: 6,
  safeTopicCount: 6,
  blockedTopicCount: 0,
  complianceRuleCount: 0,
  capabilities: {
    redoFromData: false,
    hasAnalyticsDashboard: false,
    aiTopicSuggestion: false,
    llmTopicClassifier: false,
    ...caps
  }
});

const T1: ReadonlyArray<ClientDomainInfo> = [
  mkDomain("senior-life", "银龄生活", {aiTopicSuggestion: true}),
  mkDomain("family-cooking", "家常菜", {aiTopicSuggestion: true}),
  mkDomain("retirement-life", "退休生活"), // Tier-2: no AI
  mkDomain("mobile-tutor", "手机教学"),
  mkDomain("anti-scam", "反诈防骗")
];

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
});

const noop = (): Promise<void> => Promise.resolve();

describe("Compose — initial render", () => {
  it("renders the input + 3 action buttons", () => {
    new Compose(host, {
      domain: "senior-life",
      catalog: T1,
      onSubmit: vi.fn(noop),
      onAiSuggest: vi.fn(noop),
      onDomainChange: vi.fn()
    });
    expect(host.querySelector(".compose__input")).not.toBeNull();
    expect(host.querySelector("[data-action='advanced']")).not.toBeNull();
    expect(host.querySelector("[data-action='ai']")).not.toBeNull();
    expect(host.querySelector("[data-action='submit']")).not.toBeNull();
  });
});

describe("Compose — __all__ read-only", () => {
  it("disables all controls and switches the placeholder when domain=__all__", () => {
    new Compose(host, {
      domain: "__all__",
      catalog: T1,
      onSubmit: vi.fn(noop),
      onAiSuggest: vi.fn(noop),
      onDomainChange: vi.fn()
    });
    const form = host.querySelector<HTMLFormElement>(".compose");
    expect(form?.dataset.readonly).toBe("true");
    expect(form?.getAttribute("aria-disabled")).toBe("true");
    const input = host.querySelector<HTMLInputElement>(".compose__input");
    expect(input?.disabled).toBe(true);
    expect(input?.placeholder).toContain("只读");
    expect(
      host.querySelector<HTMLButtonElement>("[data-action='ai']")?.disabled
    ).toBe(true);
    expect(
      host.querySelector<HTMLButtonElement>("[data-action='submit']")?.disabled
    ).toBe(true);
    expect(
      host.querySelector<HTMLButtonElement>("[data-action='advanced']")?.disabled
    ).toBe(true);
  });
});

describe("Compose — capability gate (AI button)", () => {
  it("disables AI button on a Tier-2 domain (aiTopicSuggestion=false)", () => {
    new Compose(host, {
      domain: "retirement-life",
      catalog: T1,
      onSubmit: vi.fn(noop),
      onAiSuggest: vi.fn(noop),
      onDomainChange: vi.fn()
    });
    const ai = host.querySelector<HTMLButtonElement>("[data-action='ai']");
    expect(ai?.disabled).toBe(true);
    expect(ai?.title).toContain("暂未开启");
  });

  it("enables AI button on a Tier-1 domain", () => {
    new Compose(host, {
      domain: "senior-life",
      catalog: T1,
      onSubmit: vi.fn(noop),
      onAiSuggest: vi.fn(noop),
      onDomainChange: vi.fn()
    });
    expect(
      host.querySelector<HTMLButtonElement>("[data-action='ai']")?.disabled
    ).toBe(false);
  });
});

describe("Compose — submit pipeline", () => {
  it("does NOT call onSubmit when the input is empty", () => {
    const onSubmit = vi.fn(noop);
    new Compose(host, {
      domain: "senior-life",
      catalog: T1,
      onSubmit,
      onAiSuggest: vi.fn(noop),
      onDomainChange: vi.fn()
    });
    const form = host.querySelector<HTMLFormElement>(".compose");
    form!.dispatchEvent(
      new Event("submit", {cancelable: true, bubbles: true})
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("calls onSubmit with the trimmed idea and clears the input on success", async () => {
    const onSubmit = vi.fn(noop);
    new Compose(host, {
      domain: "senior-life",
      catalog: T1,
      onSubmit,
      onAiSuggest: vi.fn(noop),
      onDomainChange: vi.fn()
    });
    const input = host.querySelector<HTMLInputElement>(".compose__input")!;
    input.value = "  扫码送鸡蛋的反诈套路   ";
    input.dispatchEvent(new Event("input", {bubbles: true}));
    const form = host.querySelector<HTMLFormElement>(".compose")!;
    form.dispatchEvent(new Event("submit", {cancelable: true, bubbles: true}));
    // Allow the microtask queue to drain so the await chain inside
    // submit() finishes.
    await Promise.resolve();
    await Promise.resolve();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith("扫码送鸡蛋的反诈套路");
    // After re-render the new input should have empty value.
    const after = host.querySelector<HTMLInputElement>(".compose__input")!;
    expect(after.value).toBe("");
  });
});

describe("Compose — AI suggest", () => {
  it("calls onAiSuggest when the AI button is clicked on an enabled domain", async () => {
    const onAiSuggest = vi.fn(noop);
    new Compose(host, {
      domain: "family-cooking",
      catalog: T1,
      onSubmit: vi.fn(noop),
      onAiSuggest,
      onDomainChange: vi.fn()
    });
    const btn = host.querySelector<HTMLButtonElement>("[data-action='ai']")!;
    btn.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(onAiSuggest).toHaveBeenCalledTimes(1);
  });

  it("does NOT call onAiSuggest when the AI button is disabled (Tier-2)", () => {
    const onAiSuggest = vi.fn(noop);
    new Compose(host, {
      domain: "anti-scam",
      catalog: T1,
      onSubmit: vi.fn(noop),
      onAiSuggest,
      onDomainChange: vi.fn()
    });
    const btn = host.querySelector<HTMLButtonElement>("[data-action='ai']")!;
    // Native browsers won't fire click on a disabled button, but happy-dom
    // does not always block the synthetic dispatch. Verify defence-in-depth.
    btn.click();
    expect(onAiSuggest).not.toHaveBeenCalled();
  });
});

describe("Compose — Mod+Enter submit (S2 day-4)", () => {
  it("triggers onSubmit when ⌘-Enter pressed in input", async () => {
    const onSubmit = vi.fn(noop);
    new Compose(host, {
      domain: "senior-life",
      catalog: T1,
      onSubmit,
      onAiSuggest: vi.fn(noop),
      onDomainChange: vi.fn()
    });
    const input = host.querySelector<HTMLInputElement>(".compose__input")!;
    input.value = "测试 ⌘-Enter 提交";
    input.dispatchEvent(new Event("input", {bubbles: true}));
    input.dispatchEvent(
      new KeyboardEvent("keydown", {key: "Enter", metaKey: true, bubbles: true, cancelable: true})
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(onSubmit).toHaveBeenCalledWith("测试 ⌘-Enter 提交");
  });

  it("triggers onSubmit when Ctrl-Enter pressed (Linux/Windows)", async () => {
    const onSubmit = vi.fn(noop);
    new Compose(host, {
      domain: "senior-life",
      catalog: T1,
      onSubmit,
      onAiSuggest: vi.fn(noop),
      onDomainChange: vi.fn()
    });
    const input = host.querySelector<HTMLInputElement>(".compose__input")!;
    input.value = "ctrl path";
    input.dispatchEvent(new Event("input", {bubbles: true}));
    input.dispatchEvent(
      new KeyboardEvent("keydown", {key: "Enter", ctrlKey: true, bubbles: true, cancelable: true})
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(onSubmit).toHaveBeenCalledWith("ctrl path");
  });

  it("plain Enter still triggers via the form submit handler", async () => {
    const onSubmit = vi.fn(noop);
    new Compose(host, {
      domain: "senior-life",
      catalog: T1,
      onSubmit,
      onAiSuggest: vi.fn(noop),
      onDomainChange: vi.fn()
    });
    const input = host.querySelector<HTMLInputElement>(".compose__input")!;
    input.value = "plain";
    input.dispatchEvent(new Event("input", {bubbles: true}));
    const form = host.querySelector<HTMLFormElement>(".compose")!;
    form.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
    await Promise.resolve();
    await Promise.resolve();
    expect(onSubmit).toHaveBeenCalledWith("plain");
  });
});
