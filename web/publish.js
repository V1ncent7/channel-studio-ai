// ═══════════════════════════════════════════════════════════════
// 排期与发布 (/schedule) · 发布中心
// ───────────────────────────────────────────────────────────────
// 左列表 + 右详情的专家面板。list 按 tab 过滤（进行中/已发/异常/全部）。
// 选中一条 → 右侧显示视频预览 + 元数据 + 三个操作按钮：
//   ① 🪄 唤起辅助发布  → POST /assist-upload (Playwright 打开 WeChat 发布页
//                        预填后停在"发布"按钮前，由人工点)
//   ② ✅ 标记已发布     → feedId 录入对话框 → POST /schedule/publish
//   ③ ❌ 标记失败       → reason 录入对话框 → POST /schedule/publish with fail
//
// 严格遵循用户指令"绝对不暴露全自动免登接口"：
// driveUpload 服务端以 autoSubmit:false 调用，不会点发布按钮。
// ═══════════════════════════════════════════════════════════════

import {
  toast, apiJson, fmtAbsTime, fmtRelTime, statusText, el
} from "/ui.js";

// ── State ──────────────────────────────────────────────────

const state = {
  entries: [],
  jobsById: new Map(),
  selectedId: null,
  filter: "active"   // active | published | failed | all
};

// ── Fetch ──────────────────────────────────────────────────

async function fetchAll() {
  const [sched, jobs] = await Promise.all([
    apiJson("/api/schedule"),
    apiJson("/api/jobs")
  ]);
  state.entries = (sched.entries ?? []).slice();
  state.jobsById = new Map((jobs.jobs ?? []).map((j) => [j.id, j]));
}

// ── List filter ────────────────────────────────────────────

const FILTER_STATUSES = {
  active:    new Set(["ready", "scheduled", "publishing"]),
  published: new Set(["published"]),
  failed:    new Set(["failed"]),
  all:       new Set(["ready", "scheduled", "publishing", "published", "failed"])
};

function filteredEntries() {
  const allow = FILTER_STATUSES[state.filter];
  const list = state.entries.filter((e) => allow.has(e.status));
  // 排序：active 按 scheduledAt 升序；其他按 updatedAt 降序
  if (state.filter === "active") {
    list.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  } else {
    list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  return list;
}

// ── Render ─────────────────────────────────────────────────

function render() {
  renderSub();
  renderList();
  renderDetail();
}

function renderSub() {
  const s = state.entries;
  const counts = {
    ready: 0, scheduled: 0, publishing: 0, published: 0, failed: 0
  };
  for (const e of s) counts[e.status] = (counts[e.status] ?? 0) + 1;
  const node = document.getElementById("publish-sub");
  if (node) {
    node.textContent =
      `待发 ${counts.ready + counts.scheduled}  ·  发布中 ${counts.publishing}  ·  已发 ${counts.published}  ·  异常 ${counts.failed}`;
  }
}

function renderList() {
  const body = document.getElementById("list-body");
  const count = document.getElementById("list-count");
  const list = filteredEntries();
  if (count) count.textContent = `${list.length} 条`;
  if (list.length === 0) {
    body.replaceChildren(
      el("div", { class: "empty", style: "min-height: 120px;" }, [
        el("div", { class: "empty__icon" }, "—"),
        el("div", { class: "empty__title" }, "当前筛选无数据")
      ])
    );
    return;
  }
  body.replaceChildren(...list.map(buildListItem));
}

function buildListItem(entry) {
  const selected = entry.id === state.selectedId;
  let timeLabel;
  if (entry.status === "published" && entry.publishedAt) timeLabel = "已发 · " + fmtAbsTime(entry.publishedAt);
  else if (entry.status === "failed") timeLabel = "异常 · " + fmtRelTime(entry.updatedAt);
  else if (entry.status === "publishing") timeLabel = "发布中 · " + fmtRelTime(entry.updatedAt);
  else timeLabel = "排期 " + fmtAbsTime(entry.scheduledAt);

  return el(
    "article",
    {
      class: "pub-item",
      dataset: { status: entry.status },
      tabindex: "0",
      "aria-selected": String(selected),
      onClick: () => { state.selectedId = entry.id; render(); }
    },
    [
      el("div", { class: "pub-item__top" }, [
        el("span", { class: "pub-item__id" }, shortId(entry.id)),
        el("span", { class: "pub-item__time" }, timeLabel)
      ]),
      el("h3", { class: "pub-item__title", title: entry.idea }, entry.idea),
      el("div", { class: "pub-item__meta" }, [
        el("span", { class: "pill", dataset: { status: entry.status } }, statusText(entry.status)),
        entry.feedId
          ? el("span", { class: "mono", style: "font-size: 10px; color: var(--text-dim);" }, entry.feedId.slice(-10))
          : el("span", {}, "")
      ])
    ]
  );
}

function renderDetail() {
  const pane = document.getElementById("pub-detail");
  const entry = state.entries.find((e) => e.id === state.selectedId);
  if (!entry) {
    pane.replaceChildren(
      el("div", { class: "empty", style: "flex: 1; min-height: 100%;" }, [
        el("div", { class: "empty__icon" }, "📬"),
        el("div", { class: "empty__title" }, "选择左侧一条进入发布预览"),
        el("div", { class: "empty__sub" }, "支持「唤起辅助发布」（半自动，人工点发布按钮）与「标记已发布」（手动录入 feedId）。")
      ])
    );
    return;
  }

  const job = entry.runId ? state.jobsById.get(entry.runId) : null;
  const result = job?.result ?? {};

  pane.replaceChildren(
    buildDetailHead(entry),
    buildDetailBody(entry, result),
    buildDetailFoot(entry)
  );
}

function buildDetailHead(entry) {
  return el("header", { class: "pub-detail__head" }, [
    el("div", { style: "min-width: 0;" }, [
      el("h2", { style: "margin: 0 0 4px; font-size: var(--text-lg); font-weight: var(--weight-medium); color: var(--text-primary); letter-spacing: var(--tracking-tight); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" }, entry.idea),
      el("div", { style: "font-size: var(--text-xs); color: var(--text-muted); font-family: var(--font-mono);" },
        [shortId(entry.id), " · ", fmtAbsTime(entry.scheduledAt)])
    ]),
    el("span", { class: "pill", dataset: { status: entry.status } }, statusText(entry.status))
  ]);
}

function buildDetailBody(entry, result) {
  const body = el("div", { class: "pub-detail__body split" }, [
    buildMediaCol(result),
    buildMetaCol(entry, result)
  ]);
  return body;
}

function buildMediaCol(result) {
  const kids = [];
  if (result.videoUrl) {
    kids.push(
      el("div", { class: "field__label", style: "margin-bottom: 6px;" }, "成片"),
      el("video", {
        src: result.videoUrl,
        controls: "",
        preload: "metadata",
        style: "width: 100%; max-height: 52vh; background: #000; border-radius: var(--radius-sm); border: 1px solid var(--border-subtle); display: block;"
      })
    );
  } else {
    kids.push(
      el("div", { class: "empty", style: "background: var(--bg-sunken); border-radius: var(--radius-sm); min-height: 240px;" }, [
        el("div", { class: "empty__icon" }, "▶"),
        el("div", { class: "empty__title" }, "暂无成片"),
        el("div", { class: "empty__sub" }, "请先审核或重跑该条目。")
      ])
    );
  }
  if (result.coverImageUrl) {
    kids.push(
      el("div", { class: "field__label", style: "margin: var(--space-4) 0 6px;" }, "封面"),
      el("img", {
        src: result.coverImageUrl,
        style: "width: 100%; border-radius: var(--radius-sm); border: 1px solid var(--border-subtle); display: block;"
      })
    );
  }
  return el("div", { style: "display: flex; flex-direction: column; min-width: 0;" }, kids);
}

function buildMetaCol(entry, result) {
  const rows = [];
  rows.push([
    "状态",
    el("span", { class: "pill", dataset: { status: entry.status } }, statusText(entry.status))
  ]);
  if (entry.scheduledAt) rows.push(["排期", fmtAbsTime(entry.scheduledAt)]);
  if (entry.publishedAt) rows.push(["发布时间", fmtAbsTime(entry.publishedAt)]);
  if (entry.wechatTitle) rows.push(["WeChat 标题", entry.wechatTitle]);
  if (entry.feedId) rows.push(["feedId", code(entry.feedId)]);
  if (entry.runId) rows.push(["runId", code(entry.runId)]);
  if (entry.bundleDir) rows.push(["bundle", code(entry.bundleDir)]);
  if (result.manifestUrl) rows.push(["发布包", el("a", { href: result.manifestUrl, target: "_blank" }, "manifest.json →")]);
  if (result.planUrl) rows.push(["Plan", el("a", { href: result.planUrl, target: "_blank" }, "plan.json →")]);
  if (result.description) rows.push(["简介", el("span", { style: "color: var(--text-muted); font-size: var(--text-xs); line-height: var(--leading-relaxed);" }, result.description)]);
  if (entry.failureReason) rows.push([
    "失败原因",
    el("code", { class: "mono", style: "color: var(--status-err); font-size: var(--text-xs); white-space: pre-wrap;" }, entry.failureReason)
  ]);

  return el("section", { style: "display: flex; flex-direction: column; gap: var(--space-3); min-width: 0;" }, [
    el("div", { class: "card", style: "background: var(--bg-sunken);" }, [
      el("header", { class: "card__head" }, [el("h3", { class: "card__title" }, "元数据")]),
      el("dl",
        { style: "display: grid; grid-template-columns: 88px 1fr; gap: 8px 14px; margin: 0; font-size: var(--text-sm);" },
        rows.flatMap(([k, v]) => [
          el("dt", { style: "color: var(--text-muted);" }, k),
          el("dd", { style: "margin: 0; color: var(--text-secondary); word-break: break-all;" }, [v])
        ])
      )
    ])
  ]);
}

function buildDetailFoot(entry) {
  const foot = el("footer", { class: "pub-detail__foot" }, []);
  const buttons = [];

  if (entry.status === "ready" || entry.status === "scheduled") {
    buttons.push(el("button", { class: "btn btn--ghost", onClick: () => handleMarkFail(entry) }, "标记失败"));
    buttons.push(el("button", { class: "btn btn--secondary", onClick: () => handleMarkPublished(entry) }, "✅ 标记已发布"));
    buttons.push(el("button", { class: "btn btn--primary", onClick: () => handleAssistUpload(entry) }, "🪄 唤起辅助发布"));
  } else if (entry.status === "publishing") {
    buttons.push(el("button", { class: "btn btn--ghost", onClick: () => handleMarkFail(entry) }, "标记失败"));
    buttons.push(el("button", { class: "btn btn--primary", onClick: () => handleMarkPublished(entry) }, "✅ 标记已发布"));
  } else if (entry.status === "published") {
    if (entry.feedId) {
      const url = `https://channels.weixin.qq.com/platform/post/${encodeURIComponent(entry.feedId)}`;
      buttons.push(el("a", { class: "btn btn--ghost", href: url, target: "_blank" }, "打开视频号 →"));
    }
  } else if (entry.status === "failed") {
    buttons.push(el("button", { class: "btn btn--ghost", onClick: () => handleRetry(entry) }, "重试（退回 pending）"));
  }
  foot.replaceChildren(...buttons);
  return foot;
}

// ── Action handlers ────────────────────────────────────────

async function handleAssistUpload(entry) {
  if (!confirm(`将打开 WeChat 发布助手并预填元数据。\n浏览器窗口会停在「发布」按钮前，请人工确认无误后手动点发布。\n\n继续？`)) return;
  try {
    const res = await apiJson(`/api/schedule/${entry.id}/assist-upload`, { method: "POST", body: "{}" });
    toast(`已打开发布助手 · bundle: ${res.bundleDir ?? "—"}`, { kind: "ok", timeout: 5200 });
    await refresh();
  } catch (err) {
    // 错误分类：缺发布包 vs 其他失败
    const msg = err.message ?? "";
    if (/发布包|publish bundle|manifest\.json/i.test(msg)) {
      const yes = confirm(
        `此条目缺少发布包（成片 + 封面 + 字幕）。\n\n可以立即在 UI 里触发完整生产流程（plan → 素材 → 渲染），大约 2-4 分钟。\n\n点"确定"立刻开始；点"取消"则放弃本次发布。`
      );
      if (yes) await handleRegenerateBundle(entry);
    } else {
      toast(`唤起失败：${msg}`, { kind: "err" });
    }
  }
}

async function handleRegenerateBundle(entry) {
  try {
    // 复用 /api/jobs 的 existingEntryId 分支 —— job 会绑回同一个 entry，
    // setJobStatus mirror 会把 entry 从 ready 弹回 generating，完成后再回到
    // ready 且 bundleDir 被填好。
    const res = await apiJson("/api/jobs", {
      method: "POST",
      body: JSON.stringify({
        idea: entry.idea,
        existingEntryId: entry.id,
        generateAssets: true
      })
    });
    toast(`已触发生产 · job=${res.job?.id ?? "?"}，约 2-4 分钟完成`, { kind: "ok", timeout: 5200 });
    await refresh();
  } catch (err) {
    toast(`生产启动失败：${err.message}`, { kind: "err" });
  }
}

async function handleMarkPublished(entry) {
  const feedId = prompt("录入 WeChat feedId：", "");
  if (!feedId?.trim()) return;
  try {
    await apiJson(`/api/schedule/publish`, {
      method: "POST",
      body: JSON.stringify({ id: entry.id, feedId: feedId.trim(), wechatTitle: entry.wechatTitle ?? entry.idea })
    });
    toast("已标记为已发布", { kind: "ok" });
    await refresh();
  } catch (err) {
    toast(`标记失败：${err.message}`, { kind: "err" });
  }
}

async function handleMarkFail(entry) {
  const reason = prompt("失败原因：", "");
  if (!reason?.trim()) return;
  try {
    await apiJson(`/api/schedule/publish`, {
      method: "POST",
      body: JSON.stringify({ id: entry.id, fail: reason.trim() })
    });
    toast("已标记为异常", { kind: "warn" });
    await refresh();
  } catch (err) {
    toast(`标记失败：${err.message}`, { kind: "err" });
  }
}

async function handleRetry(entry) {
  if (!confirm(`将 ${shortId(entry.id)} 退回 pending 重新生成？`)) return;
  try {
    // failed → pending via state-machine
    await apiJson(`/api/schedule/${entry.id}/reject`, {
      method: "POST",
      body: JSON.stringify({ mode: "rewrite-script", reason: "manual retry from publish panel" })
    });
    toast("已退回 pending", { kind: "info" });
    await refresh();
  } catch (err) {
    toast(`重试失败：${err.message}`, { kind: "err" });
  }
}

function shortId(id) {
  if (!id) return "—";
  return id.length > 12 ? id.slice(-10) : id;
}

function code(s) {
  return el("code", { class: "mono", style: "font-size: var(--text-xs); color: var(--text-secondary);" }, s ?? "—");
}

// ── Orchestration ──────────────────────────────────────────

async function refresh() {
  try {
    await fetchAll();
    render();
  } catch (err) {
    toast(`加载失败：${err.message}`, { kind: "err" });
  }
}

// ── SSE ────────────────────────────────────────────────────

function attachSSE() {
  const dot = document.getElementById("sse-status");
  if (dot) dot.dataset.state = "connecting";
  const es = new EventSource("/api/events");
  es.addEventListener("open", () => { if (dot) dot.dataset.state = "on"; });
  es.addEventListener("error", () => { if (dot) dot.dataset.state = "off"; });
  let t = null;
  es.addEventListener("message", () => {
    if (t) return;
    t = setTimeout(() => { t = null; void refresh(); }, 400);
  });
}

// ── Wire UI ────────────────────────────────────────────────

function attachUi() {
  const tabs = document.getElementById("filter-tabs");
  tabs?.addEventListener("click", (ev) => {
    const btn = ev.target.closest(".segmented__item");
    if (!btn) return;
    for (const b of tabs.querySelectorAll(".segmented__item")) b.setAttribute("aria-selected", "false");
    btn.setAttribute("aria-selected", "true");
    state.filter = btn.dataset.filter;
    render();
  });

  attachWechatLogin();
}

// ── A5: Remote WeChat login ─────────────────────────────────

const WECHAT_LOGIN_STATUS_TEXT = {
  "starting": "启动 Chromium…",
  "awaiting-scan": "请扫码",
  "success": "登录成功",
  "failed": "登录失败",
  "timeout": "扫码超时",
  "cancelled": "已取消",
  "idle": "空闲"
};

const wechatLoginState = { pollTimer: null };

function attachWechatLogin() {
  const btn = document.getElementById("btn-wechat-login");
  const dlg = document.getElementById("wechat-login-dlg");
  const closeBtn = document.getElementById("wechat-login-close");
  if (!btn || !dlg) return;

  btn.addEventListener("click", async () => {
    dlg.showModal();
    setWechatLoginUi({ status: "starting", qrDataUrl: null });
    try {
      const res = await apiJson("/api/wechat/login/qr", { method: "POST" });
      setWechatLoginUi(res.session);
      if (res.session?.status === "awaiting-scan" || res.session?.status === "starting") {
        startWechatLoginPoll();
      }
    } catch (err) {
      setWechatLoginUi({ status: "failed", reason: err.message, qrDataUrl: null });
    }
  });

  closeBtn?.addEventListener("click", async () => {
    stopWechatLoginPoll();
    try { await apiJson("/api/wechat/login/cancel", { method: "POST" }); } catch {}
    dlg.close();
  });

  dlg.addEventListener("close", () => {
    stopWechatLoginPoll();
  });
}

function setWechatLoginUi(session) {
  const statusEl = document.getElementById("wechat-login-status");
  const wrap = document.getElementById("wechat-login-qr-wrap");
  if (!statusEl || !wrap) return;
  const status = session?.status ?? "idle";
  const label = WECHAT_LOGIN_STATUS_TEXT[status] ?? status;
  statusEl.textContent = session?.reason ? `${label} · ${session.reason}` : label;
  statusEl.dataset.status = status;

  if (session?.qrDataUrl) {
    wrap.innerHTML = "";
    const img = document.createElement("img");
    img.src = session.qrDataUrl;
    img.alt = "WeChat QR";
    img.style.cssText = "max-width: 100%; height: auto; border-radius: var(--radius-sm);";
    wrap.appendChild(img);
  } else if (status === "success") {
    wrap.innerHTML = `<div style="padding: var(--space-4); color: var(--state-published);">✅ 登录成功，Cookie 已保存。</div>`;
  } else if (status === "failed" || status === "timeout" || status === "cancelled") {
    wrap.innerHTML = `<div style="padding: var(--space-4); color: var(--state-failed);">⚠️ ${label}，可关闭后重试。</div>`;
  }
}

function startWechatLoginPoll() {
  stopWechatLoginPoll();
  wechatLoginState.pollTimer = setInterval(async () => {
    try {
      const res = await apiJson("/api/wechat/login/status");
      if (!res.session) { stopWechatLoginPoll(); return; }
      setWechatLoginUi(res.session);
      const terminal = ["success", "failed", "timeout", "cancelled"];
      if (terminal.includes(res.session.status)) {
        stopWechatLoginPoll();
        if (res.session.status === "success") toast("WeChat 登录成功", { kind: "ok" });
      }
    } catch (err) {
      // keep polling — network blips shouldn't kill the loop
    }
  }, 2000);
}

function stopWechatLoginPoll() {
  if (wechatLoginState.pollTimer) {
    clearInterval(wechatLoginState.pollTimer);
    wechatLoginState.pollTimer = null;
  }
}

// ── Boot ───────────────────────────────────────────────────

(async () => {
  attachUi();
  attachSSE();
  await refresh();
})();
