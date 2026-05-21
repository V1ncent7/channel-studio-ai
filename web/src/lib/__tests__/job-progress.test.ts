/**
 * job-progress — derive 5-node skeleton state from ClientJob + logs.
 *
 * Tests cover:
 *   - empty job → idle
 *   - running with no logs → creative active
 *   - script log → activeIndex advances
 *   - succeeded → all 5 done
 *   - failed → currently-active node failed with errorHint
 *   - cancelled → failed with canonical hint
 *   - monotonic guard: stale earlier event doesn't retreat activeIndex
 *   - eventTag lookup beats regex fallback
 *   - warning flag propagates from classifyLog
 *   - rendering metadata: 5 nodes, canonical labels
 */

import {describe, expect, it} from "vitest";

import {deriveProgressFromJob, PROGRESS_NODE_ORDER, labelForNode} from "../job-progress";
import type {ClientJob} from "../../types/api";
import type {JobLogEntry} from "../../store/jobs";

const makeJob = (overrides: Partial<ClientJob> = {}): ClientJob => ({
  id: "job-1",
  status: "running",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  request: {topic: "test"},
  ...overrides
});

const log = (
  msg: string,
  stage = "script",
  extras: Partial<JobLogEntry> = {}
): JobLogEntry => ({
  jobId: "job-1",
  stage,
  at: new Date().toISOString(),
  message: msg,
  ...extras
});

describe("deriveProgressFromJob — bookkeeping", () => {
  it("returns 5 nodes in canonical order", () => {
    const state = deriveProgressFromJob(undefined);
    expect(state.nodes.length).toBe(5);
    expect(state.nodes.map((n) => n.id)).toEqual(PROGRESS_NODE_ORDER);
  });

  it("exposes a label for each node", () => {
    expect(labelForNode("creative")).toBe("创意脑暴");
    expect(labelForNode("render")).toBe("渲染发布");
  });
});

describe("deriveProgressFromJob — idle / empty", () => {
  it("returns idle status when job is undefined", () => {
    const s = deriveProgressFromJob(undefined);
    expect(s.overallStatus).toBe("idle");
    expect(s.activeIndex).toBe(-1);
    expect(s.nodes.every((n) => n.state === "pending")).toBe(true);
  });
});

describe("deriveProgressFromJob — running with no classified logs", () => {
  it("falls back to creative active when status=running and no logs match", () => {
    const s = deriveProgressFromJob(makeJob({status: "running"}), []);
    expect(s.overallStatus).toBe("running");
    expect(s.activeIndex).toBe(0);
    expect(s.nodes[0].state).toBe("active");
    expect(s.nodes[1].state).toBe("pending");
  });
});

describe("deriveProgressFromJob — script transition", () => {
  it("advances activeIndex to script when a script log lands", () => {
    const s = deriveProgressFromJob(makeJob({status: "running"}), [
      log("开始写第 1 版脚本")
    ]);
    expect(s.activeIndex).toBe(1);
    expect(s.nodes[0].state).toBe("done");
    expect(s.nodes[1].state).toBe("active");
  });

  it("propagates 'done' when 脚本达标 is seen", () => {
    const s = deriveProgressFromJob(makeJob({status: "running"}), [
      log("脚本达标，进入合规检查")
    ]);
    expect(s.nodes[1].state).toBe("done");
  });
});

describe("deriveProgressFromJob — terminal succeeded", () => {
  it("forces all 5 nodes to done", () => {
    const s = deriveProgressFromJob(makeJob({status: "succeeded"}), [
      log("开始写脚本")
    ]);
    expect(s.overallStatus).toBe("succeeded");
    expect(s.nodes.every((n) => n.state === "done")).toBe(true);
  });
});

describe("deriveProgressFromJob — terminal failed", () => {
  it("flips the active node to failed and reads errorHint", () => {
    const job = {
      ...makeJob({status: "failed"}),
      ...({errorHint: "Ark 余额不足，已切换 OpenAI"} as Record<string, unknown>)
    } as ClientJob;
    const s = deriveProgressFromJob(job, [log("开始写第 1 版脚本")]);
    expect(s.overallStatus).toBe("failed");
    expect(s.nodes[1].state).toBe("failed");
    expect(s.nodes[1].error).toContain("Ark 余额不足");
  });

  it("falls back to canonical message when errorHint is absent", () => {
    const s = deriveProgressFromJob(makeJob({status: "failed"}), []);
    expect(s.overallStatus).toBe("failed");
    const failed = s.nodes.find((n) => n.state === "failed");
    expect(failed?.error).toBe("任务失败");
  });
});

describe("deriveProgressFromJob — terminal cancelled", () => {
  it("flips current node to failed with cancelled hint", () => {
    const s = deriveProgressFromJob(makeJob({status: "cancelled"}), [
      log("开始写第 1 版脚本")
    ]);
    expect(s.overallStatus).toBe("failed");
    expect(s.nodes[1].state).toBe("failed");
    expect(s.nodes[1].error).toContain("取消");
  });
});

describe("deriveProgressFromJob — monotonic guard", () => {
  it("does NOT retreat activeIndex when a stale earlier log appears", () => {
    const s = deriveProgressFromJob(makeJob({status: "running"}), [
      log("开始渲染最终成片", "render"),
      log("创意纲要已生成", "script") // late arrival, should not pull back
    ]);
    expect(s.activeIndex).toBe(4);
    expect(s.nodes[4].state).toBe("active");
  });
});

describe("deriveProgressFromJob — eventTag lookup beats regex", () => {
  it("uses KNOWN_TAGS when an eventTag is present", () => {
    const entry: JobLogEntry & {eventTag?: string} = {
      jobId: "job-1",
      stage: "system",
      at: new Date().toISOString(),
      message: "完全无关的中文字符串",
      eventTag: "agent.iteration.converged"
    };
    const s = deriveProgressFromJob(makeJob({status: "running"}), [
      entry as JobLogEntry
    ]);
    // converged → script done → activeIndex=script, script.state=done
    expect(s.nodes[1].state).toBe("done");
  });

  it("ignores unknown eventTags and falls through to regex", () => {
    const entry: JobLogEntry & {eventTag?: string} = {
      jobId: "job-1",
      stage: "system",
      at: new Date().toISOString(),
      message: "正在生成图片 1/5",
      eventTag: "totally.unknown.tag"
    };
    const s = deriveProgressFromJob(makeJob({status: "running"}), [
      entry as JobLogEntry
    ]);
    expect(s.activeIndex).toBe(3);
  });
});

describe("deriveProgressFromJob — warning flag", () => {
  it("marks node isWarning when CTA banned is seen", () => {
    const s = deriveProgressFromJob(makeJob({status: "running"}), [
      log("开始写脚本"),
      log("CTA 命中禁用短语，重写中")
    ]);
    expect(s.nodes[1].isWarning).toBe(true);
  });
});

describe("deriveProgressFromJob — last event text", () => {
  it("attaches the latest classified text to the matching node", () => {
    const s = deriveProgressFromJob(makeJob({status: "running"}), [
      log("开始写第 1 版脚本")
    ]);
    expect(s.nodes[1].lastEventText).toBeTruthy();
  });
});

describe("deriveProgressFromJob — cross-job isolation", () => {
  it("ignores logs that belong to a different job id", () => {
    const otherLog: JobLogEntry = {
      jobId: "job-2",
      stage: "script",
      at: new Date().toISOString(),
      message: "开始渲染"
    };
    const s = deriveProgressFromJob(makeJob({id: "job-1", status: "running"}), [
      otherLog
    ]);
    // No classified logs for job-1 → falls back to creative active.
    expect(s.activeIndex).toBe(0);
  });
});
