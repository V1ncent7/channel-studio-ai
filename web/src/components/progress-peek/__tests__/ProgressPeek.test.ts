/**
 * @vitest-environment happy-dom
 *
 * ProgressPeek — hover popover with latest log lines.
 *
 * Covers:
 *   - renders the active node label + summary
 *   - renders log lines newest-first, max 6
 *   - renders "暂无日志" when log buffer is empty
 *   - subscribes to $jobLogs updates and repaints
 *   - failed state surfaces error in subline
 *   - destroy() releases store listeners
 */

import {beforeEach, afterEach, describe, expect, it} from "vitest";
import {showProgressPeek, dismissProgressPeek} from "../ProgressPeek";
import type {ProgressPeek} from "../ProgressPeek";
import {$jobs, $jobLogs} from "../../../store/jobs";

let anchor: HTMLElement;
let peek: ProgressPeek | null = null;

const resetStores = (): void => {
  $jobs.set({});
  $jobLogs.set({});
};

beforeEach(() => {
  resetStores();
  anchor = document.createElement("div");
  // Provide a bounding rect by attaching to the DOM at a fixed-ish spot.
  anchor.style.position = "absolute";
  anchor.style.top = "100px";
  anchor.style.left = "100px";
  anchor.style.width = "80px";
  anchor.style.height = "12px";
  document.body.appendChild(anchor);
});

afterEach(() => {
  if (peek) {
    dismissProgressPeek(peek);
    peek = null;
  }
  document.body.querySelectorAll(".progress-peek-host").forEach((n) => n.remove());
  anchor.remove();
});

describe("ProgressPeek — render", () => {
  it("renders 等待中 + empty log list when job is missing", () => {
    peek = showProgressPeek("job-x", anchor);
    const head = document.querySelector<HTMLElement>(
      ".progress-peek__head-label"
    );
    expect(head?.textContent).toContain("等待中");
    const empty = document.querySelector(".progress-peek__empty");
    expect(empty).not.toBeNull();
  });

  it("renders newest-first log lines (max 6)", () => {
    const now = Date.now();
    const logs = Array.from({length: 8}).map((_, i) => ({
      jobId: "job-1",
      stage: "creative",
      at: new Date(now - (8 - i) * 1000).toISOString(),
      message: `line ${i + 1}`
    }));
    $jobLogs.set({"job-1": logs});
    $jobs.set({
      "job-1": {
        id: "job-1",
        status: "running",
        request: {topic: "x"},
        domainId: "senior-life",
        createdAt: new Date(now - 60_000).toISOString(),
        updatedAt: new Date(now).toISOString()
      } as never
    });

    peek = showProgressPeek("job-1", anchor);
    const rows = document.querySelectorAll(".progress-peek__log");
    expect(rows.length).toBe(6);
    // Newest first.
    expect(rows[0].textContent).toContain("line 8");
    expect(rows[5].textContent).toContain("line 3");
  });

  it("subscribes to $jobLogs and repaints on append", () => {
    $jobs.set({
      "job-2": {
        id: "job-2",
        status: "running",
        request: {topic: "x"},
        domainId: "senior-life",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      } as never
    });
    $jobLogs.set({"job-2": []});

    peek = showProgressPeek("job-2", anchor);
    expect(document.querySelector(".progress-peek__empty")).not.toBeNull();

    // Append a log line via store.
    $jobLogs.setKey("job-2", [
      {
        jobId: "job-2",
        stage: "creative",
        at: new Date().toISOString(),
        message: "spark idea"
      }
    ]);

    expect(document.querySelector(".progress-peek__empty")).toBeNull();
    expect(document.querySelector(".progress-peek__log-msg")?.textContent).toContain(
      "spark idea"
    );
  });

  it("failed job: data-state=failed, subline carries errorHint", () => {
    $jobs.set({
      "job-3": {
        id: "job-3",
        status: "failed",
        request: {topic: "x"},
        domainId: "senior-life",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        errorHint: "Ark 余额不足"
      } as never
    });
    peek = showProgressPeek("job-3", anchor);
    const root = document.querySelector<HTMLElement>(".progress-peek");
    expect(root?.dataset.state).toBe("failed");
    const sub = document.querySelector(".progress-peek__head-sub");
    expect(sub?.textContent).toContain("Ark 余额不足");
  });
});

describe("ProgressPeek — lifecycle", () => {
  it("destroy() removes the host element via dismissProgressPeek()", () => {
    peek = showProgressPeek("job-x", anchor);
    expect(document.querySelectorAll(".progress-peek-host").length).toBe(1);
    dismissProgressPeek(peek);
    peek = null;
    expect(document.querySelectorAll(".progress-peek-host").length).toBe(0);
  });

  it("self-destructs when anchor is removed from DOM and reposition fires", () => {
    peek = showProgressPeek("job-x", anchor);
    expect(document.querySelector(".progress-peek")).not.toBeNull();
    anchor.remove();
    // Trigger a reposition via scroll — peek should detect anchor.isConnected
    // === false and self-destroy.
    window.dispatchEvent(new Event("scroll"));
    expect(document.querySelector(".progress-peek")).toBeNull();
  });
});
