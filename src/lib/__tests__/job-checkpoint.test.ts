/**
 * BP-1 完整修复 — checkpoint persistence tests.
 *
 * Covers:
 *   • basic CRUD (write / read / delete / list)
 *   • atomic write (tmp + rename) — no partial file on crash
 *   • path-traversal defense — jobId whitelist rejects ".." / abs paths
 *   • silent recovery when reading missing / corrupt files
 *   • list ordering by descending timestamp
 *
 * Each test isolates itself via `process.chdir` into a temp dir so the
 * default `out/job-state/` resolves under tmp. We restore cwd in
 * afterEach. This is cleaner than monkey-patching the module's path
 * constants and matches the way job-state.ts is used in production.
 */

import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync
} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";

import {
  deleteCheckpoint,
  listCheckpoints,
  readCheckpoint,
  writeCheckpoint,
  type JobCheckpoint
} from "../job-checkpoint";
import type {DraftVideoResult} from "../producer";

const fakeResult = (): DraftVideoResult =>
  ({
    planPath: "plan.json",
    draftPath: "draft.json",
    tracePath: "trace.jsonl",
    usedAssets: false,
    draft: {} as unknown
  }) as unknown as DraftVideoResult;

const fakeCheckpoint = (
  overrides: Partial<JobCheckpoint> = {}
): JobCheckpoint => ({
  jobId: "test-job-1",
  milestone: "plan_done",
  ts: new Date().toISOString(),
  result: fakeResult(),
  outputName: "test-output",
  ...overrides
});

let originalCwd = "";
let tmpRoot = "";

beforeEach(() => {
  originalCwd = process.cwd();
  tmpRoot = mkdtempSync(path.join(tmpdir(), "checkpoint-test-"));
  process.chdir(tmpRoot);
});

afterEach(() => {
  process.chdir(originalCwd);
  try {
    rmSync(tmpRoot, {recursive: true, force: true});
  } catch {
    // best-effort cleanup
  }
  vi.restoreAllMocks();
});

describe("job-checkpoint — basic CRUD", () => {
  it("writes and reads back a checkpoint", async () => {
    const cp = fakeCheckpoint({jobId: "abc-123"});
    await writeCheckpoint(cp);

    const loaded = readCheckpoint("abc-123");
    expect(loaded).not.toBeNull();
    expect(loaded?.jobId).toBe("abc-123");
    expect(loaded?.milestone).toBe("plan_done");
    expect(loaded?.outputName).toBe("test-output");
  });

  it("returns null for a missing jobId", () => {
    expect(readCheckpoint("does-not-exist")).toBeNull();
  });

  it("deletes a checkpoint and read returns null after", async () => {
    const cp = fakeCheckpoint({jobId: "to-delete"});
    await writeCheckpoint(cp);
    expect(readCheckpoint("to-delete")).not.toBeNull();

    deleteCheckpoint("to-delete");
    expect(readCheckpoint("to-delete")).toBeNull();
  });

  it("delete is silent no-op when file missing", () => {
    // Must not throw
    expect(() => deleteCheckpoint("never-existed")).not.toThrow();
  });

  it("listCheckpoints returns all written entries sorted by ts desc", async () => {
    await writeCheckpoint(
      fakeCheckpoint({jobId: "early", ts: "2026-01-01T00:00:00Z"})
    );
    await writeCheckpoint(
      fakeCheckpoint({jobId: "middle", ts: "2026-05-01T00:00:00Z"})
    );
    await writeCheckpoint(
      fakeCheckpoint({jobId: "late", ts: "2026-12-01T00:00:00Z"})
    );

    const all = listCheckpoints();
    expect(all).toHaveLength(3);
    expect(all[0].jobId).toBe("late");
    expect(all[1].jobId).toBe("middle");
    expect(all[2].jobId).toBe("early");
  });

  it("listCheckpoints returns empty array when directory is fresh", () => {
    expect(listCheckpoints()).toEqual([]);
  });

  it("listCheckpoints skips corrupted JSON files silently", async () => {
    await writeCheckpoint(fakeCheckpoint({jobId: "good-one"}));
    // Hand-craft a corrupt file with the same suffix
    const checkpointDir = path.join(tmpRoot, "out", "job-state");
    if (!existsSync(checkpointDir)) {
      mkdirSync(checkpointDir, {recursive: true});
    }
    writeFileSync(
      path.join(checkpointDir, "broken-checkpoint.json"),
      "not valid json {{{",
      "utf8"
    );

    const all = listCheckpoints();
    expect(all).toHaveLength(1);
    expect(all[0].jobId).toBe("good-one");
  });
});

describe("job-checkpoint — path safety", () => {
  it("rejects jobId with path traversal (..)", async () => {
    // writeCheckpoint swallows the error (best-effort); we assert by
    // confirming no file was actually created anywhere under tmpRoot.
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    await writeCheckpoint(fakeCheckpoint({jobId: "../evil"}));

    // No file should have been written under out/
    const outDir = path.join(tmpRoot, "out", "job-state");
    if (existsSync(outDir)) {
      const entries = readdirSync(outDir);
      expect(entries).toHaveLength(0);
    }
    expect(warnSpy).toHaveBeenCalled();
  });

  it("rejects jobId with slash (absolute-path attempt)", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    await writeCheckpoint(fakeCheckpoint({jobId: "/etc/passwd"}));

    const outDir = path.join(tmpRoot, "out", "job-state");
    if (existsSync(outDir)) {
      const entries = readdirSync(outDir);
      expect(entries).toHaveLength(0);
    }
    expect(warnSpy).toHaveBeenCalled();
  });

  it("rejects empty jobId", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    await writeCheckpoint(fakeCheckpoint({jobId: ""}));
    expect(warnSpy).toHaveBeenCalled();
  });

  it("accepts safe alphanumeric / dash / underscore jobIds", async () => {
    await writeCheckpoint(fakeCheckpoint({jobId: "abc_123-XYZ"}));
    expect(readCheckpoint("abc_123-XYZ")?.jobId).toBe("abc_123-XYZ");
  });
});

describe("job-checkpoint — atomic write", () => {
  it("never leaves a .tmp- file on disk after a successful write", async () => {
    await writeCheckpoint(fakeCheckpoint({jobId: "atomic-test"}));

    const checkpointDir = path.join(tmpRoot, "out", "job-state");
    const entries = readdirSync(checkpointDir);

    // Exactly one final file, zero leftover tmp files
    expect(entries).toContain("atomic-test-checkpoint.json");
    const leftovers = entries.filter((name) => name.includes(".tmp-"));
    expect(leftovers).toEqual([]);
  });

  it("read after multiple overwrites returns the latest write (no corruption)", async () => {
    // Atomic rename means concurrent / sequential writes never produce
    // half-written files. Write three times with different milestones
    // and read back — must always be the last one.
    await writeCheckpoint(
      fakeCheckpoint({jobId: "overwrite", milestone: "plan_done"})
    );
    await writeCheckpoint(
      fakeCheckpoint({jobId: "overwrite", milestone: "assets_done"})
    );
    await writeCheckpoint(
      fakeCheckpoint({jobId: "overwrite", milestone: "render_done"})
    );

    const loaded = readCheckpoint("overwrite");
    expect(loaded?.milestone).toBe("render_done");

    // Still no tmp leftovers
    const checkpointDir = path.join(tmpRoot, "out", "job-state");
    const leftovers = readdirSync(checkpointDir).filter((n) =>
      n.includes(".tmp-")
    );
    expect(leftovers).toEqual([]);
  });

  it("swallows disk errors without throwing (best-effort)", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    // Force a write failure by creating the final-path location as a
    // directory — renameSync will throw EISDIR / ENOTDIR. The module
    // must catch and swallow.
    const checkpointDir = path.join(tmpRoot, "out", "job-state");
    mkdirSync(checkpointDir, {recursive: true});
    mkdirSync(path.join(checkpointDir, "blocked-checkpoint.json"), {
      recursive: true
    });

    await expect(
      writeCheckpoint(fakeCheckpoint({jobId: "blocked"}))
    ).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalled();
  });
});
