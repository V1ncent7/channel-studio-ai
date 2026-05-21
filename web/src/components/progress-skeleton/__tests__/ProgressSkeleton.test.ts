/**
 * @vitest-environment happy-dom
 *
 * ProgressSkeleton — verifies the 5-node render path against derived
 * states. We drive the component via the same `$jobs` + `$jobLogs`
 * stores it consumes in production; each test reset both at top.
 */

import {beforeEach, afterEach, describe, expect, it} from "vitest";

import {ProgressSkeleton} from "../ProgressSkeleton";
import {$jobs, $jobLogs} from "../../../store/jobs";
import type {ClientJob} from "../../../types/api";

let host: HTMLElement;

const makeJob = (overrides: Partial<ClientJob> = {}): ClientJob => ({
  id: "job-1",
  status: "running",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  request: {topic: "测试", domainId: "senior-life"},
  ...overrides
});

beforeEach(() => {
  host = document.createElement("div");
  $jobs.set({});
  $jobLogs.set({});
});

afterEach(() => {
  $jobs.set({});
  $jobLogs.set({});
});

describe("ProgressSkeleton — initial render", () => {
  it("renders 5 nodes, all pending when job is missing", () => {
    new ProgressSkeleton(host, {runId: "missing"});
    const nodes = host.querySelectorAll<HTMLElement>(".progress-skeleton__node");
    expect(nodes.length).toBe(5);
    for (const n of nodes) {
      expect(n.dataset.state).toBe("pending");
    }
  });

  it("includes 4 connectors between 5 nodes in horizontal layout", () => {
    new ProgressSkeleton(host, {runId: "x"});
    const connectors = host.querySelectorAll(".progress-skeleton__connector");
    expect(connectors.length).toBe(4);
  });
});

describe("ProgressSkeleton — active state from running job", () => {
  it("marks creative active when job is running with no logs yet", () => {
    $jobs.setKey("job-1", makeJob({status: "running"}));
    new ProgressSkeleton(host, {runId: "job-1"});
    const first = host.querySelector<HTMLElement>('[data-node="creative"]');
    expect(first?.dataset.state).toBe("active");
  });

  it("advances activeIndex when script-stage log lands", () => {
    $jobs.setKey("job-1", makeJob({status: "running"}));
    $jobLogs.setKey("job-1", [
      {
        jobId: "job-1",
        stage: "script",
        at: new Date().toISOString(),
        message: "开始写第 1 版脚本"
      }
    ]);
    new ProgressSkeleton(host, {runId: "job-1"});
    const creative = host.querySelector<HTMLElement>('[data-node="creative"]');
    const script = host.querySelector<HTMLElement>('[data-node="script"]');
    expect(creative?.dataset.state).toBe("done");
    expect(script?.dataset.state).toBe("active");
  });
});

describe("ProgressSkeleton — done state via succeeded", () => {
  it("marks all 5 nodes done when job.status='succeeded'", () => {
    $jobs.setKey("job-1", makeJob({status: "succeeded"}));
    new ProgressSkeleton(host, {runId: "job-1"});
    const nodes = host.querySelectorAll<HTMLElement>(".progress-skeleton__node");
    for (const n of nodes) {
      expect(n.dataset.state).toBe("done");
    }
  });
});

describe("ProgressSkeleton — failed state", () => {
  it("flips the currently-active node to failed when job.status='failed'", () => {
    $jobs.setKey("job-1", {
      ...makeJob({status: "failed"}),
      ...({errorHint: "Ark 余额不足，已切换 OpenAI"} as Record<string, unknown>)
    } as ClientJob);
    $jobLogs.setKey("job-1", [
      {
        jobId: "job-1",
        stage: "script",
        at: new Date().toISOString(),
        message: "开始写第 1 版脚本"
      }
    ]);
    new ProgressSkeleton(host, {runId: "job-1"});
    const script = host.querySelector<HTMLElement>('[data-node="script"]');
    expect(script?.dataset.state).toBe("failed");
    const errLine = host.querySelector<HTMLElement>(".progress-skeleton__error");
    expect(errLine?.textContent).toContain("Ark 余额不足");
  });
});

describe("ProgressSkeleton — state transition via store updates", () => {
  it("repaints when $jobs is updated after mount", () => {
    new ProgressSkeleton(host, {runId: "job-1"});
    let creative = host.querySelector<HTMLElement>('[data-node="creative"]');
    expect(creative?.dataset.state).toBe("pending");

    $jobs.setKey("job-1", makeJob({status: "running"}));
    creative = host.querySelector<HTMLElement>('[data-node="creative"]');
    expect(creative?.dataset.state).toBe("active");
  });
});

describe("ProgressSkeleton — showLabels=false hides labels", () => {
  it("hides text via data-show-labels=false (CSS handles the visibility)", () => {
    $jobs.setKey("job-1", makeJob({status: "running"}));
    new ProgressSkeleton(host, {runId: "job-1", showLabels: false});
    const root = host.querySelector<HTMLElement>(".progress-skeleton");
    expect(root?.dataset.showLabels).toBe("false");
    expect(root?.dataset.layout).toBe("horizontal");
  });

  it("renders 5 nodes regardless of showLabels", () => {
    $jobs.setKey("job-1", makeJob({status: "running"}));
    new ProgressSkeleton(host, {runId: "job-1", showLabels: false});
    const nodes = host.querySelectorAll<HTMLElement>(".progress-skeleton__node");
    expect(nodes.length).toBe(5);
  });
});

describe("ProgressSkeleton — vertical layout", () => {
  it("omits connectors in vertical layout", () => {
    new ProgressSkeleton(host, {runId: "job-1", layout: "vertical"});
    const connectors = host.querySelectorAll(".progress-skeleton__connector");
    expect(connectors.length).toBe(0);
    const root = host.querySelector<HTMLElement>(".progress-skeleton");
    expect(root?.dataset.layout).toBe("vertical");
  });
});

describe("ProgressSkeleton — listener cleanup on destroy", () => {
  it("does not repaint after destroy()", () => {
    $jobs.setKey("job-1", makeJob({status: "running"}));
    const skeleton = new ProgressSkeleton(host, {runId: "job-1"});
    skeleton.destroy();

    // Push an update that would change rendered state IF still subscribed.
    $jobs.setKey("job-1", makeJob({status: "succeeded"}));

    // The host should be empty (destroy clears it).
    expect(host.innerHTML).toBe("");
  });
});

describe("ProgressSkeleton — XSS defence", () => {
  it("escapes log message text before rendering", () => {
    $jobs.setKey("job-1", makeJob({status: "running"}));
    $jobLogs.setKey("job-1", [
      {
        jobId: "job-1",
        stage: "script",
        at: new Date().toISOString(),
        message: "<script>alert(1)</script>"
      }
    ]);
    new ProgressSkeleton(host, {runId: "job-1"});
    // The literal <script> tag must NOT appear as a real element.
    expect(host.querySelector("script")).toBeNull();
  });
});
