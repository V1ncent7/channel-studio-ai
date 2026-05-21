// 银发视频 · 作战指挥中心 — state-driven vanilla JS.
// 三区布局驱动：fetch + SSE 事件流 → 渲染 stats / alerts / schedule。

const STATE = {
  config: null,
  jobs: [],
  schedule: {entries: [], topics: []},
  analytics: null,
};

// ── Fetch helpers ───────────────────────────────────────────

const fetchJson = async (url, opts = {}) => {
  const r = await fetch(url, {...opts, headers: {"Content-Type": "application/json", ...(opts.headers ?? {})}});
  if (!r.ok) throw new Error(`${url} → ${r.status}`);
  return r.json();
};

const refreshAll = async () => {
  try {
    const [config, jobs, schedule, analytics] = await Promise.allSettled([
      fetchJson("/api/config"),
      fetchJson("/api/jobs"),
      fetchJson("/api/schedule"),
      fetchJson("/api/analytics"),
    ]);
    if (config.status === "fulfilled") STATE.config = config.value;
    if (jobs.status === "fulfilled") STATE.jobs = jobs.value.jobs ?? [];
    if (schedule.status === "fulfilled") STATE.schedule = schedule.value;
    if (analytics.status === "fulfilled") STATE.analytics = analytics.value;
    render();
  } catch (err) {
    console.error("refreshAll failed", err);
  }
};

// ── SSE bus (real-time job updates) ────────────────────────

const setSseState = (state) => {
  const dot = document.getElementById("sse-status");
  if (dot) dot.dataset.state = state;
};

let sseReconnectTimer = null;

// Server emits named SSE events (`event: job.log\ndata: {...}`, etc.).
// `onmessage` only fires for the default (unnamed) event, so we must
// `addEventListener` per named event we care about.
const connectSSE = () => {
  setSseState("connecting");
  const es = new EventSource("/api/events");
  es.addEventListener("open", () => setSseState("ok"));
  es.addEventListener("error", () => {
    setSseState("off");
    es.close();
    clearTimeout(sseReconnectTimer);
    sseReconnectTimer = setTimeout(connectSSE, 5000);
  });

  const refreshJobsAlerts = () => {
    fetchJson("/api/jobs").then((r) => {
      STATE.jobs = r.jobs ?? [];
      renderAlerts();
    }).catch(() => undefined);
  };

  // Job lifecycle events
  for (const evName of ["job.snapshot", "job.update", "stats"]) {
    es.addEventListener(evName, refreshJobsAlerts);
  }

  // Scrape pipeline lifecycle: the server's /api/performance/scrape endpoint
  // already chains fetch-stats → phase1-report → analytics:diagnose, so by
  // the time "抓取结束 (code=0)" fires, snapshot-latest.json is already up to
  // date. We just need to re-pull /api/analytics here.
  es.addEventListener("job.log", (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      const line = typeof msg.message === "string" ? msg.message : "";
      if (/抓取结束\s*\(code=0\)/.test(line)) {
        setTimeout(() => refreshAll(), 300);
      }
    } catch { /* ignore */ }
  });

  // Fallback: also handle default `message` events if the server ever
  // emits them unnamed.
  es.onmessage = (ev) => {
    try {
      const data = JSON.parse(ev.data);
      if (data.type === "job.snapshot" || data.type === "job.update" || data.type === "stats") {
        refreshJobsAlerts();
      }
    } catch { /* ignore */ }
  };
};

// ── Zone 1: stats ──────────────────────────────────────────

const num = (v, digits = 0) => (typeof v === "number" ? v.toFixed(digits) : "—");

const renderStats = () => {
  const row = document.getElementById("stats-row");
  const sub = document.getElementById("stats-sub");
  if (!row) return;

  const a = STATE.analytics;
  const availableAnalytics = a && !a.available && a.available !== false ? a : (a && a.aggregateFunnel ? a : null);

  row.innerHTML = "";
  const tpl = document.getElementById("tpl-stat");

  const add = (label, value, delta = "", valueClass = "") => {
    const frag = tpl.content.cloneNode(true);
    frag.querySelector(".stat-label").textContent = label;
    const vEl = frag.querySelector(".stat-value");
    vEl.textContent = value;
    if (valueClass) vEl.classList.add(valueClass);
    frag.querySelector(".stat-delta").textContent = delta;
    row.appendChild(frag);
  };

  if (availableAnalytics) {
    const f = availableAnalytics.aggregateFunnel;
    const sT = availableAnalytics.benchmarks?.sTierCompletionRate ?? 12;
    add("样本", `${availableAnalytics.sampleSize ?? 0}`, `${availableAnalytics.dateRange?.start?.slice(5) ?? ""}~${availableAnalytics.dateRange?.end?.slice(5) ?? ""}`);
    add("总播放", num(f.totalViews), "");
    add("完播率", `${num(f.avgCompletionRate, 1)}%`, `距基线 ${num(f.avgCompletionRate - sT, 1)}pp`, f.avgCompletionRate >= sT ? "ok" : "warn");
    add("首段流失", `${num(f.avgFirstDrop, 0)}%`, "<75% 及格", f.avgFirstDrop < 75 ? "ok" : "err");
    add("分享率", `${num(f.avgSharePct, 2)}%`, "3% 标杆", f.avgSharePct >= 3 ? "ok" : "warn");
    sub.textContent = `诊断更新: ${availableAnalytics.generatedAt?.slice(0, 16).replace("T", " ") ?? "—"}`;
  } else {
    add("运行中任务", String(STATE.config?.runningJobCount ?? 0));
    add("排期条目", String(STATE.schedule.entries?.length ?? 0));
    add("选题池", String(STATE.schedule.topics?.length ?? 0));
    sub.textContent = "尚无 analytics 快照 — 运行 `npm run analytics:diagnose`";
  }
};

// ── Zone 2: alerts ─────────────────────────────────────────

const ALERT_ICON = {failed: "💥", publishing: "📤", ready_stale: "⏰", critical_roots: "🚨", session: "🔑"};

const buildAlerts = () => {
  const alerts = [];
  const now = Date.now();

  // Failed schedule entries
  for (const e of STATE.schedule.entries ?? []) {
    if (e.status === "failed") {
      alerts.push({
        severity: "critical",
        icon: ALERT_ICON.failed,
        title: `排期失败: ${e.idea.slice(0, 28)}`,
        sub: e.failureReason || "原因未记录",
        actions: [{label: "重试", kind: "primary", entryId: e.id, op: "retry"}, {label: "详情", kind: "ghost", entryId: e.id, op: "view-bundle"}],
      });
    }
  }

  // Publishing waiting for feedId回填
  for (const e of STATE.schedule.entries ?? []) {
    if (e.status === "publishing") {
      alerts.push({
        severity: "warn",
        icon: ALERT_ICON.publishing,
        title: `等待回填 feedId: ${e.idea.slice(0, 28)}`,
        sub: `bundle: ${e.bundleDir ?? "—"}`,
        actions: [{label: "回填", kind: "primary", entryId: e.id, op: "fill-feed-id"}, {label: "查看 bundle", kind: "ghost", entryId: e.id, op: "view-bundle"}],
      });
    }
  }

  // Ready but scheduled_at has passed
  for (const e of STATE.schedule.entries ?? []) {
    if (e.status === "ready" && new Date(e.scheduledAt).getTime() < now - 3600_000) {
      alerts.push({
        severity: "warn",
        icon: ALERT_ICON.ready_stale,
        title: `Ready 已超时: ${e.idea.slice(0, 28)}`,
        sub: `排期 ${e.scheduledAt.slice(5, 16)}`,
        actions: [{label: "立即投放", kind: "primary", entryId: e.id, op: "run-publish"}],
      });
    }
  }

  // Analytics: 3+ critical-hook root causes in latest snapshot
  const a = STATE.analytics;
  if (a?.diagnoses) {
    const criticals = a.diagnoses.filter((d) => d.rootCauses?.some((c) => c.severity === "critical" && c.layer === "hook")).length;
    if (criticals >= 3) {
      alerts.push({
        severity: "info",
        icon: ALERT_ICON.critical_roots,
        title: `${criticals} 条视频 hook 严重失败`,
        sub: "建议查看运营日报并应用 overlay actions",
        actions: [{label: "查看日报", kind: "primary", href: "/schedule"}],
      });
    }
  }

  return alerts;
};

const renderAlerts = () => {
  const list = document.getElementById("alerts-list");
  const sub = document.getElementById("alerts-sub");
  if (!list) return;
  const alerts = buildAlerts();
  sub.textContent = alerts.length === 0 ? "一切正常" : `${alerts.length} 项`;

  if (alerts.length === 0) {
    list.innerHTML = `<div class="alert-empty">🌤  一切正常，去休息吧</div>`;
    return;
  }

  const tpl = document.getElementById("tpl-alert");
  list.innerHTML = "";
  for (const a of alerts) {
    const frag = tpl.content.cloneNode(true);
    const row = frag.querySelector(".alert-row");
    row.dataset.severity = a.severity;
    frag.querySelector(".alert-icon").textContent = a.icon;
    frag.querySelector(".alert-title").textContent = a.title;
    frag.querySelector(".alert-sub").textContent = a.sub;
    const actions = frag.querySelector(".alert-actions");
    for (const act of a.actions) {
      const btn = document.createElement(act.href ? "a" : "button");
      btn.className = act.kind === "primary" ? "btn-mini" : "btn-mini";
      if (act.kind === "primary") btn.style.background = "var(--accent)";
      if (act.kind === "primary") btn.style.color = "#1a1a1a";
      btn.textContent = act.label;
      if (act.href) {
        btn.href = act.href;
      } else {
        btn.addEventListener("click", () => handleAlertAction(act));
      }
      actions.appendChild(btn);
    }
    list.appendChild(frag);
  }
};

const handleAlertAction = async (act) => {
  if (act.op === "fill-feed-id") {
    const feedId = prompt("填入 WeChat feedId（15+ 位数字）");
    if (!feedId) return;
    const title = prompt("可选: WeChat 上架后的标题") || "";
    const r = await fetch("/api/schedule/publish", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({id: act.entryId, feedId, wechatTitle: title}),
    });
    if (!r.ok) alert(`失败: ${(await r.json()).error}`);
    else refreshAll();
  } else if (act.op === "retry") {
    alert("请在 CLI 运行: npm run schedule:run -- --id " + act.entryId);
  } else if (act.op === "run-publish") {
    alert("请在 CLI 运行: npm run schedule:run -- --id " + act.entryId);
  } else if (act.op === "view-bundle") {
    openBundleDrawer(act.entryId);
  }
};

// ── Zone 3: schedule up-next ───────────────────────────────

const STATUS_LABEL = {pending: "待生成", generating: "生成中", ready: "已就绪", publishing: "投放中", published: "已发布", failed: "失败"};
const STATUS_ICON = {pending: "⏳", generating: "⚙️", ready: "✅", publishing: "📤", published: "🏁", failed: "❌"};

const renderSchedule = () => {
  const list = document.getElementById("sched-list");
  if (!list) return;

  const now = Date.now();
  const upcoming = (STATE.schedule.entries ?? [])
    .filter((e) => e.status !== "published" && e.status !== "failed")
    .filter((e) => new Date(e.scheduledAt).getTime() >= now - 3600_000)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    .slice(0, 5);

  if (upcoming.length === 0) {
    list.innerHTML = `<div class="sched-empty">🌤  未来没有待发布任务 — 点右上角「+ 新任务」加入</div>`;
    return;
  }

  const tpl = document.getElementById("tpl-sched");
  list.innerHTML = "";
  for (const e of upcoming) {
    const frag = tpl.content.cloneNode(true);
    frag.querySelector(".sched-icon").textContent = STATUS_ICON[e.status] ?? "·";
    const d = new Date(e.scheduledAt);
    frag.querySelector(".sched-time").textContent =
      `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    frag.querySelector(".sched-idea").textContent = e.idea.length > 32 ? `${e.idea.slice(0, 32)}…` : e.idea;
    const s = frag.querySelector(".sched-status");
    s.textContent = STATUS_LABEL[e.status] ?? e.status;
    s.dataset.status = e.status;

    const actions = frag.querySelector(".sched-actions");
    if (e.status === "pending") {
      actions.appendChild(mkBtn("立即生成", () => alert("npm run schedule:run -- --id " + e.id)));
    } else if (e.status === "ready" || e.status === "publishing") {
      actions.appendChild(mkBtn("查看", () => openBundleDrawer(e.id)));
    }
    list.appendChild(frag);
  }
};

const mkBtn = (label, onClick) => {
  const b = document.createElement("button");
  b.className = "btn-mini";
  b.textContent = label;
  b.addEventListener("click", onClick);
  return b;
};

// ── Bundle drawer ─────────────────────────────────────────

const openBundleDrawer = async (entryId) => {
  const drawer = document.getElementById("drawer-bundle");
  const body = document.getElementById("bundle-body");
  document.getElementById("bundle-title").textContent = "发布包 · " + entryId.slice(-8);
  body.innerHTML = "加载中...";
  drawer.showModal();

  const entry = (STATE.schedule.entries ?? []).find((e) => e.id === entryId);
  if (!entry) { body.textContent = "条目不存在"; return; }

  const lines = [];
  lines.push("<dl>");
  lines.push(`<dt>主题</dt><dd>${entry.idea}</dd>`);
  lines.push(`<dt>状态</dt><dd>${STATUS_LABEL[entry.status] ?? entry.status}</dd>`);
  lines.push(`<dt>排期</dt><dd>${entry.scheduledAt.replace("T", " ").slice(0, 16)}</dd>`);
  if (entry.runId) lines.push(`<dt>runId</dt><dd>${entry.runId}</dd>`);
  if (entry.bundleDir) lines.push(`<dt>bundle</dt><dd>${entry.bundleDir}</dd>`);
  if (entry.feedId) lines.push(`<dt>feedId</dt><dd>${entry.feedId}</dd>`);
  if (entry.failureReason) lines.push(`<dt>失败原因</dt><dd>${entry.failureReason}</dd>`);
  lines.push("</dl>");
  body.innerHTML = lines.join("");
};

// ── New-task drawer ───────────────────────────────────────

const openNewTaskDrawer = () => {
  const d = document.getElementById("drawer-new");
  const msg = document.getElementById("new-task-msg");
  msg.textContent = "";
  msg.className = "msg";
  d.showModal();
  document.getElementById("new-idea").focus();
};

const submitNewTask = async (e) => {
  e.preventDefault();
  const idea = document.getElementById("new-idea").value.trim();
  const at = document.getElementById("new-at").value;
  const slot = document.getElementById("new-slot").value;
  const priority = Number(document.getElementById("new-priority").value) || 5;
  const tier = document.getElementById("new-tier").value || null;
  const msg = document.getElementById("new-task-msg");

  if (!idea) { msg.textContent = "请输入主题"; msg.className = "msg err"; return; }
  if (!at) { msg.textContent = "请选择排期时间"; msg.className = "msg err"; return; }

  msg.textContent = "加入中..."; msg.className = "msg";
  try {
    const r = await fetch("/api/schedule/add", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({idea, at, slot, priority, tier}),
    });
    if (!r.ok) {
      const err = await r.json().catch(() => ({error: "unknown"}));
      msg.textContent = `失败: ${err.error}`;
      msg.className = "msg err";
      return;
    }
    msg.textContent = "✓ 已加入队列"; msg.className = "msg ok";
    await refreshAll();
    setTimeout(() => document.getElementById("drawer-new").close(), 800);
  } catch (err) {
    msg.textContent = "网络错误: " + err.message;
    msg.className = "msg err";
  }
};

// ── Render dispatcher ──────────────────────────────────────

const render = () => { renderStats(); renderAlerts(); renderSchedule(); };

// ── Boot ───────────────────────────────────────────────────

const wireDrawers = () => {
  document.getElementById("btn-new-task")?.addEventListener("click", openNewTaskDrawer);
  document.getElementById("new-task-form")?.addEventListener("submit", submitNewTask);
  document.querySelectorAll("[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => btn.closest("dialog").close());
  });
};

wireDrawers();
refreshAll();
connectSSE();
setInterval(refreshAll, 30_000);
