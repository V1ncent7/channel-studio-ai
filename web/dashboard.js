// ═══════════════════════════════════════════════════════════════
// 总览页（Kanban）数据层 + 渲染
// ───────────────────────────────────────────────────────────────
// 职责：
//   - 拉 /api/schedule（topics + entries）和 /api/jobs（in-flight/recent）
//   - 合并为 4 列（pool / generating / review / queue）渲染 kan-card
//   - 点卡片 → 打开 drawer-detail 抽屉（只读详情，下一步升级为可编辑审核）
//   - 一键生成 → POST /api/jobs（直接触发 Job，不经过 schedule）
//   - 订阅 /api/events SSE，有变化时重拉（简单粗暴优先）
// ═══════════════════════════════════════════════════════════════

import {
  toast, hotkey, apiJson, fmtRelTime, fmtAbsTime, fmtNumber,
  statusText, tierText, el, escapeHtml, debounce
} from "/ui.js";

// ── State ──────────────────────────────────────────────────

const state = {
  topics: [],           // Topic[]  — consumed=false
  entries: [],          // ScheduleEntry[]
  jobs: [],             // ClientJob[]
  jobById: new Map(),   // jobId → job
  lastFetchAt: 0,
  drawerItem: null      // 当前打开的 drawer 对象，供重渲用
};

// Entry status → column key
// status → kanban column. 4 columns map to stages:
//   pool: topic still in hot pool (not entry yet)
//   generating: pending/generating entries (pipeline running)
//   review: ready for human review (has real bundle)
//   queue: scheduled / publishing / published (真的要发 or 已发)
//   failed: everything broken — separate column so it doesn't pollute 发布排期
const ENTRY_COL = {
  pending: "generating",
  generating: "generating",
  ready: "review",
  scheduled: "queue",
  publishing: "queue",
  published: "queue",
  failed: "failed"   // 单独异常列，不再混进发布排期
};

// Job status → column key（ui-server JobStatus）
const JOB_COL = {
  queued: "generating",
  running: "generating",
  plan_ready: "generating",
  review_ready: "review",
  succeeded: "review",
  failed: "failed",
  cancelled: "failed"
};

// ── Fetch ──────────────────────────────────────────────────

function currentDomainId() {
  try { return localStorage.getItem("channel-studio.active-domain") || "senior-life"; }
  catch { return "senior-life"; }
}

async function fetchAll() {
  // Scope the Kanban view to the active Channel Studio domain. Topics,
  // schedule entries and jobs are all filtered on the server by the same
  // domain id — legacy records without metadata.domainId default to
  // senior-life so pre-repositioning data still appears under that domain.
  const domainId = currentDomainId();
  const q = `domainId=${encodeURIComponent(domainId)}`;
  const [sched, jobs] = await Promise.all([
    apiJson(`/api/schedule?${q}`),
    apiJson(`/api/jobs?${q}`)
  ]);
  state.topics = (sched.topics ?? []).slice();
  state.entries = (sched.entries ?? []).slice();
  state.jobs = (jobs.jobs ?? []).slice();
  state.jobById = new Map(state.jobs.map((j) => [j.id, j]));
  state.activeDomainId = domainId;
  state.lastFetchAt = Date.now();

  // Lazy-load the domain catalog once. Used for localised empty-state copy,
  // compose placeholder hints, and the domain-change toast. Single-flight
  // — subsequent calls reuse the cached map.
  if (!state.domainCatalog) {
    try {
      const dj = await apiJson("/api/domains");
      state.domainCatalog = new Map((dj.domains ?? []).map((d) => [d.id, d]));
    } catch {
      state.domainCatalog = new Map();
    }
  }
}

function domainLabel(id) {
  if (id === "__all__") return "全部垂类";
  return state.domainCatalog?.get(id)?.label ?? id;
}

function domainHashtagHint(id) {
  const tags = state.domainCatalog?.get(id)?.hashtagExamples ?? [];
  return tags.length ? tags.join(" ") : "";
}

// ── Column assembly ────────────────────────────────────────

function columnItems() {
  const cols = { pool: [], generating: [], review: [], queue: [], failed: [] };

  // 热点池：未消费的 topics，按 priority desc + createdAt desc
  const sortedTopics = state.topics.slice().sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return b.createdAt.localeCompare(a.createdAt);
  });
  for (const t of sortedTopics) cols.pool.push({ kind: "topic", data: t });

  // schedule entries
  const entryRunIds = new Set();
  const sortedEntries = state.entries.slice().sort((a, b) => {
    const aKey = a.scheduledAt || a.updatedAt;
    const bKey = b.scheduledAt || b.updatedAt;
    return aKey.localeCompare(bKey);
  });

  // Pre-pass: decide which entry cards are "passive" (no button for user)
  // while their linked job is "actionable" (review_ready/plan_ready needs a
  // human click to advance). In that case, swap the entry card out and let
  // the job card through so 渲染成片 / 审核 is discoverable — this is the
  // fix for "生成中卡住" where Kanban hid the only clickable surface.
  const ENTRY_PASSIVE = new Set(["pending", "generating"]);
  const JOB_ACTIONABLE = new Set(["review_ready", "plan_ready"]);
  const hiddenEntryIds = new Set();
  const forceShowJobIds = new Set();
  for (const e of sortedEntries) {
    if (!e.runId) continue;
    if (!ENTRY_PASSIVE.has(e.status)) continue;
    const j = state.jobById.get(e.runId);
    if (!j) continue;
    if (!JOB_ACTIONABLE.has(j.status)) continue;
    hiddenEntryIds.add(e.id);
    forceShowJobIds.add(j.id);
  }

  for (const e of sortedEntries) {
    if (hiddenEntryIds.has(e.id)) {
      // Still mark runId consumed so we don't double-show in generic dedup,
      // but the job will be let through via forceShowJobIds below.
      if (e.runId) entryRunIds.add(e.runId);
      continue;
    }
    const col = ENTRY_COL[e.status] ?? "queue";
    cols[col].push({ kind: "entry", data: e });
    if (e.runId) entryRunIds.add(e.runId);
  }

  // jobs that are not linked to any entry (直接用 hero 触发的一次性 Job)
  // Reality filter: orphan jobs claiming "succeeded"/"review_ready" without a
  // real publish bundle (manifestPath basename !== manifest.json) are legacy
  // drafts — they cannot be published, so they don't belong in "待审核".
  // Demote them to the queue column as historical records instead of
  // pretending they're actionable.
  const sortedJobs = state.jobs.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const j of sortedJobs) {
    // Force-show if entry-card was swapped out; otherwise apply dedup.
    if (entryRunIds.has(j.id) && !forceShowJobIds.has(j.id)) continue;
    let col = JOB_COL[j.status] ?? "generating";
    // `review_ready` with no bundle means pipeline is paused waiting for the
    // human-triggered render step — keep in 生成管线 so the "渲染成片" action
    // is discoverable there, not buried in 发布排期.
    if (j.status === "review_ready" && !hasRealBundle(j)) {
      col = "generating";
    }
    // `succeeded` without a real bundle = legacy draft that can't be published.
    // Demote to failed column as historical/anomalous record.
    if (j.status === "succeeded" && !hasRealBundle(j)) {
      col = "failed";
    }
    cols[col].push({ kind: "job", data: j });
  }

  return cols;
}

function hasRealBundle(job) {
  const p = job?.result?.manifestPath;
  if (typeof p !== "string") return false;
  // Must end with /manifest.json (bundle) — legacy jobs pointed to assets.json
  return p.endsWith("/manifest.json");
}

// ── Render ─────────────────────────────────────────────────

function renderKanban() {
  const cols = columnItems();
  renderColumn("pool", cols.pool);
  renderColumn("generating", cols.generating);
  renderColumn("review", cols.review);
  renderColumn("queue", cols.queue);
  renderColumn("failed", cols.failed);
  renderTopbarCounts(cols);
}

function renderColumn(key, items) {
  const body = document.querySelector(`[data-col="${key}"] .kanban__body`);
  const badge = document.querySelector(`[data-col="${key}"] .badge`);
  if (!body) return;
  body.removeAttribute("data-loading");
  if (items.length === 0) {
    body.replaceChildren(renderEmptyColumn(key));
  } else {
    body.replaceChildren(...items.map(buildCard));
  }
  if (badge) badge.textContent = String(items.length);
}

function renderEmptyColumn(key) {
  const label = domainLabel(state.activeDomainId ?? currentDomainId());
  const msg = {
    pool: `${label} 垂类暂无选题 —— 点右上角「✨ AI 建议」生成 5 条`,
    generating: `${label} 垂类暂无在途作业`,
    review: `${label} 垂类暂无待审视频`,
    queue: `${label} 垂类暂无排期`,
    failed: `${label} 垂类暂无异常`
  }[key] ?? "无任务";
  return el("div", {class: "empty"},
    el("div", {class: "empty__title", style: "color: var(--text-dim); font-size: var(--text-sm); padding: var(--space-6) var(--space-3); text-align: center;"}, msg)
  );
}

function renderTopbarCounts(cols) {
  const parts = document.querySelectorAll("[data-count]");
  const map = {
    pool: cols.pool.length,
    generating: cols.generating.length,
    review: cols.review.length
  };
  for (const node of parts) {
    const k = node.dataset.count;
    if (k in map) node.textContent = String(map[k]);
  }
}

// ── Card builder ───────────────────────────────────────────

function resolveCardDomain(kind, data) {
  if (kind === "topic") return (data.metadata && data.metadata.domainId) || "senior-life";
  if (kind === "job") return (data.request && data.request.domainId) || "senior-life";
  if (kind === "entry") {
    // Prefer the job's actual domain (may differ from the topic's domain when
    // a job was re-queued against a topic owned by a different vertical).
    const job = data.runId ? state.jobById?.get?.(data.runId) : null;
    if (job?.request?.domainId) return job.request.domainId;
    const t = state.topics?.find?.((x) => x.id === data.topicId);
    return (t?.metadata && t.metadata.domainId) || "senior-life";
  }
  return "senior-life";
}

function buildCard({ kind, data }) {
  const { status, tier, id, idShort, title, timeLabel, pill, actionBtn } = projectCard(kind, data);
  const showDomainBadge = (state.activeDomainId ?? currentDomainId()) === "__all__";
  const domainBadge = showDomainBadge
    ? el(
        "span",
        {
          class: "kan-card__domain",
          style: "font-size: var(--text-xs); color: var(--text-muted); padding: 1px 6px; border: 1px solid var(--border-subtle); border-radius: 999px; margin-right: 6px;"
        },
        domainLabel(resolveCardDomain(kind, data))
      )
    : null;

  // × button — appears on every card so the operator can always clear clutter.
  // Uses btn--icon.btn--xs for a 22×22 square that matches the existing action
  // button footprint. Hover-revealed (via .kan-card__delete CSS) so static
  // card rows stay quiet.
  const deleteBtn = el(
    "button",
    {
      class: "btn btn--icon btn--xs kan-card__delete",
      type: "button",
      title: "删除这张卡片",
      "aria-label": "删除",
      onClick: (ev) => { ev.stopPropagation(); handleDeleteCard(kind, data, title); }
    },
    "×"
  );

  return el(
    "article",
    {
      class: "kan-card",
      tabindex: "0",
      dataset: { status, kind, itemId: id },
      onClick: (ev) => {
        if (ev.target.closest("button")) return;
        openDrawer({ kind, data });
      }
    },
    [
      el("div", { class: "kan-card__top" }, [
        el("span", { class: "kan-card__id" }, idShort),
        ...(domainBadge ? [domainBadge] : []),
        el("span", { class: "kan-card__time" }, timeLabel),
        deleteBtn
      ]),
      el("h3", { class: "kan-card__title", title: title }, title),
      el("div", { class: "kan-card__meta" }, [
        pill,
        el("div", { class: "kan-card__action" }, [actionBtn])
      ])
    ]
  );
}

// ── Delete card ────────────────────────────────────────────
// One entrypoint per kind, mapped to the matching DELETE endpoint.
//   topic   → DELETE /api/topics/:id       (blocked if active entry exists)
//   entry   → DELETE /api/schedule/:id     (blocked if status is in-flight)
//   job     → DELETE /api/jobs/:id         (blocked if queued/running)
// Server returns 409 with a readable message when a guard fires; we surface
// that verbatim so the operator knows exactly what to unblock.
async function handleDeleteCard(kind, data, title) {
  const label = title ? `「${title.slice(0, 30)}${title.length > 30 ? "…" : ""}」` : "这张卡片";
  if (!confirm(`确定删除 ${label} 吗？此操作不可撤销。`)) return;

  const pathFor = (k, id) => {
    if (k === "topic") return `/api/topics/${id}`;
    if (k === "entry") return `/api/schedule/${id}`;
    if (k === "job")   return `/api/jobs/${id}`;
    return null;
  };
  const path = pathFor(kind, data.id);
  if (!path) {
    toast(`未知的卡片类型：${kind}`, { kind: "err" });
    return;
  }

  try {
    await apiJson(path, { method: "DELETE" });
    toast("已删除", { kind: "ok" });
    await refresh();
  } catch (err) {
    // 409 from server → guard fired (e.g., still generating, linked entry exists)
    const msg = err?.message ?? String(err);
    toast(`删除失败：${msg}`, { kind: "warn" });
  }
}

function projectCard(kind, data) {
  if (kind === "topic") {
    const tier = (data.tier ?? "B").toUpperCase();
    return {
      status: "pending",
      tier,
      id: data.id,
      idShort: shortId(data.id),
      title: data.idea,
      timeLabel: fmtRelTime(data.createdAt),
      pill: el("span", { class: "pill", dataset: { tier: tier.toLowerCase() } }, tierText(tier)),
      actionBtn: el(
        "button",
        {
          class: "btn btn--subtle btn--xs",
          onClick: (ev) => { ev.stopPropagation(); handlePromote(data); }
        },
        "立即生成"
      )
    };
  }
  if (kind === "entry") {
    return projectEntry(data);
  }
  // kind === "job"
  return projectJob(data);
}

function projectEntry(e) {
  const status = e.status;
  // The original code had a `status === "publishing" || status === "publishing"`
  // tautology and both branches did the same thing. Drop the dead check.
  const pill = el("span", { class: "pill", dataset: { status } }, statusText(status));

  // Action buttons: every non-terminal status must offer a way forward.
  // Before this fix, `scheduled` and `publishing` fell through to a no-op
  // "查看" button — users could not complete the publish cycle from 总览 and
  // had to jump to /schedule. Root cause of the "投放不了" symptom.
  let actionBtn;
  if (status === "ready") {
    actionBtn = el("button", { class: "btn btn--primary btn--xs", onClick: (ev) => { ev.stopPropagation(); openDrawer({kind:"entry", data:e}); } }, "审核");
  } else if (status === "scheduled") {
    actionBtn = el("button", { class: "btn btn--primary btn--xs", onClick: (ev) => { ev.stopPropagation(); handleAssistUpload(e); } }, "🪄 发布助手");
  } else if (status === "publishing") {
    actionBtn = el("button", { class: "btn btn--primary btn--xs", onClick: (ev) => { ev.stopPropagation(); handleMarkPublished(e); } }, "✅ 标记已发布");
  } else if (status === "failed") {
    // BP-8 急救 sprint — 异常列三连：重跑 / 复活 / 永久放弃。「复活」重置 retry
    // 计数器再给 3 次机会；「永久放弃」把任务挪出 AutoScheduler 视线。两者
    // 与原"重跑"互补——重跑只跑一次，复活给 3 次预算。
    const wrap = el("div", { class: "kan-card__actions", style: "display: flex; gap: 4px; flex-wrap: wrap;" });
    wrap.appendChild(el("button", { class: "btn btn--danger btn--xs", onClick: (ev) => { ev.stopPropagation(); handleRetry(e); }, title: "重新跑一遍（消耗 retry 配额）" }, "重跑"));
    wrap.appendChild(el("button", { class: "btn btn--primary btn--xs", onClick: (ev) => { ev.stopPropagation(); handleReviveEntry(e); }, title: "重置重试次数 → 再给 3 次机会" }, "复活"));
    wrap.appendChild(el("button", { class: "btn btn--subtle btn--xs", onClick: (ev) => { ev.stopPropagation(); handleAbandonEntry(e); }, title: "永久放弃 · 自动重试不再触发" }, "放弃"));
    actionBtn = wrap;
  } else if (status === "published") {
    actionBtn = el("button", { class: "btn btn--subtle btn--xs", onClick: (ev) => { ev.stopPropagation(); handleViewStats(e); } }, "查看数据");
  } else {
    actionBtn = el("button", { class: "btn btn--subtle btn--xs" }, "查看");
  }

  let timeLabel;
  if (status === "published" && e.publishedAt) timeLabel = fmtAbsTime(e.publishedAt) + " · 已发";
  else if (status === "failed") timeLabel = "异常 · " + fmtRelTime(e.updatedAt);
  else if (status === "ready") timeLabel = "就绪 · " + fmtRelTime(e.updatedAt);
  else if (status === "publishing") timeLabel = "发布中 · 待人工确认";
  else if (status === "scheduled") timeLabel = "待发 · " + fmtAbsTime(e.scheduledAt);
  else timeLabel = fmtAbsTime(e.scheduledAt);

  return {
    status,
    tier: null,
    id: e.id,
    idShort: shortId(e.id),
    title: e.idea,
    timeLabel,
    pill,
    actionBtn
  };
}

function projectJob(j) {
  const colKey = JOB_COL[j.status] ?? "generating";
  // 映射到 kan-card[data-status] —— 复用 state bar 配色
  const barStatus = colKey === "generating" ? "generating"
    : colKey === "review" ? "ready"
    : colKey === "queue" && j.status === "failed" ? "failed"
    : "pending";

  const stageLabel = deriveJobStage(j);
  const pill = el("span", { class: "pill", dataset: { status: barStatus } }, stageLabel);

  // review_ready / plan_ready jobs still need the human-approved render pass
  // before they have a publish bundle. Surface that action directly on the
  // card so orphan jobs aren't stuck with no path forward.
  const needsRender = j.status === "review_ready" || j.status === "plan_ready";

  let actionBtn;
  if (barStatus === "failed") {
    actionBtn = el("button", { class: "btn btn--danger btn--xs", onClick: (ev) => { ev.stopPropagation(); handleRerunJob(j); } }, "重跑");
  } else if (needsRender) {
    actionBtn = el("button", { class: "btn btn--primary btn--xs", onClick: (ev) => { ev.stopPropagation(); handleRenderJob(j); } }, "渲染成片");
  } else if (barStatus === "ready") {
    actionBtn = el("button", { class: "btn btn--primary btn--xs", onClick: (ev) => { ev.stopPropagation(); openDrawer({kind:"job", data:j}); } }, "审核");
  } else {
    actionBtn = el("button", { class: "btn btn--subtle btn--xs" }, "查看");
  }

  return {
    status: barStatus,
    tier: null,
    id: j.id,
    idShort: shortId(j.id),
    title: j.request?.idea ?? "(无主题)",
    timeLabel: fmtRelTime(j.updatedAt),
    pill,
    actionBtn
  };
}

function deriveJobStage(j) {
  const s = j.status;
  const snap = j.snapshot;
  if (s === "failed") return "失败";
  // Fix #1: review_ready WITHOUT a real publish bundle means the plan + assets
  // are done but no MP4 yet — the card lives in the "生成管线" column and the
  // only available action is "渲染成片". Calling the pill "待审核" here is a
  // lie (there's nothing to approve yet, just to render). The previous text
  // was the primary cause of "生成中卡住" confusion.
  if (s === "review_ready" && !hasRealBundle(j)) return "等待渲染";
  if (s === "succeeded" || s === "review_ready") return "待审核";
  if (snap?.stage) return snap.stage;
  if (s === "queued") return "排队中";
  return "生成中";
}

function shortId(id) {
  if (!id) return "—";
  if (id.length <= 12) return id;
  return id.slice(-10);
}

// ── Drawer ─────────────────────────────────────────────────

// D2 (Case 2): Job → Entry resolution. approve/reject APIs are entry-keyed,
// so we transparently redirect a clicked job card to its linked entry
// whenever the entry exists and is reviewable. If no entry exists yet
// (edge case — server should have created one), fall through to the
// read-only detail drawer rather than silently losing the review action.
function resolveReviewItem(item) {
  if (!item || item.kind !== "job") return item;
  const j = item.data;
  const byId = j.entryId ? state.entries.find((e) => e.id === j.entryId) : null;
  const byRunId = byId ?? state.entries.find((e) => e.runId === j.id);
  if (byRunId) return {kind: "entry", data: byRunId};
  return item;
}

function isReviewable(item) {
  if (!item) return false;
  // Canonical review unit is a schedule entry in "ready" state with a
  // bundle produced by its linked job. Job cards are resolved to their
  // entry by `resolveReviewItem` before reaching this check.
  if (item.kind === "entry" && item.data.status === "ready") {
    const job = state.jobById.get(item.data.runId);
    return !!job?.result;
  }
  return false;
}

function openDrawer(item) {
  // D2: always try to normalize to the entry-keyed form before opening.
  const normalized = resolveReviewItem(item);
  state.drawerItem = normalized;
  const dlg = document.getElementById("drawer-detail");
  if (!dlg) return;
  const review = isReviewable(normalized);
  dlg.classList.toggle("drawer--split", review);
  dlg.classList.toggle("drawer--wide", !review);
  renderDrawer();
  dlg.showModal();
}

function closeDrawer() {
  const dlg = document.getElementById("drawer-detail");
  state.drawerItem = null;
  if (dlg?.open) dlg.close();
}

function renderDrawer() {
  const item = state.drawerItem;
  if (!item) return;
  if (isReviewable(item)) {
    renderReviewDrawer(item);
  } else {
    renderDetailDrawer(item);
  }
}

function renderDetailDrawer(item) {
  const dlg = document.getElementById("drawer-detail");
  const titleEl = dlg.querySelector(".drawer__title");
  const subEl = dlg.querySelector(".drawer__sub");
  const body = dlg.querySelector(".drawer__body");
  const foot = dlg.querySelector(".drawer__foot");
  if (!titleEl || !body) return;

  const { kind, data } = item;
  if (kind === "topic") {
    titleEl.textContent = "热点选题 · " + shortId(data.id);
    subEl.textContent = tierText(data.tier ?? "B") + " · 优先级 " + data.priority;
  } else if (kind === "entry") {
    titleEl.textContent = data.idea;
    subEl.textContent = statusText(data.status) + " · " + shortId(data.id);
  } else {
    titleEl.textContent = data.request?.idea ?? "任务详情";
    subEl.textContent = deriveJobStage(data) + " · " + shortId(data.id);
  }

  body.replaceChildren(...buildDrawerSections(item));
  foot.replaceChildren(...buildDrawerActions(item));
}

// ── Review drawer (split layout) ──────────────────────────

function renderReviewDrawer(item) {
  const dlg = document.getElementById("drawer-detail");
  const titleEl = dlg.querySelector(".drawer__title");
  const subEl = dlg.querySelector(".drawer__sub");
  const body = dlg.querySelector(".drawer__body");
  const foot = dlg.querySelector(".drawer__foot");

  const { kind, data } = item;
  const job = kind === "entry" ? state.jobById.get(data.runId) : data;
  const result = job?.result ?? {};

  const heading = kind === "entry" ? data.idea : (data.request?.idea ?? "审核");
  titleEl.textContent = heading;
  subEl.textContent = "审核 · " + shortId(data.id) + " · " + fmtAbsTime(data.updatedAt);

  body.style.padding = "0";
  body.replaceChildren(buildReviewLayout(item, result));
  foot.replaceChildren(...buildReviewActions(item));
}

function buildReviewLayout(item, result) {
  return el(
    "div",
    {
      class: "split",
      style:
        "padding: var(--space-5); gap: var(--space-5); grid-template-columns: minmax(380px, 1.15fr) 1fr;"
    },
    [buildMediaPane(result), buildFormPane(item, result)]
  );
}

function buildMediaPane(result) {
  const nodes = [];

  const videoSrc = result.videoUrl;
  if (videoSrc) {
    nodes.push(
      el("div", { class: "field__label", style: "margin-bottom: 6px;" }, "成片预览"),
      el("video", {
        src: videoSrc,
        controls: "",
        preload: "metadata",
        style:
          "width: 100%; max-height: 56vh; background: #000; border-radius: var(--radius-sm); border: 1px solid var(--border-subtle); display: block;"
      })
    );
  } else {
    nodes.push(
      el(
        "div",
        {
          class: "empty",
          style: "background: var(--bg-sunken); border-radius: var(--radius-sm); min-height: 280px;"
        },
        [
          el("div", { class: "empty__icon" }, "▶"),
          el("div", { class: "empty__title" }, "视频尚未生成"),
          el("div", { class: "empty__sub" }, "仍可修改文案后排期，发布前将使用当前文件。")
        ]
      )
    );
  }

  if (result.coverImageUrl) {
    nodes.push(
      el("div", { class: "field__label", style: "margin: var(--space-4) 0 6px;" }, "封面"),
      el("img", {
        src: result.coverImageUrl,
        style:
          "width: 100%; border-radius: var(--radius-sm); border: 1px solid var(--border-subtle); display: block;"
      })
    );
  }

  return el("div", { class: "split__pane" }, nodes);
}

function buildFormPane(item, result) {
  const split = result.splitTitle ?? {};
  const data = item.data;
  // 用 || 而非 ?? —— 空字符串也要走 fallback
  const initialFullTitle =
    split.fullTitle || item.data.wechatTitle || result.wechatTitle || data.idea || "";
  const initialDisplayTitle = split.displayTitle || truncateForDisplay(initialFullTitle);
  const initialHashtags = Array.isArray(split.hashtags) && split.hashtags.length
    ? split.hashtags.join(" ")
    : "";
  const initialDescription = result.description || "";

  const displayInput = el("input", {
    class: "input",
    name: "displayTitle",
    value: initialDisplayTitle,
    maxlength: "22",
    placeholder: "短标题（视频号展示用，6–15 字）",
    autocomplete: "off"
  });
  const fullInput = el("textarea", {
    class: "textarea",
    name: "fullTitle",
    rows: "2",
    placeholder: "完整标题（含前缀）"
  });
  fullInput.value = initialFullTitle;
  const tagsInput = el("input", {
    class: "input",
    name: "hashtags",
    value: initialHashtags,
    placeholder: "#养生 #老年健康 #春季（空格分隔）",
    autocomplete: "off"
  });
  const descInput = el("textarea", {
    class: "textarea",
    name: "description",
    rows: "3",
    placeholder: "视频简介（可选）"
  });
  descInput.value = initialDescription;

  const scheduledAtInput = el("input", {
    class: "input",
    name: "scheduledAt",
    type: "datetime-local",
    step: "60",
    value: toDatetimeLocalValue(data.scheduledAt ?? data.createdAt)
  });

  const metaCard = buildReviewMetaCard(item, result);

  return el("div", { class: "split__pane" }, [
    buildField("视频号展示标题 · displayTitle", displayInput, "短而有张力。必填，≤ 22 字。"),
    buildField("完整标题 · fullTitle", fullInput, "含前缀（节气/人群等），发布时填写至 WeChat 标题字段。"),
    buildField("话题标签 · hashtags", tagsInput, "空格分隔，会自动去 #。"),
    buildField("简介 · description", descInput),
    buildField("发布时间 · scheduledAt", scheduledAtInput, "留空则用当前排期时间。点击「确认无误，排期发布」后，条目进入 scheduled 状态。"),
    metaCard
  ]);
}

// datetime-local expects "YYYY-MM-DDTHH:mm" in *local* timezone. ISO strings
// are UTC, so naive slice produces wrong-time-zone values — convert via Date.
function toDatetimeLocalValue(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function datetimeLocalToIso(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function buildField(labelText, input, hint) {
  const children = [el("span", { class: "field__label" }, labelText), input];
  if (hint) children.push(el("span", { class: "field__hint" }, hint));
  return el("label", { class: "field", style: "margin-bottom: var(--space-4);" }, children);
}

function buildReviewMetaCard(item, result) {
  const data = item.data;
  const rows = [
    ["ID", code(data.id)],
    ["状态", el("span", { class: "pill", dataset: { status: data.status ?? "ready" } }, statusText(data.status ?? "ready"))],
    ["排期", fmtAbsTime(data.scheduledAt ?? data.createdAt)]
  ];
  if (data.runId) rows.push(["runId", code(data.runId)]);
  if (result.planUrl) rows.push(["Plan", el("a", { href: result.planUrl, target: "_blank" }, "plan.json →")]);
  if (result.manifestUrl) rows.push(["发布包", el("a", { href: result.manifestUrl, target: "_blank" }, "manifest.json →")]);
  return el(
    "section",
    { class: "card", style: "background: var(--bg-sunken);" },
    [
      el("header", { class: "card__head" }, [el("h3", { class: "card__title" }, "元数据")]),
      el(
        "dl",
        { style: "display: grid; grid-template-columns: 80px 1fr; gap: 8px 16px; margin: 0; font-size: var(--text-sm);" },
        rows.flatMap(([k, v]) => [
          el("dt", { style: "color: var(--text-muted);" }, k),
          el("dd", { style: "margin: 0; color: var(--text-secondary); word-break: break-all;" }, [v])
        ])
      )
    ]
  );
}

function buildReviewActions(item) {
  const approveBtn = el(
    "button",
    {
      class: "btn btn--primary",
      onClick: () => handleApprove(item)
    },
    [
      "✅ 确认无误，排期发布",
      el("span", { class: "btn__key" }, "⌘⏎")
    ]
  );
  const rejectBtn = el(
    "button",
    {
      class: "btn btn--danger",
      onClick: () => handleOpenReject(item)
    },
    [
      "🔄 驳回",
      el("span", { class: "btn__key" }, "⌘⌫")
    ]
  );
  const closeBtn = el("button", { class: "btn btn--ghost", onClick: closeDrawer }, "取消");
  return [rejectBtn, el("span", { style: "flex: 1;" }), closeBtn, approveBtn];
}

function truncateForDisplay(s) {
  if (!s) return "";
  const trimmed = s.trim();
  if (trimmed.length <= 15) return trimmed;
  // 切到第一个标点或 14 字
  const cut = trimmed.search(/[？！，,。：: ]/);
  if (cut > 5 && cut <= 15) return trimmed.slice(0, cut);
  return trimmed.slice(0, 14);
}

function buildDrawerSections(item) {
  const { kind, data } = item;
  const sections = [];

  // 基础
  if (kind === "topic") {
    sections.push(buildSection("基础信息", [
      ["ID", code(data.id)],
      ["主题", data.idea],
      ["Tier", tierText(data.tier ?? "B")],
      ["优先级", String(data.priority)],
      ["来源", data.source],
      ["创建时间", fmtAbsTime(data.createdAt)]
    ]));
  } else if (kind === "entry") {
    sections.push(buildSection("基础信息", [
      ["ID", code(data.id)],
      ["主题", data.idea],
      ["状态", el("span", { class: "pill", dataset: { status: data.status } }, statusText(data.status))],
      ["排期", fmtAbsTime(data.scheduledAt)],
      ["创建时间", fmtAbsTime(data.createdAt)],
      ["更新时间", fmtAbsTime(data.updatedAt)]
    ]));
    if (data.runId) {
      const job = state.jobById.get(data.runId);
      sections.push(buildSection("运行", [
        ["runId", code(data.runId)],
        ["Job 状态", job ? deriveJobStage(job) : "—"],
        ["Job 最近日志", job?.logs?.length ? buildLogs(job.logs) : "—"]
      ]));
      if (job?.result) sections.push(buildArtifactSection(job.result));
    }
    if (data.status === "published" && data.feedId) {
      sections.push(buildSection("发布", [
        ["feedId", code(data.feedId)],
        ["发布时间", fmtAbsTime(data.publishedAt)],
        ["发布标题", data.wechatTitle ?? "—"]
      ]));
    }
    if (data.status === "failed" && data.failureReason) {
      sections.push(buildFailSection(data.failureReason));
    }
  } else {
    // job
    sections.push(buildSection("基础信息", [
      ["ID", code(data.id)],
      ["主题", data.request?.idea ?? "—"],
      ["状态", deriveJobStage(data)],
      ["创建时间", fmtAbsTime(data.createdAt)],
      ["更新时间", fmtAbsTime(data.updatedAt)]
    ]));
    if (data.logs?.length) {
      sections.push(buildSection("最近日志", [["", buildLogs(data.logs)]]));
    }
    if (data.result) sections.push(buildArtifactSection(data.result));
    if (data.error) sections.push(buildFailSection(data.error));
  }
  return sections;
}

function buildDrawerActions(item) {
  const { kind, data } = item;
  const close = el("button", { class: "btn btn--ghost", onClick: closeDrawer }, "关闭");
  const actions = [];
  if (kind === "entry" && data.status === "failed") {
    actions.push(el("button", { class: "btn btn--danger", onClick: () => handleRetry(data) }, "重跑"));
  }
  if (kind === "topic") {
    actions.push(el("button", { class: "btn btn--primary", onClick: () => handlePromote(data) }, "立即生成"));
  }
  actions.push(close);
  return actions;
}

function buildSection(title, rows) {
  return el("section", { class: "card" }, [
    el("header", { class: "card__head" }, [el("h3", { class: "card__title" }, title)]),
    el(
      "dl",
      {
        style:
          "display: grid; grid-template-columns: 90px 1fr; gap: 8px 16px; margin: 0; font-size: var(--text-sm);"
      },
      rows.flatMap(([k, v]) => [
        el("dt", { style: "color: var(--text-muted);" }, k),
        el(
          "dd",
          { style: "margin: 0; color: var(--text-secondary); word-break: break-all;" },
          [v]
        )
      ])
    )
  ]);
}

function buildArtifactSection(result) {
  const rows = [];
  if (result.coverImageUrl) {
    rows.push([
      "封面",
      el("img", {
        src: result.coverImageUrl,
        style: "max-width: 100%; border-radius: var(--radius-sm); border: 1px solid var(--border-subtle);"
      })
    ]);
  }
  if (result.videoUrl) {
    rows.push([
      "成片",
      el("div", { style: "display: flex; flex-direction: column; gap: 6px;" }, [
        el("video", {
          src: result.videoUrl,
          controls: "",
          preload: "metadata",
          style: "width: 100%; max-height: 50vh; background: #000; border-radius: var(--radius-sm); border: 1px solid var(--border-subtle); display: block;"
        }),
        el("a", { href: result.videoUrl, target: "_blank", style: "font-size: var(--text-xs); color: var(--text-muted);" }, "下载 MP4 →")
      ])
    ]);
  }
  if (result.manifestUrl) {
    rows.push(["发布包", el("a", { href: result.manifestUrl, target: "_blank" }, "manifest.json →")]);
  }
  if (result.planUrl) {
    rows.push(["Plan", el("a", { href: result.planUrl, target: "_blank" }, "plan.json →")]);
  }
  if (result.description) {
    rows.push(["描述", el("span", { style: "color: var(--text-muted); font-size: var(--text-xs);" }, result.description)]);
  }
  if (rows.length === 0) return null;
  return buildSection("产物", rows);
}

function buildFailSection(reason) {
  return el("section", { class: "card", style: "border-color: var(--status-err-border); background: var(--status-err-bg);" }, [
    el("header", { class: "card__head" }, [
      el("h3", { class: "card__title", style: "color: var(--status-err);" }, "异常")
    ]),
    el("code", { class: "mono", style: "display: block; font-size: var(--text-xs); color: var(--status-err); white-space: pre-wrap;" }, reason)
  ]);
}

function buildLogs(logs) {
  const last = logs.slice(-5);
  return el(
    "div",
    {
      style:
        "font-family: var(--font-mono); font-size: var(--text-xs); color: var(--text-muted); line-height: var(--leading-relaxed); max-height: 140px; overflow-y: auto;"
    },
    last.map((l) =>
      el("div", {}, [
        el("span", { style: "color: var(--text-dim); margin-right: 8px;" }, fmtAbsTime(l.at)),
        l.message
      ])
    )
  );
}

function code(s) {
  return el("code", { class: "mono", style: "font-size: var(--text-xs); color: var(--text-secondary);" }, s ?? "—");
}

// ── Actions ────────────────────────────────────────────────

// Fix #5: HTTP 409 = concurrency limit reached (MAX_CONCURRENT_JOBS). This is
// the server saying "I'm busy, try later" — NOT a bug. The previous red-error
// toast made users think the platform was broken. Surface it as an info toast
// with next-step guidance.
function toastJobStartError(err, defaultPrefix = "生成失败") {
  if (err?.status === 409) {
    toast("当前已有任务在生产中（最多 3 个并行），完成后再试即可。", { kind: "info", timeout: 5000 });
    return;
  }
  toast(`${defaultPrefix}：${err.message}`, { kind: "err" });
}

async function handleGenerate() {
  const input = document.querySelector(".compose__input");
  const active = currentDomainId();
  // D1 (Case 1): __all__ is read-only. Block Hero submission at the client
  // before hitting the server (server rejects too; this is UX).
  if (active === "__all__") {
    toast("「全部垂类」为只读监控模式。请先切换到具体垂类再创作。", { kind: "warn" });
    document.getElementById("domain-selector")?.focus();
    return;
  }
  const idea = input.value.trim();
  if (!idea) { toast("请先输入主题", { kind: "warn" }); input.focus(); return; }
  const domainId = active;
  try {
    const res = await apiJson("/api/jobs", {
      method: "POST",
      body: JSON.stringify({ idea, domainId })
    });
    const used = res?.domainInference?.used ?? domainId ?? "senior-life";
    const usedLabel = domainLabel(used);
    if (res?.domainMismatch) {
      const suggested = domainLabel(res.domainMismatch.suggested);
      toast(`已入队 [${usedLabel}]。但话题更像「${suggested}」— 若生成不理想可切换后重试。`, { kind: "warn" });
    } else {
      toast(`已入队 [${usedLabel}]：${idea}`, { kind: "ok" });
    }
    input.value = "";
    await refresh();
  } catch (err) {
    toastJobStartError(err, "生成失败");
  }
}

async function handlePromote(topic) {
  const domainId = (topic.metadata && topic.metadata.domainId) || currentDomainId();
  try {
    await apiJson("/api/jobs", {
      method: "POST",
      body: JSON.stringify({ idea: topic.idea, domainId, consumeTopicId: topic.id })
    });
    toast(`已加入生成管线 [${domainId}]：${topic.idea}`, { kind: "ok" });
    closeDrawer();
    await refresh();
  } catch (err) {
    toastJobStartError(err, "生成失败");
  }
}

// ── Approve ───────────────────────────────────────────────

async function handleApprove(item) {
  const dlg = document.getElementById("drawer-detail");
  const body = dlg.querySelector(".drawer__body");
  const displayTitle = (body.querySelector("[name='displayTitle']")?.value ?? "").trim();
  const fullTitle = (body.querySelector("[name='fullTitle']")?.value ?? "").trim();
  const hashtagsRaw = (body.querySelector("[name='hashtags']")?.value ?? "").trim();
  const description = (body.querySelector("[name='description']")?.value ?? "").trim();
  const scheduledAtRaw = (body.querySelector("[name='scheduledAt']")?.value ?? "").trim();
  if (!displayTitle) { toast("displayTitle 必填", { kind: "warn" }); return; }
  if (!fullTitle) { toast("fullTitle 必填", { kind: "warn" }); return; }
  const hashtags = hashtagsRaw.split(/\s+/).map((s) => s.replace(/^#/, "")).filter(Boolean);
  const scheduledAt = datetimeLocalToIso(scheduledAtRaw);

  const payload = { displayTitle, fullTitle, hashtags, description, wechatTitle: displayTitle };
  if (scheduledAt) payload.scheduledAt = scheduledAt;

  try {
    await apiJson(`/api/schedule/${item.data.id}/approve`, {
      method: "POST",
      body: JSON.stringify(payload)
    });
    toast(scheduledAt ? `已排期 · ${fmtAbsTime(scheduledAt)}` : "已排期发布", { kind: "ok" });
    closeDrawer();
    await refresh();
  } catch (err) {
    toast(`排期失败：${err.message}`, { kind: "err" });
  }
}

// ── Reject (two-mode dialog) ─────────────────────────────

function openRejectDialog() {
  return new Promise((resolve) => {
    const dlg = document.createElement("dialog");
    dlg.className = "drawer";
    dlg.style.cssText =
      "width: min(440px, 92vw); height: auto; max-height: 70vh;" +
      "top: 50%; right: 50%; transform: translate(50%, -50%);" +
      "border-radius: var(--radius-md); border-left: 1px solid var(--border-subtle);";
    dlg.innerHTML = `
      <div class="drawer__inner">
        <header class="drawer__head">
          <h3 style="margin:0;">驳回并退回生成管线</h3>
          <button class="btn btn--subtle btn--icon btn--sm" data-act="cancel" aria-label="关闭">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </button>
        </header>
        <div class="drawer__body" style="gap: var(--space-2);">
          <p style="margin:0 0 var(--space-2); color: var(--text-muted); font-size: var(--text-sm);">
            选择回退方式。下轮生成时，本条 reason 会写入运行上下文，管线按此定向重跑。
          </p>
          <button type="button" class="card card--interactive" data-mode="rewrite-script" style="text-align: left;">
            <div style="font-weight: 500; margin-bottom: 4px; color: var(--text-primary);">🗘 退回重写文案</div>
            <div style="font-size: var(--text-xs); color: var(--text-muted); line-height: var(--leading-relaxed);">
              从 Plan / 旁白重新生成，复用现有画面风格与角色 Bible。
            </div>
          </button>
          <button type="button" class="card card--interactive" data-mode="regenerate-visuals" style="text-align: left;">
            <div style="font-weight: 500; margin-bottom: 4px; color: var(--text-primary);">🖼 退回重绘画面</div>
            <div style="font-size: var(--text-xs); color: var(--text-muted); line-height: var(--leading-relaxed);">
              保留文案，重画全部 scene 图像，换一轮角色 Bible。
            </div>
          </button>
          <label class="field" style="margin-top: var(--space-3);">
            <span class="field__label">备注（可选）</span>
            <textarea class="textarea" name="reason" rows="2" placeholder="例：hook 太抽象 / 封面太暗 / 想换女主讲人…"></textarea>
          </label>
        </div>
        <footer class="drawer__foot">
          <button class="btn btn--ghost" data-act="cancel">取消</button>
          <button class="btn btn--danger" data-act="confirm" disabled>确认驳回</button>
        </footer>
      </div>
    `;

    let selectedMode = null;
    const modeButtons = dlg.querySelectorAll("[data-mode]");
    for (const btn of modeButtons) {
      btn.addEventListener("click", () => {
        selectedMode = btn.dataset.mode;
        for (const b of modeButtons) {
          const on = b === btn;
          b.style.borderColor = on ? "var(--accent-warm)" : "var(--border-subtle)";
          b.style.background = on ? "var(--accent-warm-bg)" : "var(--bg-card)";
        }
        dlg.querySelector("[data-act='confirm']").disabled = false;
      });
    }

    const finish = (result) => {
      dlg.close();
      dlg.remove();
      resolve(result);
    };
    dlg.addEventListener("click", (ev) => {
      const act = ev.target.closest("[data-act]")?.dataset.act;
      if (act === "cancel") finish(null);
      if (act === "confirm" && selectedMode) {
        const reason = dlg.querySelector("[name='reason']").value.trim();
        finish({ mode: selectedMode, reason });
      }
    });
    dlg.addEventListener("cancel", (ev) => { ev.preventDefault(); finish(null); });

    document.body.appendChild(dlg);
    dlg.showModal();
  });
}

async function handleOpenReject(item) {
  const choice = await openRejectDialog();
  if (!choice) return;
  try {
    await apiJson(`/api/schedule/${item.data.id}/reject`, {
      method: "POST",
      body: JSON.stringify(choice)
    });
    const tag = choice.mode === "rewrite-script" ? "重写文案" : "重绘画面";
    toast(`已驳回 · ${tag}`, { kind: "info" });
    closeDrawer();
    await refresh();
  } catch (err) {
    toast(`驳回失败：${err.message}`, { kind: "err" });
  }
}

async function handleRetry(entry) {
  try {
    await apiJson("/api/jobs", { method: "POST", body: JSON.stringify({ idea: entry.idea }) });
    toast(`已重跑：${entry.idea}`, { kind: "ok" });
    closeDrawer();
    await refresh();
  } catch (err) {
    toast(`重跑失败：${err.message}`, { kind: "err" });
  }
}

// BP-8 急救 sprint — 「复活」: 把已耗尽 retry 配额的失败 entry 重置 retry_count
// 并转回 pending。AutoScheduler 会重新捡起来。和「重跑」的区别：重跑只跑一次
// 就再扣一次预算；复活把预算重置后让自动重试机制再给 3 次。
async function handleReviveEntry(entry) {
  if (!confirm(`复活「${entry.idea.slice(0, 40)}」？\n\n这会把 retry 次数重置为 0，然后 AutoScheduler 会重新尝试最多 3 次。`)) return;
  try {
    const res = await apiJson(`/api/schedule/${entry.id}/revive`, { method: "POST", body: "{}" });
    toast(res.message || "已复活，等待自动重试", { kind: "ok" });
    await refresh();
  } catch (err) {
    toast(`复活失败：${err.message}`, { kind: "err" });
  }
}

// BP-8 急救 sprint — 「永久放弃」: 把失败 entry 保留为 failed 但永远不再自动
// 重试。在用户决定"这条主题彻底不要了"但又想保留历史记录时用（删除会丢审计
// 链路；放弃只是把它从 AutoScheduler 视野里挪走）。
async function handleAbandonEntry(entry) {
  if (!confirm(`永久放弃「${entry.idea.slice(0, 40)}」？\n\n失败记录保留以便审计，但自动重试不再触发。若日后改主意，可在异常列点「复活」重新启用。`)) return;
  try {
    const res = await apiJson(`/api/schedule/${entry.id}/abandon`, { method: "POST", body: "{}" });
    toast(res.message || "已永久放弃", { kind: "info" });
    await refresh();
  } catch (err) {
    toast(`放弃失败：${err.message}`, { kind: "err" });
  }
}

// Assist-upload: pre-fills the WeChat publish form in a Playwright window.
// Browser stops BEFORE the 发布 button — operator still clicks manually.
// Entry flips scheduled→publishing immediately. Operator returns here and
// clicks "标记已发布" once they've actually submitted in WeChat.
async function handleAssistUpload(entry) {
  if (!confirm(`将打开微信发布助手并预填视频 / 封面 / 标题 / 简介。\n窗口会停在"发布"按钮前 — 请人工确认后在微信里点发布，然后回到这里点「标记已发布」。\n\n继续？`)) return;
  try {
    const res = await apiJson(`/api/schedule/${entry.id}/assist-upload`, { method: "POST", body: "{}" });
    toast(`已打开发布助手 · bundle ${String(res.bundleDir ?? "").slice(-30)}`, { kind: "ok", timeout: 5200 });
    await refresh();
  } catch (err) {
    // Bundle-missing is the most common failure — classify it so the user
    // gets a clear next step instead of a raw 400.
    const msg = err.message ?? "";
    if (/发布包|publish bundle|manifest\.json/i.test(msg)) {
      toast(`缺少发布包 — 请先用 CLI 生成成片。${msg}`, { kind: "err", timeout: 8000 });
    } else {
      toast(`发布助手启动失败：${msg}`, { kind: "err" });
    }
  }
}

// Mark-published: the close-the-loop action. Operator enters the feedId
// they see in the 视频号助手 after hitting 发布. Server records it + flips
// entry → published, and analytics can later pull stats by feedId.
async function handleMarkPublished(entry) {
  const feedId = prompt("在视频号助手的发布成功页复制 feedId（一串 16-18 位数字）：", "");
  if (!feedId?.trim()) return;
  const trimmed = feedId.trim();
  if (!/^\d{15,20}$/.test(trimmed)) {
    toast(`feedId 看起来不对（应为 15-20 位纯数字）：${trimmed}`, { kind: "warn", timeout: 6000 });
    return;
  }
  try {
    await apiJson(`/api/schedule/publish`, {
      method: "POST",
      body: JSON.stringify({ id: entry.id, feedId: trimmed, wechatTitle: entry.wechatTitle ?? entry.idea }),
    });
    toast("已标记为已发布 · feedId 已记录", { kind: "ok" });
    await refresh();
  } catch (err) {
    toast(`标记失败：${err.message}`, { kind: "err" });
  }
}

async function handleRenderJob(job) {
  if (!confirm(`将为 job ${job.id.slice(-8)} 触发成片渲染（~1-2 分钟）。\n完成后会在 out/ 下生成完整发布包（manifest.json + 视频 + 封面）。\n\n继续？`)) return;
  try {
    await apiJson(`/api/jobs/${encodeURIComponent(job.id)}/render`, { method: "POST", body: "{}" });
    toast(`渲染已启动 · ${job.id.slice(-8)}，完成后看板会自动刷新`, { kind: "ok", timeout: 5200 });
    await refresh();
  } catch (err) {
    toast(`渲染启动失败：${err.message}`, { kind: "err" });
  }
}

async function handleRerunJob(job) {
  const idea = job.request?.idea;
  if (!idea) { toast("Job 缺少主题，无法重跑", { kind: "err" }); return; }
  try {
    await apiJson("/api/jobs", { method: "POST", body: JSON.stringify({ idea }) });
    toast(`已重跑：${idea}`, { kind: "ok" });
    await refresh();
  } catch (err) {
    toast(`重跑失败：${err.message}`, { kind: "err" });
  }
}

function handleViewStats(_entry) {
  // TODO: analytics 看板对接（下一步）
  toast("分析看板待接入", { kind: "info" });
}

// ── Refresh orchestration ──────────────────────────────────

const scheduleRefresh = debounce(refresh, 300);

async function refresh() {
  try {
    await fetchAll();
    renderKanban();
    if (state.drawerItem) {
      // 同步 drawer 视图
      const fresh = findDrawerItemFresh(state.drawerItem);
      if (fresh) { state.drawerItem = fresh; renderDrawer(); }
    }
  } catch (err) {
    console.error(err);
    toast(`加载失败：${err.message}`, { kind: "err" });
  }
}

function findDrawerItemFresh(old) {
  if (old.kind === "topic") {
    const t = state.topics.find((x) => x.id === old.data.id);
    return t ? { kind: "topic", data: t } : null;
  }
  if (old.kind === "entry") {
    const e = state.entries.find((x) => x.id === old.data.id);
    return e ? { kind: "entry", data: e } : null;
  }
  if (old.kind === "job") {
    const j = state.jobs.find((x) => x.id === old.data.id);
    return j ? { kind: "job", data: j } : null;
  }
  return null;
}

// ── SSE ────────────────────────────────────────────────────

// 服务端（src/lib/event-bus.ts）用 `event: <type>\ndata: {...}` 写具名
// SSE 事件。EventSource 的默认 onmessage / "message" 监听 **只** 接收
// 没有 `event:` 字段的消息，所以必须 addEventListener 每一种具名事件
// —— 否则工作台任何 job/schedule 变化都收不到，只能等 30s 后才自动刷新。
const SSE_EVENTS = [
  "job.snapshot", // 单 job 全量快照（replay + 更新）
  "job.update",   // 进度/增量更新
  "job.log",      // 子进程 stdout 行（抓取管线、同步等）
  "stats",        // 聚合统计 tick
];

function attachSSE() {
  const dot = document.getElementById("sse-status");
  if (dot) dot.dataset.state = "connecting";
  const es = new EventSource("/api/events");
  es.addEventListener("open", () => {
    if (dot) dot.dataset.state = "on";
    // 每次 (重)连上来都 refresh：若 boot 时 server 还没起来，fetchAll 抛错
    // 后 5 列会停在 data-loading="1"（"加载中…"），这里兜底恢复。debounced
    // 合并到 300ms，多次 open 也不会打爆后端。
    scheduleRefresh();
  });
  es.addEventListener("error", () => { if (dot) dot.dataset.state = "off"; });
  for (const evName of SSE_EVENTS) {
    es.addEventListener(evName, () => scheduleRefresh());
  }
  // Fallback：若将来某处又走默认 message 通道，也兜住
  es.addEventListener("message", () => scheduleRefresh());
}

// ── Wire UI ────────────────────────────────────────────────

function attachUi() {
  const input = document.querySelector(".compose__input");
  const genBtn = document.querySelector('[data-act="generate"]');
  const advBtn = document.querySelector('[data-act="toggle-adv"]');

  genBtn?.addEventListener("click", handleGenerate);
  input?.addEventListener("keydown", (ev) => { if (ev.key === "Enter") handleGenerate(); });
  advBtn?.addEventListener("click", () => {
    const adv = document.getElementById("adv-panel");
    if (adv) adv.open = !adv.open;
  });

  // AI 建议 → 调用 /api/topics/suggest-ai 填入热点池
  const aiBtn = document.getElementById("btn-suggest-ai");
  aiBtn?.addEventListener("click", async () => {
    const active = currentDomainId();
    if (active === "__all__") {
      toast("AI 建议需要指定具体垂类，请先切换", { kind: "warn" });
      document.getElementById("domain-selector")?.focus();
      return;
    }
    // M3-D4: Tier-2 guard — button is already disabled, but defend the
    // handler too in case of keyboard/programmatic invocation.
    const meta = state.domainCatalog?.get(active);
    if (meta && meta.capabilities?.aiTopicSuggestion !== true) {
      toast(`「${meta.label}」暂未开启 AI 建议能力，请手动输入主题。`, { kind: "warn" });
      return;
    }
    aiBtn.disabled = true;
    const original = aiBtn.textContent;
    aiBtn.textContent = "生成中…";
    try {
      const domainId = active;
      const res = await apiJson("/api/topics/suggest-ai", {
        method: "POST",
        body: JSON.stringify({ limit: 5, domainId })
      });
      if (res.count === 0) {
        toast("未产出 AI 建议 —— 需先运行 npm run analytics:diagnose 生成 patterns", { kind: "warn" });
      } else {
        toast(`已为 ${res.domainId || domainId} 生成 ${res.count} 条选题`, { kind: "ok" });
        await refresh();
      }
    } catch (err) {
      toast(`AI 建议失败：${err.message}`, { kind: "err" });
    } finally {
      aiBtn.disabled = false;
      aiBtn.textContent = original;
    }
  });

  // 清理陈旧异常（>24h 的 failed 项）
  document.getElementById("btn-clear-failed")?.addEventListener("click", async () => {
    if (!confirm("将删除所有 24 小时以前的失败条目（包括 DB entry + 状态日志）。\n仍在「待审核 / 生成管线 / 发布排期」的条目不会被动。\n\n确定清理？")) return;
    try {
      const res = await apiJson("/api/schedule/purge-stale-failed", { method: "POST" });
      toast(`已清理 ${res.purgedEntries ?? 0} 条异常`, { kind: "ok" });
      await refresh();
    } catch (err) {
      toast(`清理失败：${err.message}`, { kind: "err" });
    }
  });

  // Drawer close
  const dlg = document.getElementById("drawer-detail");
  dlg?.addEventListener("close", () => { state.drawerItem = null; });
  dlg?.addEventListener("click", (ev) => {
    if (ev.target.closest("[data-act='close']")) closeDrawer();
  });

  // Segmented toggles
  for (const seg of document.querySelectorAll(".segmented")) {
    seg.addEventListener("click", (ev) => {
      const item = ev.target.closest(".segmented__item");
      if (!item) return;
      for (const s of seg.querySelectorAll(".segmented__item")) s.setAttribute("aria-selected", "false");
      item.setAttribute("aria-selected", "true");
    });
  }

  // 快捷键
  hotkey("mod+k", () => input?.focus());
  hotkey("Escape", () => closeDrawer());

  // 审核面板专属快捷键：仅在 drawer 处于 review 模式时生效
  hotkey("mod+enter", () => {
    if (isReviewable(state.drawerItem)) handleApprove(state.drawerItem);
  });
  hotkey("mod+backspace", () => {
    if (isReviewable(state.drawerItem)) handleOpenReject(state.drawerItem);
  });
}

// ── Boot ───────────────────────────────────────────────────

// Listen for Channel Studio domain changes (emitted by domain-selector.js).
// Refresh the whole dashboard so the Kanban columns rescope to the newly
// selected vertical. Debounce trivially — if events fire in quick succession
// (e.g. browser restores session + user clicks) we only run the last.
let domainChangeRefreshTimer = null;
let lastAnnouncedDomainId = null;
window.addEventListener("cs:domain-change", (ev) => {
  if (domainChangeRefreshTimer) clearTimeout(domainChangeRefreshTimer);
  domainChangeRefreshTimer = setTimeout(async () => {
    const newId = ev?.detail?.id ?? currentDomainId();
    try {
      await refresh();
      updateComposePlaceholder();
      // Toast only when the value actually changed — avoids spamming the
      // user on the initial boot event fired by domain-selector.js.
      if (lastAnnouncedDomainId !== null && newId !== lastAnnouncedDomainId) {
        toast(`已切换到「${domainLabel(newId)}」`, {kind: "ok"});
      }
      lastAnnouncedDomainId = newId;
    } catch (err) {
      toast(`切换 domain 失败：${err?.message ?? err}`, {kind: "err"});
    }
  }, 50);
});

function updateComposePlaceholder() {
  const input = document.querySelector(".compose__input");
  if (!input) return;
  const label = domainLabel(state.activeDomainId ?? currentDomainId());
  const examples = {
    "senior-life": "如：谷雨这周膝盖总酸怎么办",
    "family-cooking": "如：番茄牛腩面怎么做 / 立夏这周菜市场买什么",
    "retirement-life": "如：退休第一天的一幕 / 老两口饭后散步",
    "mobile-tutor": "如：教爸妈用微信视频通话",
    "anti-scam": "如：扫码送鸡蛋背后的套路"
  };
  const id = state.activeDomainId ?? currentDomainId();
  const genBtn = document.querySelector('[data-act="generate"]');
  const aiBtn = document.getElementById("btn-suggest-ai");
  if (id === "__all__") {
    // D1: __all__ = 只读监控. Disable compose input + generate + AI 建议.
    input.placeholder = "【全部垂类 · 只读监控模式】切换到具体垂类后即可创作";
    input.disabled = true;
    input.setAttribute("aria-disabled", "true");
    if (genBtn) { genBtn.disabled = true; genBtn.title = "请先切换到具体垂类"; }
    if (aiBtn) { aiBtn.disabled = true; aiBtn.title = "请先切换到具体垂类"; }
  } else {
    input.placeholder = `【${label}】${examples[id] ?? "输入主题、关键词或爆款链接…"}`;
    input.disabled = false;
    input.removeAttribute("aria-disabled");
    if (genBtn) { genBtn.disabled = false; genBtn.removeAttribute("title"); }
    // M3-D4: gate AI 建议 on the active domain's `capabilities.aiTopicSuggestion`.
    // Tier-1 (senior-life + family-cooking) have validated content data;
    // Tier-2 (retirement-life / mobile-tutor / anti-scam) disable the
    // button + show a tooltip explaining why.
    if (aiBtn) {
      const domMeta = state.domainCatalog?.get(id);
      const aiEnabled = domMeta?.capabilities?.aiTopicSuggestion === true;
      aiBtn.disabled = !aiEnabled;
      if (aiEnabled) {
        aiBtn.removeAttribute("title");
      } else {
        aiBtn.title = `「${label}」暂未开启 AI 建议（尚无验证内容数据）。请手动输入主题。`;
      }
    }
  }
}

// BP-7 (产品决定 ①): deep-link receiver — 新 SPA `/app/` 上的 ready 卡片
// 跳回这里时带 `?entry=<id>` 或 `?job=<id>` 或 `?topic=<id>` query 参数。
// 我们 refresh 完之后用这个 id 自动打开对应抽屉，省得运营再点一次。
// SplitDrawer (S3) 落地后取消此跳转，本段一并删除。
function handleDeepLinkParams() {
  try {
    const params = new URLSearchParams(window.location.search);
    const entryId = params.get("entry");
    const jobId = params.get("job");
    const topicId = params.get("topic");
    const targetId = entryId || jobId || topicId;
    if (!targetId) return;
    // 找对应 item — 优先级 entry > job > topic 与 query param 顺序一致
    let item = null;
    if (entryId) {
      const e = state.entries.find((x) => x.id === entryId);
      if (e) item = { kind: "entry", data: e };
    }
    if (!item && jobId) {
      const j = state.jobs.find((x) => x.id === jobId);
      if (j) item = { kind: "job", data: j };
    }
    if (!item && topicId) {
      const t = state.topics.find((x) => x.id === topicId);
      if (t) item = { kind: "topic", data: t };
    }
    if (item) openDrawer(item);
    // 清掉 query 参数（避免刷新页面又弹一次）
    const cleanUrl = window.location.pathname + window.location.hash;
    window.history.replaceState(null, "", cleanUrl);
  } catch (err) {
    console.warn("[deep-link] handler error:", err);
  }
}

(async () => {
  attachUi();
  await refresh();
  updateComposePlaceholder();
  lastAnnouncedDomainId = currentDomainId();
  attachSSE();
  // BP-7 后置：refresh 完 state 已就绪，再尝试打开 deep-link 抽屉
  handleDeepLinkParams();
})();
