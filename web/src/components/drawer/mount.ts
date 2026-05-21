/**
 * Drawer host — wires `$drawer`, `$entries`, `$jobs` to a SplitDrawer
 * instance that auto-opens / auto-closes in response to store changes.
 *
 * Single-instance contract:
 *   Only ONE SplitDrawer ever exists in the DOM at a time. This module
 *   keeps a private `current` reference and destroys+rebuilds it on
 *   significant drawer-state changes (entry switch). Tab switches
 *   re-render the existing instance via `update()`.
 *
 * The data adapter (entry+job → header / left / tab props) lives here
 * — that's by design. Tab components stay pure and easy to test.
 */

import {router} from "../../router";
import {$drawer, $entries, $jobs} from "../../store";
import type {ClientEntry, ClientJob} from "../../types/api";
import type {DomainId, DrawerTab, DrawerState} from "../../types/index";
import {safeDomain} from "../../lib/state-guards";

import {SplitDrawer, type SplitDrawerHeader, type SplitDrawerTabChangeDetail} from "./SplitDrawer";
import {OverviewTab} from "./tabs/OverviewTab";
import {ComplianceTab, type ComplianceTabCounts} from "./tabs/ComplianceTab";
import {AssetsTab, type AssetsTabModel, type AssetSceneItem} from "./tabs/AssetsTab";
import {PublishTab, type PublishTabFields} from "./tabs/PublishTab";

import type {ComplianceDelta} from "../../types/compliance-delta";

interface DraftLike {
  complianceDeltas?: ReadonlyArray<ComplianceDelta>;
  domainCompliance?: {
    softenCount?: number;
    blockCount?: number;
    warnCount?: number;
  };
  domainDrift?: {totalHits?: number};
  plan?: {
    title?: string;
    description?: string;
    tags?: ReadonlyArray<string>;
    scenes?: ReadonlyArray<unknown>;
  };
  publish?: {
    displayTitle?: string;
    fullTitle?: string;
    description?: string;
    hashtags?: ReadonlyArray<string>;
  };
}

/** Read `job.snapshot` defensively — its shape is `unknown` upstream. */
const readDraft = (job: ClientJob | null): DraftLike => {
  const snap = job?.snapshot;
  if (snap && typeof snap === "object") {
    const draft = (snap as {draft?: unknown}).draft;
    if (draft && typeof draft === "object") return draft as DraftLike;
  }
  return {};
};

const resolveDomain = (entry: ClientEntry | null, job: ClientJob | null): DomainId => {
  const fromEntry = entry?.metadata as Record<string, unknown> | null | undefined;
  if (typeof fromEntry?.domainId === "string") {
    return safeDomain(fromEntry.domainId);
  }
  const fromJob = job?.request?.domainId;
  if (typeof fromJob === "string") return safeDomain(fromJob);
  return "senior-life";
};

const STATUS_TONE: Record<string, "success" | "warn" | "danger" | "neutral"> = {
  pending: "neutral",
  generating: "warn",
  ready: "success",
  scheduled: "warn",
  publishing: "warn",
  published: "success",
  failed: "danger"
};

const buildHeader = (
  entry: ClientEntry | null,
  job: ClientJob | null
): SplitDrawerHeader => {
  const id = entry?.id ?? job?.id ?? "—";
  const status = entry?.status ?? "pending";
  const tone = STATUS_TONE[status] ?? "neutral";
  const draft = readDraft(job);
  const title =
    draft.plan?.title ??
    draft.publish?.fullTitle ??
    (typeof job?.request?.topic === "string" ? job.request.topic : `条目 ${id}`);
  const autoFixCount =
    (draft.domainCompliance?.softenCount ?? 0) +
    (draft.domainCompliance?.warnCount ?? 0) +
    (draft.domainDrift?.totalHits ?? 0);
  return {
    entryId: id,
    title,
    statusLabel: status,
    statusTone: tone,
    domain: resolveDomain(entry, job),
    autoFixCount
  };
};

const buildCounts = (job: ClientJob | null): ComplianceTabCounts => {
  const draft = readDraft(job);
  return {
    block: draft.domainCompliance?.blockCount ?? 0,
    soften: draft.domainCompliance?.softenCount ?? 0,
    warn: draft.domainCompliance?.warnCount ?? 0,
    drift: draft.domainDrift?.totalHits ?? 0
  };
};

const buildAssets = (job: ClientJob | null): AssetsTabModel => {
  const result = job?.result ?? {};
  const r = result as Record<string, unknown>;
  // Defensive read — manifest path is documented; we expose it as the
  // "open folder" anchor when present.
  const bundleDir = typeof r.bundleDir === "string" ? r.bundleDir : null;
  const bundleDirHref = bundleDir ? `/files/${bundleDir.replace(/^\/+/, "")}` : null;
  const scenes: AssetSceneItem[] = [];
  const draft = readDraft(job);
  const planScenes = Array.isArray(draft.plan?.scenes) ? draft.plan!.scenes! : [];
  planScenes.forEach((raw, idx) => {
    const s = (raw as Record<string, unknown> | null | undefined) ?? {};
    const imageUrl = typeof s.imageUrl === "string" ? s.imageUrl : null;
    const imageName = typeof s.imageName === "string" ? s.imageName : null;
    const tts = typeof s.ttsDurationSeconds === "number" ? s.ttsDurationSeconds : null;
    scenes.push({
      id: typeof s.id === "string" ? s.id : `scene-${idx + 1}`,
      index: idx + 1,
      imageUrl,
      imageName,
      ttsDurationSeconds: tts
    });
  });
  return {
    finalVideoUrl: typeof r.videoUrl === "string" ? r.videoUrl : null,
    finalCoverUrl: typeof r.coverImageUrl === "string" ? r.coverImageUrl : null,
    bundleDirHref,
    scenes
  };
};

const buildPublishFields = (
  entry: ClientEntry | null,
  job: ClientJob | null
): PublishTabFields => {
  const draft = readDraft(job);
  const result = (job?.result ?? {}) as Record<string, unknown>;
  const ideaFromJob =
    typeof job?.request?.topic === "string" ? job.request.topic : "";
  const title =
    draft.publish?.displayTitle ??
    draft.publish?.fullTitle ??
    draft.plan?.title ??
    ideaFromJob;
  const description =
    draft.publish?.description ??
    (typeof result.description === "string" ? result.description : draft.plan?.description ?? "");
  const tagArr = draft.publish?.hashtags ?? draft.plan?.tags ?? [];
  const hashtags = tagArr
    .map((t) => (t.startsWith("#") ? t : `#${t}`))
    .join(" ");
  const bundleDir = typeof result.bundleDir === "string" ? result.bundleDir : null;
  const bundleDirHref = bundleDir ? `/files/${bundleDir.replace(/^\/+/, "")}` : null;
  return {
    title: title ?? "",
    description: description ?? "",
    hashtags,
    coverUrl: typeof result.coverImageUrl === "string" ? result.coverImageUrl : null,
    videoUrl: typeof result.videoUrl === "string" ? result.videoUrl : null,
    bundleDirHref
  };
};

/** Build the "left plan" content node — a thin summary. */
const buildLeftContent = (
  entry: ClientEntry | null,
  job: ClientJob | null
): HTMLElement => {
  const draft = readDraft(job);
  const host = document.createElement("div");
  host.className = "split-drawer-left-panel";
  const lines: string[] = [];
  if (draft.plan?.title) lines.push(`<div class="plan-title">${escape(draft.plan.title)}</div>`);
  if (Array.isArray(draft.plan?.scenes) && draft.plan!.scenes!.length > 0) {
    lines.push(
      `<ul class="plan-scenes">${draft.plan!.scenes!
        .map((raw, idx) => {
          const s = (raw as Record<string, unknown> | null | undefined) ?? {};
          const title = typeof s.title === "string" ? s.title : `场景 ${idx + 1}`;
          return `<li class="plan-scene"><span>${idx + 1}.</span> ${escape(title)}</li>`;
        })
        .join("")}</ul>`
    );
  }
  if (lines.length === 0) {
    lines.push(`<div class="plan-empty">尚无 plan 数据</div>`);
  }
  host.innerHTML = lines.join("");
  return host;
};

// Local escape — keeps mount.ts self-contained for the left-panel inner string.
const escape = (raw: string): string =>
  raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

interface DrawerHostHandle {
  destroy(): void;
}

/**
 * Mount the drawer host. Returns a handle that the boot sequence can
 * call to tear down (e.g. during HMR).
 */
export const mountDrawerHost = (host: HTMLElement): DrawerHostHandle => {
  let drawer: SplitDrawer | null = null;
  let currentEntryId: string | null = null;
  // Track child tab instance so we can destroy() it on tab switch.
  let activeTabInstance: { destroy(): void } | null = null;

  const rebuild = (state: DrawerState): void => {
    if (!state) {
      // close
      if (drawer) {
        drawer.destroy();
        drawer = null;
      }
      if (activeTabInstance) {
        activeTabInstance.destroy();
        activeTabInstance = null;
      }
      host.replaceChildren();
      currentEntryId = null;
      return;
    }

    const entries = $entries.get();
    const entry = entries[state.entryId] ?? null;
    const jobs = $jobs.get();
    const jobId = entry?.runId ?? state.entryId;
    const job = jobs[jobId] ?? null;

    const header = buildHeader(entry, job);

    // Build the active tab content.
    const tabHost = document.createElement("div");
    tabHost.className = "split-drawer-tab-host";
    const tab = state.tab;
    if (tab === "overview") {
      activeTabInstance?.destroy();
      const ov = new OverviewTab(tabHost, {
        entry,
        job,
        title: header.title,
        autoFixCount: header.autoFixCount ?? 0,
        tier: readTier(entry)
      });
      activeTabInstance = ov;
      // OverviewTab extends Component<...> so it has addEventListener from
      // EventTarget. Action wiring is M3 work — for now we just register a
      // listener so the contract (events fire) is testable.
      ov.addEventListener("action", () => {
        // Action handling will be wired in M3; no-op for now.
      });
    } else if (tab === "compliance") {
      activeTabInstance?.destroy();
      const draft = readDraft(job);
      activeTabInstance = new ComplianceTab(tabHost, {
        deltas: (draft.complianceDeltas ?? []) as ReadonlyArray<ComplianceDelta>,
        counts: buildCounts(job)
      });
    } else if (tab === "assets") {
      activeTabInstance?.destroy();
      activeTabInstance = new AssetsTab(tabHost, {model: buildAssets(job)});
    } else if (tab === "publish") {
      activeTabInstance?.destroy();
      activeTabInstance = new PublishTab(tabHost, {
        entry,
        fields: buildPublishFields(entry, job)
      });
    } else {
      // trace tab — placeholder; M3 will wire $jobLogs
      activeTabInstance?.destroy();
      activeTabInstance = null;
      tabHost.innerHTML = `<div class="split-drawer-trace-placeholder">trace tab 将在 M3 接入</div>`;
    }

    const leftContent = buildLeftContent(entry, job);

    const status = entry?.status ?? "pending";
    const publishEnabled =
      status === "ready" ||
      status === "scheduled" ||
      status === "publishing" ||
      status === "failed" ||
      status === "published";

    const tabs = [
      {id: "overview" as DrawerTab, label: "概览"},
      {
        id: "compliance" as DrawerTab,
        label: "合规",
        badge: buildCounts(job).soften + buildCounts(job).warn || null
      },
      {id: "assets" as DrawerTab, label: "资产"},
      {id: "publish" as DrawerTab, label: "发布", enabled: publishEnabled}
    ];

    if (drawer && currentEntryId === state.entryId) {
      // Same entry, just re-render with the new tab & data.
      drawer.update({
        open: true,
        header,
        tabs,
        activeTab: state.tab,
        leftContent,
        tabContent: tabHost
      });
      return;
    }

    // Different entry (or first open) — destroy old, build new.
    if (drawer) drawer.destroy();
    drawer = new SplitDrawer(host, {
      open: true,
      header,
      tabs,
      activeTab: state.tab,
      leftContent,
      tabContent: tabHost
    });
    currentEntryId = state.entryId;

    drawer.addEventListener("close", () => {
      router.setDrawer(null);
    });
    drawer.addEventListener("tab-change", (e) => {
      const next = (e as CustomEvent<SplitDrawerTabChangeDetail>).detail;
      router.setDrawerTab(next.tab);
    });
  };

  const unsubDrawer = $drawer.subscribe((next) => rebuild(next));
  const unsubEntries = $entries.subscribe(() => {
    const state = $drawer.get();
    if (state) rebuild(state);
  });
  const unsubJobs = $jobs.subscribe(() => {
    const state = $drawer.get();
    if (state) rebuild(state);
  });

  return {
    destroy(): void {
      unsubDrawer();
      unsubEntries();
      unsubJobs();
      if (drawer) drawer.destroy();
      if (activeTabInstance) activeTabInstance.destroy();
      host.replaceChildren();
    }
  };
};

const readTier = (entry: ClientEntry | null): string | null => {
  const meta = entry?.metadata as Record<string, unknown> | null | undefined;
  if (typeof meta?.tier === "string") return meta.tier;
  return null;
};
