// ═══════════════════════════════════════════════════════════════
// 数据与分析 (/analytics)
// ───────────────────────────────────────────────────────────────
// 职责：
//   - 拉 /api/analytics —— snapshot-latest.json 渲染出可视化
//   - 留存漏斗（5 桶 + 整体漏斗百分比）
//   - Top/Bottom 3 视频对比
//   - 模式发现卡片（pattern.finding + Top/Bottom 频率条）
//   - 行动清单（overlay actions，checkbox 勾选 → PATCH /api/analytics/overlay/:id）
//   - 闭环：勾选后 overlay.json 被写入，hook-variants 在下次生成时自动 pick
//
// 注意：SSE 连接共享 /api/events（生成/调度事件），分析快照本身不推送
// —— 通过简单的"刷新快照"按钮手动触发再拉。
// ═══════════════════════════════════════════════════════════════

import { toast, apiJson, fmtAbsTime, fmtNumber, fmtPct, el, escapeHtml } from "/ui.js";

// ── State ──────────────────────────────────────────────────

const state = {
  snapshot: null,    // 完整 AnalyticsSnapshot
  actionsById: new Map()
};

// ── Boot ───────────────────────────────────────────────────

const scrapeState = { pendingId: null };

// 抓取最新 feed 数据 + 跑分析 —— 模块级函数,顶部 #btn-scrape 和空状态"立即抓取"
// 都走同一个实现。{silent:true} 时跳过 confirm 弹窗(空状态自己有文案说明)。
async function startScrape(opts = {}) {
  if (!opts.silent && !confirm("将从视频号后台抓取最新 feed 数据。\n\n会弹出浏览器，如已扫码登录（与发布共用同一个登录态）则自动跳过。\n耗时约 1-5 分钟，过程会在页面下方显示实时日志。\n\n确定继续？")) return;
  const btnScrape = document.getElementById("btn-scrape");
  const original = btnScrape?.textContent;
  if (btnScrape) {
    btnScrape.disabled = true;
    btnScrape.textContent = "抓取中…";
  }
  const banner = document.getElementById("scrape-login-banner");
  if (banner) banner.style.display = "";
  scrapeLog("— 启动抓取 —", { reset: true, show: true });
  try {
    const result = await apiJson("/api/performance/scrape", { method: "POST" });
    if (result?.accepted) {
      scrapeState.pendingId = result.scrapeId;
      scrapeLog(`scrapeId=${result.scrapeId}`, { show: true });
      setScrapePanelSub("运行中…（日志经 SSE 推送）");
      toast("已启动抓取，进度显示在下方面板", { kind: "ok" });
    } else {
      toast("启动抓取失败", { kind: "err" });
      if (btnScrape && original != null) { btnScrape.disabled = false; btnScrape.textContent = original; }
    }
  } catch (err) {
    scrapeLog(`❌ 启动失败：${err.message}`, { show: true });
    toast(`抓取启动失败：${err.message}`, { kind: "err" });
    if (btnScrape && original != null) { btnScrape.disabled = false; btnScrape.textContent = original; }
  }
  // 按钮状态在 SSE 收到 "抓取结束" 时由 resetScrapeButton() 恢复
}

// 只跑诊断层(已有 raw 数据)—— 比 startScrape 快,不需要扫码
async function startDiagnoseOnly() {
  const btnRefresh = document.getElementById("btn-refresh");
  const original = btnRefresh?.textContent;
  if (btnRefresh) {
    btnRefresh.disabled = true;
    btnRefresh.textContent = "分析中…（20-60s）";
  }
  try {
    let ran = false;
    try {
      const result = await apiJson("/api/analytics/diagnose", { method: "POST" });
      ran = result?.ok === true;
      if (!ran) {
        const tail = (result?.stderrTail || "").split("\n").filter(Boolean).slice(-1)[0] || "";
        toast(`诊断失败（code=${result?.code ?? "?"}）${tail ? " · " + tail : ""}`, { kind: "warn", timeout: 6000 });
      }
    } catch (err) {
      toast(`诊断未执行：${err.message}`, { kind: "warn" });
    }
    await loadAndRender({ announce: true, ran });
  } finally {
    if (btnRefresh && original != null) { btnRefresh.disabled = false; btnRefresh.textContent = original; }
  }
}

(async () => {
  attachSSE();
  document.getElementById("btn-refresh")?.addEventListener("click", startDiagnoseOnly);
  document.getElementById("btn-scrape")?.addEventListener("click", () => startScrape());

  // 下载菜单 —— 点按钮切换显示,点外面关掉,点菜单项走浏览器下载
  const btnDownload = document.getElementById("btn-download");
  const downloadMenu = document.getElementById("download-menu");
  if (btnDownload && downloadMenu) {
    btnDownload.addEventListener("click", (ev) => {
      ev.stopPropagation();
      downloadMenu.style.display = downloadMenu.style.display === "none" ? "block" : "none";
    });
    document.addEventListener("click", (ev) => {
      if (!downloadMenu.contains(ev.target) && ev.target !== btnDownload) {
        downloadMenu.style.display = "none";
      }
    });
    // hover 高亮 —— 深色主题用 warm accent 微底色,和项目其它 hover 态一致
    for (const item of downloadMenu.querySelectorAll(".dropdown__item")) {
      item.addEventListener("mouseenter", () => { item.style.background = "var(--accent-warm-bg)"; });
      item.addEventListener("mouseleave", () => { item.style.background = ""; });
      item.addEventListener("click", () => { downloadMenu.style.display = "none"; });
    }
  }

  attachScrapePanel();
  attachVideoList();
  attachDetailDrawer();
  await loadAndRender();
})();

// ── 抓取进度面板 ────────────────────────────────────────────

function attachScrapePanel() {
  document.getElementById("scrape-panel-clear")?.addEventListener("click", () => {
    const pre = document.getElementById("scrape-log");
    if (pre) pre.textContent = "";
  });
  document.getElementById("scrape-panel-close")?.addEventListener("click", () => {
    const panel = document.getElementById("scrape-panel");
    if (panel) panel.style.display = "none";
  });
}

function scrapeLog(line, opts = {}) {
  const panel = document.getElementById("scrape-panel");
  const pre = document.getElementById("scrape-log");
  if (!panel || !pre) return;
  if (opts.show) panel.style.display = "";
  if (opts.reset) pre.textContent = "";
  const ts = new Date().toTimeString().slice(0, 8);
  pre.textContent += `[${ts}] ${line}\n`;
  pre.scrollTop = pre.scrollHeight;
}

function setScrapePanelSub(text) {
  const sub = document.getElementById("scrape-panel-sub");
  if (sub) sub.textContent = text;
}

function resetScrapeButton() {
  const btn = document.getElementById("btn-scrape");
  if (!btn) return;
  btn.disabled = false;
  btn.textContent = "📡 抓取最新";
}

async function loadAndRender(opts = {}) {
  try {
    const prevGeneratedAt = state.snapshot?.generatedAt;
    const snap = await apiJson("/api/analytics");
    if (snap.available === false) {
      renderUnavailable(snap.reason);
      return;
    }
    state.snapshot = snap;
    state.actionsById = new Map((snap.overlayActions ?? []).map((a) => [a.id, a]));
    renderAll();
    if (opts.announce) {
      const same = prevGeneratedAt && prevGeneratedAt === snap.generatedAt;
      if (same && opts.ran) {
        // We re-ran the diagnoser but the snapshot is byte-identical —
        // means the inputs haven't changed since last run.
        toast(`分析已重跑，但源数据未变（快照生成于 ${fmtAbsTime(snap.generatedAt)}）`, { kind: "info", timeout: 4000 });
      } else if (same) {
        toast(`快照未变（生成于 ${fmtAbsTime(snap.generatedAt)}）`, { kind: "info", timeout: 4000 });
      } else {
        toast(`已同步最新快照（${fmtAbsTime(snap.generatedAt)}）`, { kind: "ok" });
      }
    }
  } catch (err) {
    toast(`加载分析数据失败：${err.message}`, { kind: "err" });
  }
}

function attachSSE() {
  const dot = document.getElementById("sse-status");
  if (dot) dot.dataset.state = "connecting";
  const es = new EventSource("/api/events");
  es.addEventListener("open", () => { if (dot) dot.dataset.state = "on"; });
  es.addEventListener("error", () => { if (dot) dot.dataset.state = "off"; });
  // 服务器 SSE 走的是具名 event（`event: job.log\ndata: {...}`），
  // 所以要 addEventListener("job.log", ...) 而不是 "message"。
  es.addEventListener("job.log", (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (!scrapeState.pendingId || msg.jobId !== scrapeState.pendingId) return;

      const line = typeof msg.message === "string" ? msg.message : JSON.stringify(msg);
      scrapeLog(line, { show: true });

      // Banner 控制 —— 检测到等待扫码时高亮提示，登录成功时隐藏
      const banner = document.getElementById("scrape-login-banner");
      if (banner) {
        if (/请.*扫码|等待.*登录|请在弹出的浏览器/.test(line)) {
          banner.style.display = "";
        } else if (/已登录|登录成功|检测到登录|正在加载/.test(line)) {
          banner.style.display = "none";
        }
      }

      if (/抓取结束\s*\(code=0\)/.test(line)) {
        // 服务端 /api/performance/scrape 已经串好了:
        //   fetch-stats → phase1-report → analytics:diagnose
        // code=0 意味着 snapshot-latest.json 已刷新，前端只需重新拉取渲染。
        scrapeState.pendingId = null;
        if (banner) banner.style.display = "none";
        setScrapePanelSub("抓取 + 分析完成 ✅");
        resetScrapeButton();
        toast("抓取 + 分析完成，刷新快照中…", { kind: "ok" });
        scrapeLog("— 刷新页面快照 —", { show: true });
        loadAndRender({ announce: true, ran: true })
          .then(() => scrapeLog("✅ 页面已更新", { show: true }))
          .catch((err) => scrapeLog(`❌ 刷新失败：${err.message}`, { show: true }));
      } else if (/抓取结束\s*\(code=/.test(line)) {
        scrapeState.pendingId = null;
        if (banner) banner.style.display = "none";
        setScrapePanelSub("抓取失败 ❌");
        resetScrapeButton();
        toast("抓取/分析失败，见面板日志", { kind: "err" });
      }
    } catch {}
  });
}

// ── Render orchestrator ───────────────────────────────────

function renderAll() {
  renderHeader();
  renderMetricGrid();
  renderFunnel();
  renderTopBottom();
  renderAllVideos();
  renderPatterns();
  renderActions();
}

// 空状态:第一次进这个页面,或者快照被删了。永远不要让用户去 terminal 跑命令 ——
// 工作台就应该能自举。两个按钮直接触发已有的后端接口:
//   ① 立即抓取 + 分析:完整链路(fetch-stats → phase1-report → analytics:diagnose),
//      从 0 起冷启 必选这个。后端以 SSE 推进度到抓取面板。
//   ② 只重新分析:已有源数据,只重跑诊断层。已经有 detail-deep/merged.json 时更快。
// 点击会复用顶部 #btn-scrape / #btn-refresh 的完整逻辑(含确认框、日志面板、
// banner 切换),避免在两处维护重复代码。
function renderUnavailable(reason) {
  const main = document.querySelector(".main__inner");
  main.innerHTML = "";

  // 直接调模块级函数,不走程序化 click indirection —— 之前试过那个,点了没反应
  // (btn-scrape 的监听器从闭包里拿 btnScrape,某些时序下已被 disabled/重置)。
  const btnScrapeNow = el(
    "button",
    { class: "btn btn--primary", onClick: () => startScrape() },
    "📡 立即抓取 + 分析"
  );
  const btnDiagnoseOnly = el(
    "button",
    { class: "btn", onClick: () => startDiagnoseOnly() },
    "🔁 只重新分析(已有抓取数据)"
  );

  main.appendChild(el("div", { class: "empty", style: "min-height: 360px; gap: 12px;" }, [
    el("div", { class: "empty__icon" }, "📊"),
    el("div", { class: "empty__title" }, "还没有分析快照"),
    el(
      "div",
      { class: "empty__sub", style: "max-width: 520px; margin: 0 auto;" },
      reason && !/snapshot-latest\.json/.test(reason)
        ? reason
        : "工作台还没从视频号后台抓过任何数据。点下面按钮启动抓取,大约 1-5 分钟,进度会在页面下方实时显示。"
    ),
    el("div", { style: "display: flex; gap: 10px; margin-top: 14px; justify-content: center; flex-wrap: wrap;" }, [
      btnScrapeNow,
      btnDiagnoseOnly
    ])
  ]));
}

// ── Header ────────────────────────────────────────────────

function renderHeader() {
  const s = state.snapshot;
  const sub = document.getElementById("analytics-sub");
  if (sub) sub.textContent = `${s.sampleSize} 条样本 · ${s.dateRange.start.slice(0, 10)} — ${s.dateRange.end.slice(0, 10)}`;
  const meta = document.getElementById("snapshot-meta");
  if (meta) meta.textContent = `快照生成于 ${fmtAbsTime(s.generatedAt)} · 样本量 ${s.sampleSize} · 基准完播率 ${s.benchmarks.sTierCompletionRate}%`;
}

// ── Metric grid ───────────────────────────────────────────

function renderMetricGrid() {
  const s = state.snapshot;
  const f = s.aggregateFunnel;
  const grid = document.getElementById("metric-grid");
  grid.replaceChildren(
    buildMetric("总播放", fmtNumber(f.totalViews), "累计曝光"),
    buildMetric("平均完播率", fmtPct(f.avgCompletionRate / 100, 1), deltaLabel(f.avgCompletionRate, s.benchmarks.sTierCompletionRate)),
    buildMetric("平均跳出率", fmtPct(f.avgSkipRate / 100, 1), f.avgSkipRate > 50 ? "高" : "正常", f.avgSkipRate > 50 ? "down" : null),
    buildMetric("首跳点", fmtPct(f.avgFirstDrop / 100, 1), "平均在此位置首次下滑"),
    buildMetric("分享率", fmtPct(f.avgSharePct / 100, 2), `${f.totalShares} 次分享`)
  );
}

function buildMetric(label, value, delta, trend) {
  return el("div", { class: "metric", style: "padding: 12px 14px; background: var(--bg-sunken); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm);" }, [
    el("span", { class: "metric__label" }, label),
    el("span", { class: "metric__value" }, value),
    el("span", { class: "metric__delta", dataset: trend ? { trend } : {} }, delta)
  ]);
}

function deltaLabel(actual, benchmark) {
  const diff = actual - benchmark;
  const sign = diff >= 0 ? "+" : "";
  return `${sign}${diff.toFixed(1)} vs 基准 ${benchmark}%`;
}

// ── Funnel visualization ──────────────────────────────────

function renderFunnel() {
  const chart = document.getElementById("funnel-chart");
  const sub = document.getElementById("funnel-sub");
  const s = state.snapshot;

  // 从 diagnoses 聚合出平均 bucket curve
  const avgBuckets = averageBuckets(s.diagnoses);
  if (!avgBuckets) {
    chart.replaceChildren(el("div", { class: "empty__sub", style: "padding: 20px; text-align: center;" }, "暂无分位数据"));
    if (sub) sub.textContent = "—";
    return;
  }
  if (sub) sub.textContent = `基于 ${s.diagnoses.length} 条视频的 quintile 平均（WeChat API 只给 5 分位，无法到秒级）`;

  chart.replaceChildren(
    ...avgBuckets.map((b, i) => {
      const pct = b.rate; // 0..1
      const drop = b.dropFromPrev != null ? `-${(b.dropFromPrev * 100).toFixed(1)}%` : "";
      const { label, layerLabel, title } = bucketMeta(i);
      return el("div", { class: "funnel__row", title }, [
        el("span", {
          class: "funnel__label",
          style: "display: flex; flex-direction: column; line-height: 1.2; gap: 2px;"
        }, [
          el("span", { style: "color: var(--text-secondary); font-size: var(--text-xs);" }, label),
          layerLabel
            ? el("span", { style: "color: var(--text-dim); font-size: 10px;" }, layerLabel)
            : null
        ].filter(Boolean)),
        el("div", { class: "funnel__bar" }, [
          el("div", { class: "funnel__fill", style: `width: ${(pct * 100).toFixed(1)}%;` }),
          drop ? el("span", { class: "funnel__drop" }, drop) : null
        ].filter(Boolean)),
        el("span", { class: "funnel__val" }, `${(pct * 100).toFixed(1)}%`)
      ]);
    })
  );
}

// 分位桶含义（WeChat 视频号 API 只返 6 点：起始 + 五个 L/5 分位）
// 下行掉落归因到脚本层（types.ts 定义）：
//   B0→B1: hook       | B1→B2: scene_bridge | B2→B3: midroll
//   B3→B4: payoff     | B4→B5: cta
function bucketMeta(i) {
  const meta = [
    { label: "0%",   layerLabel: "起始",   title: "视频开始 —— 所有人都在此位置（100% 基线）" },
    { label: "20%",  layerLabel: "Hook",   title: "前 1/5 观看点 —— 钩子 Scene 1 决定的留存" },
    { label: "40%",  layerLabel: "过渡",   title: "2/5 观看点 —— Scene 1 → Scene 2 衔接决定的留存" },
    { label: "60%",  layerLabel: "中段",   title: "3/5 观看点 —— Scene 3 payoff setup" },
    { label: "80%",  layerLabel: "高潮",   title: "4/5 观看点 —— Scene 4 payoff" },
    { label: "100%", layerLabel: "结尾",   title: "5/5 观看点 —— CTA / 结尾留存（完播率）" }
  ];
  return meta[i] ?? { label: `B${i}`, layerLabel: "", title: "" };
}

function averageBuckets(diagnoses) {
  if (!diagnoses || diagnoses.length === 0) return null;
  const valid = diagnoses.filter((d) => Array.isArray(d.buckets) && d.buckets.length === 6);
  if (valid.length === 0) return null;
  const avg = Array.from({ length: 6 }, (_, i) => ({ index: i, rate: 0, dropFromPrev: 0, count: 0 }));
  for (const d of valid) {
    for (let i = 0; i < 6; i++) {
      avg[i].rate += d.buckets[i].rate;
      if (d.buckets[i].dropFromPrev != null) avg[i].dropFromPrev += d.buckets[i].dropFromPrev;
      avg[i].count++;
    }
  }
  return avg.map((b, i) => ({
    rate: b.rate / b.count,
    dropFromPrev: i === 0 ? null : b.dropFromPrev / b.count
  }));
}

// ── Top / Bottom 视频 ─────────────────────────────────────

function renderTopBottom() {
  const s = state.snapshot;
  const sub = document.getElementById("topbot-sub");
  const sorted = s.diagnoses.slice().sort((a, b) => b.completionRate - a.completionRate);
  const top = sorted.slice(0, 3);
  const bot = sorted.slice(-3).reverse();

  document.getElementById("top-list").replaceChildren(...top.map(buildVidRow));
  document.getElementById("bottom-list").replaceChildren(...bot.map(buildVidRow));
  if (sub) sub.textContent = `${s.diagnoses.length} 条视频中的两端`;
}

function buildVidRow(d) {
  return el("div", { class: "vid-row", title: d.title }, [
    el("span", { class: "vid-row__title" }, d.title),
    el("span", { class: "vid-row__compl" }, fmtPct(d.completionRate / 100, 1)),
    el("span", { class: "vid-row__views" }, fmtNumber(d.views))
  ]);
}

// ── Patterns ──────────────────────────────────────────────

function renderPatterns() {
  const s = state.snapshot;
  const list = document.getElementById("patterns-list");
  const sub = document.getElementById("patterns-sub");
  const patterns = s.patterns ?? [];
  if (patterns.length === 0) {
    list.replaceChildren(el("div", { class: "empty__sub", style: "padding: 20px; text-align: center;" }, "暂未挖掘出显著模式（需 ≥ 2× 倍数且支持 ≥ 2 条）"));
    if (sub) sub.textContent = "0 条";
    return;
  }
  if (sub) sub.textContent = `${patterns.length} 条显著模式`;
  list.replaceChildren(...patterns.map(buildPatternCard));
}

function buildPatternCard(p) {
  const multLabel = `${p.multiplier.toFixed(1)}×`;
  return el("div", { class: "card", style: "background: var(--bg-sunken); padding: var(--space-3) var(--space-4);" }, [
    el("div", { style: "display: flex; align-items: center; gap: var(--space-2); margin-bottom: 8px; flex-wrap: wrap;" }, [
      el("span", { class: "pill", dataset: { status: "info" } }, p.dimension ?? "hook"),
      el("span", { style: "font-family: var(--font-mono); font-size: var(--text-xs); color: var(--accent-warm);" }, multLabel),
      el("span", { style: "font-size: var(--text-xs); color: var(--text-dim); font-family: var(--font-mono);" }, p.id)
    ]),
    el("div", { style: "font-size: var(--text-sm); color: var(--text-primary); line-height: var(--leading-relaxed); margin-bottom: 10px;" }, p.finding),
    el("div", { style: "display: grid; gap: 6px;" }, [
      el("div", { class: "freq" }, [
        el("span", { class: "freq__label" }, "Top"),
        el("div", { class: "freq__track" }, [el("div", { class: "freq__fill freq__fill--top", style: `width: ${(p.topFrequency * 100).toFixed(0)}%;` })]),
        el("span", { class: "freq__pct" }, fmtPct(p.topFrequency, 0))
      ]),
      el("div", { class: "freq" }, [
        el("span", { class: "freq__label" }, "Bottom"),
        el("div", { class: "freq__track" }, [el("div", { class: "freq__fill freq__fill--bottom", style: `width: ${(p.bottomFrequency * 100).toFixed(0)}%;` })]),
        el("span", { class: "freq__pct" }, fmtPct(p.bottomFrequency, 0))
      ])
    ]),
    p.recommendedAction
      ? el("div", { style: "margin-top: 10px; font-size: var(--text-xs); color: var(--text-muted); font-family: var(--font-mono);" }, `→ ${p.recommendedAction}`)
      : null
  ]);
}

// ── Actions（闭环核心） ───────────────────────────────────

function renderActions() {
  const s = state.snapshot;
  const list = document.getElementById("actions-list");
  const count = document.getElementById("actions-count");
  const actions = s.overlayActions ?? [];
  if (actions.length === 0) {
    list.replaceChildren(el("div", { class: "empty__sub", style: "padding: 20px; text-align: center;" }, "暂无待决策 action"));
    if (count) count.textContent = "0 条";
    return;
  }

  const applied = actions.filter((a) => a.status === "applied").length;
  const dismissed = actions.filter((a) => a.status === "dismissed").length;
  const proposed = actions.filter((a) => a.status === "proposed").length;
  if (count) count.textContent = `共 ${actions.length} · 已应用 ${applied} · 待决 ${proposed} · 驳回 ${dismissed}`;

  list.replaceChildren(...actions.map(buildActionRow));
}

function buildActionRow(a) {
  const status = a.status ?? "proposed";
  const checked = status === "applied";
  const row = el("div", { class: "action-row", dataset: { status, id: a.id } }, [
    el("input", {
      type: "checkbox",
      class: "checkbox",
      checked: checked ? "" : null,
      onChange: (ev) => handleToggleAction(a.id, ev.target.checked ? "applied" : "proposed")
    }),
    el("div", { class: "action-row__body" }, [
      el("div", { class: "action-row__head" }, [
        el("span", { class: "action-row__op" }, a.operation),
        ...renderParamsBadges(a.parameters),
        el("span", { class: "pill pill--plain", dataset: { status: pillStatusFor(status) } }, labelForStatus(status))
      ]),
      el("div", { class: "action-row__rationale" }, a.rationale ?? ""),
      el("div", { class: "action-row__meta" }, [
        `source: ${a.sourcePatternId}  ·  `,
        a.createdAt ? `生成于 ${fmtAbsTime(a.createdAt)}` : ""
      ])
    ]),
    el("div", { class: "action-row__actions" },
      status === "dismissed"
        ? [el("button", { class: "btn btn--subtle btn--xs", onClick: () => handleToggleAction(a.id, "proposed") }, "恢复")]
        : [el("button", { class: "btn btn--subtle btn--xs", onClick: () => handleToggleAction(a.id, "dismissed"), title: "驳回" }, "驳回")]
    )
  ]);
  return row;
}

function renderParamsBadges(params) {
  if (!params) return [];
  return Object.entries(params).map(([k, v]) =>
    el("span", { style: "font-family: var(--font-mono); font-size: var(--text-xs); color: var(--text-muted);" },
      `${k}=${Array.isArray(v) ? v.join(",") : String(v)}`)
  );
}

function pillStatusFor(status) {
  if (status === "applied") return "ok";
  if (status === "dismissed") return "err";
  return "warn";
}

function labelForStatus(status) {
  if (status === "applied") return "已应用";
  if (status === "dismissed") return "已驳回";
  return "待决";
}

async function handleToggleAction(actionId, newStatus) {
  try {
    const res = await apiJson(`/api/analytics/overlay/${encodeURIComponent(actionId)}`, {
      method: "PATCH",
      body: JSON.stringify({ status: newStatus })
    });
    const updated = res.action ?? { id: actionId, status: newStatus };
    state.actionsById.set(actionId, { ...state.actionsById.get(actionId), ...updated });
    // 原地更新 snapshot 内的 overlayActions
    const list = state.snapshot.overlayActions ?? [];
    const idx = list.findIndex((a) => a.id === actionId);
    if (idx >= 0) list[idx] = { ...list[idx], ...updated };
    renderActions();
    const kind = newStatus === "applied" ? "ok" : newStatus === "dismissed" ? "warn" : "info";
    const msg = newStatus === "applied" ? "已应用，下次 plan 自动带 bias" : newStatus === "dismissed" ? "已驳回" : "已恢复为待决";
    toast(msg, { kind });
  } catch (err) {
    toast(`更新失败：${err.message}`, { kind: "err" });
    // 回滚 checkbox 状态
    const row = document.querySelector(`.action-row[data-id="${CSS.escape(actionId)}"]`);
    const cb = row?.querySelector("input[type='checkbox']");
    if (cb) cb.checked = !cb.checked;
  }
}

// ══════════════════════════════════════════════════════════════
// 全部视频列表 + 单视频详情抽屉
// ══════════════════════════════════════════════════════════════

const videoListState = { sort: "completion-desc", search: "" };

function attachVideoList() {
  document.getElementById("video-sort")?.addEventListener("change", (ev) => {
    videoListState.sort = ev.target.value;
    renderAllVideos();
  });
  document.getElementById("video-search")?.addEventListener("input", (ev) => {
    videoListState.search = ev.target.value.trim().toLowerCase();
    renderAllVideos();
  });
}

function sortDiagnoses(list) {
  const key = videoListState.sort;
  const copy = list.slice();
  switch (key) {
    case "completion-asc":  return copy.sort((a, b) => (a.completionRate ?? 0) - (b.completionRate ?? 0));
    case "views-desc":      return copy.sort((a, b) => (b.views ?? 0) - (a.views ?? 0));
    case "published-desc":  return copy.sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
    case "skip-desc":       return copy.sort((a, b) => (b.skipRate ?? 0) - (a.skipRate ?? 0));
    case "completion-desc":
    default:                return copy.sort((a, b) => (b.completionRate ?? 0) - (a.completionRate ?? 0));
  }
}

function filterDiagnoses(list) {
  const q = videoListState.search;
  if (!q) return list;
  return list.filter((d) => {
    const title = (d.title ?? "").toLowerCase();
    const feedId = (d.feedId ?? "").toLowerCase();
    return title.includes(q) || feedId.includes(q);
  });
}

function renderAllVideos() {
  const s = state.snapshot;
  const host = document.getElementById("all-videos-table");
  const sub = document.getElementById("all-videos-sub");
  if (!host || !s?.diagnoses) return;

  const filtered = filterDiagnoses(sortDiagnoses(s.diagnoses));
  if (sub) {
    sub.textContent = filtered.length === s.diagnoses.length
      ? `${s.diagnoses.length} 条视频 · 点击查看单条详情`
      : `${filtered.length}/${s.diagnoses.length} 条（已过滤）`;
  }
  host.innerHTML = "";

  // 头行
  const head = el("div", {
    style: "display: grid; grid-template-columns: 1fr 92px 92px 92px 120px 40px; gap: 12px; padding: 8px 16px; font-size: var(--text-xs); color: var(--text-muted); border-bottom: 1px solid var(--border-subtle); background: var(--bg-sunken);"
  }, [
    el("span", {}, "标题"),
    el("span", { style: "text-align: right;" }, "完播率"),
    el("span", { style: "text-align: right;" }, "跳出率"),
    el("span", { style: "text-align: right;" }, "观看"),
    el("span", { style: "text-align: right;" }, "发布"),
    el("span", {}, "")
  ]);
  host.appendChild(head);

  for (const d of filtered) {
    const critical = d.rootCauses?.some((c) => c.severity === "critical");
    const row = el("div", {
      class: "vid-table-row",
      style: "display: grid; grid-template-columns: 1fr 92px 92px 92px 120px 40px; gap: 12px; padding: 10px 16px; border-bottom: 1px solid var(--border-subtle); cursor: pointer; align-items: center; transition: background var(--dur-fast);",
      onMouseover: (ev) => { ev.currentTarget.style.background = "var(--bg-elevated)"; },
      onMouseout: (ev) => { ev.currentTarget.style.background = ""; },
      onClick: () => openVideoDetail(d)
    }, [
      el("span", {
        style: "overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-sm);",
        title: d.title
      }, [
        critical ? el("span", { style: "color: var(--state-failed); margin-right: 6px;" }, "●") : null,
        d.title ?? "(无标题)"
      ].filter(Boolean)),
      el("span", {
        style: `text-align: right; font-family: var(--font-mono); font-size: var(--text-sm); color: ${completionColor(d.completionRate)};`
      }, fmtPct((d.completionRate ?? 0) / 100, 1)),
      el("span", {
        style: "text-align: right; font-family: var(--font-mono); font-size: var(--text-sm); color: var(--text-secondary);"
      }, fmtPct((d.skipRate ?? 0) / 100, 1)),
      el("span", {
        style: "text-align: right; font-family: var(--font-mono); font-size: var(--text-sm); color: var(--text-secondary);"
      }, fmtNumber(d.views ?? 0)),
      el("span", {
        style: "text-align: right; font-family: var(--font-mono); font-size: var(--text-xs); color: var(--text-muted);"
      }, d.publishedAt ?? "—"),
      el("span", { style: "color: var(--text-muted); text-align: center;" }, "›")
    ]);
    host.appendChild(row);
  }

  if (filtered.length === 0) {
    host.appendChild(el("div", {
      class: "empty",
      style: "padding: 30px; text-align: center;"
    }, [
      el("div", { class: "empty__sub" }, "没有匹配的视频")
    ]));
  }
}

function completionColor(rate) {
  if (rate == null) return "var(--text-secondary)";
  if (rate >= 15) return "var(--state-published)";
  if (rate >= 5)  return "var(--accent-warm)";
  return "var(--state-failed)";
}

// ── 详情抽屉 ──────────────────────────────────────────────

function attachDetailDrawer() {
  document.getElementById("vd-close")?.addEventListener("click", () => {
    document.getElementById("video-detail-dlg")?.close();
  });
}

function openVideoDetail(d) {
  const dlg = document.getElementById("video-detail-dlg");
  const titleEl = document.getElementById("vd-title");
  const body = document.getElementById("vd-body");
  if (!dlg || !body) return;

  titleEl.textContent = d.title ?? "视频详情";

  // 设置下载链接 —— 指向后端 /api/analytics/download/video/<feedId>
  const dlCsv = document.getElementById("vd-download-csv");
  const dlJson = document.getElementById("vd-download-json");
  if (d.feedId) {
    if (dlCsv) { dlCsv.href = `/api/analytics/download/video/${d.feedId}?format=csv`; dlCsv.style.display = ""; }
    if (dlJson) { dlJson.href = `/api/analytics/download/video/${d.feedId}`; dlJson.style.display = ""; }
  } else {
    if (dlCsv) dlCsv.style.display = "none";
    if (dlJson) dlJson.style.display = "none";
  }

  body.innerHTML = "";
  body.appendChild(buildDetailBody(d));
  dlg.showModal();
}

function buildDetailBody(d) {
  const wrap = el("div", { style: "display: flex; flex-direction: column; gap: var(--space-4);" });

  // 核心指标卡
  wrap.appendChild(buildVdMetrics(d));

  // 留存曲线
  wrap.appendChild(buildVdRetentionChart(d));

  // 归因（每桶 attributedLayer）
  wrap.appendChild(buildVdAttribution(d));

  // 根因
  if (d.rootCauses?.length) wrap.appendChild(buildVdRootCauses(d));

  // 场景对齐（plan 的每个 scene → 对齐情况）
  if (d.sceneAlignment?.length) wrap.appendChild(buildVdSceneAlignment(d));

  // 基准对比
  if (d.benchmark) wrap.appendChild(buildVdBenchmark(d));

  // meta
  wrap.appendChild(buildVdMeta(d));

  return wrap;
}

function buildVdMetrics(d) {
  const metric = (label, value, sub, color) => el("div", {
    class: "metric",
    style: `padding: var(--space-3); background: var(--bg-sunken); border-radius: var(--radius-sm); border: 1px solid var(--border-subtle);`
  }, [
    el("div", { style: "font-size: var(--text-xs); color: var(--text-muted); margin-bottom: 4px;" }, label),
    el("div", { style: `font-size: var(--text-lg); font-family: var(--font-mono); color: ${color ?? "var(--text-primary)"};` }, value),
    sub ? el("div", { style: "font-size: var(--text-xs); color: var(--text-muted); margin-top: 2px;" }, sub) : null
  ].filter(Boolean));

  return el("section", {
    style: "display: grid; grid-template-columns: repeat(5, 1fr); gap: var(--space-3);"
  }, [
    metric("完播率", fmtPct((d.completionRate ?? 0) / 100, 1), null, completionColor(d.completionRate)),
    metric("跳出率", fmtPct((d.skipRate ?? 0) / 100, 1)),
    metric("分享率", fmtPct((d.shareRate ?? 0) / 100, 2)),
    metric("观看", fmtNumber(d.views ?? 0), `${d.durationSec ?? 0}s`),
    metric("匹配度", d.matchScore != null ? `${(d.matchScore * 100).toFixed(0)}%` : "—", "plan ↔ 成片")
  ]);
}

function buildVdRetentionChart(d) {
  const buckets = d.buckets ?? [];
  const maxW = 360;
  const bars = buckets.map((b, i) => {
    const meta = bucketMeta(i);
    const pct = b.rate ?? 0;
    const drop = b.dropFromPrev;
    const dropTxt = drop != null && drop > 0 ? `−${(drop * 100).toFixed(1)}pt` : "";
    return el("div", {
      style: "display: grid; grid-template-columns: 96px 1fr 80px 56px; gap: 12px; align-items: center; padding: 6px 0;"
    }, [
      el("div", {}, [
        el("div", { style: "font-size: var(--text-xs); color: var(--text-muted); font-family: var(--font-mono);" }, meta.label),
        el("div", { style: "font-size: var(--text-xs); color: var(--text-secondary);" }, meta.layerLabel)
      ]),
      el("div", { style: `background: var(--bg-sunken); height: 8px; border-radius: 4px; overflow: hidden;` }, [
        el("div", { style: `height: 100%; background: ${completionColor(pct * 100)}; width: ${(pct * 100).toFixed(1)}%;` })
      ]),
      el("span", { style: "font-family: var(--font-mono); font-size: var(--text-sm); text-align: right; color: var(--text-primary);" }, `${(pct * 100).toFixed(1)}%`),
      el("span", { style: "font-family: var(--font-mono); font-size: var(--text-xs); color: var(--state-failed); text-align: right;" }, dropTxt)
    ]);
  });
  return el("section", { class: "card" }, [
    el("header", { class: "card__head" }, [
      el("h3", { class: "card__title" }, "留存曲线（6 桶）"),
      el("span", { class: "card__sub" }, "WeChat API 只给 5 分位 → 起始 100% + 20/40/60/80/100%")
    ]),
    el("div", { style: "padding: 0 var(--space-4) var(--space-4);" }, bars)
  ]);
}

function buildVdAttribution(d) {
  const buckets = (d.buckets ?? []).filter((b) => b.attributedLayer && b.dropFromPrev);
  if (!buckets.length) return el("div");
  return el("section", { class: "card" }, [
    el("header", { class: "card__head" }, [
      el("h3", { class: "card__title" }, "掉落归因")
    ]),
    el("ul", { style: "padding: 0 var(--space-4) var(--space-4); margin: 0; list-style: none;" },
      buckets.map((b) => el("li", {
        style: "display: grid; grid-template-columns: 120px 1fr auto; gap: 12px; padding: 6px 0; border-bottom: 1px solid var(--border-subtle); font-size: var(--text-sm);"
      }, [
        el("span", { style: "font-family: var(--font-mono); color: var(--text-muted);" }, `${bucketMeta(b.index).label}`),
        el("span", { style: "color: var(--text-primary);" }, `归因 → ${layerLabelZh(b.attributedLayer)}`),
        el("span", { style: "font-family: var(--font-mono); color: var(--state-failed);" }, `−${((b.dropFromPrev ?? 0) * 100).toFixed(1)}pt`)
      ]))
    )
  ]);
}

function layerLabelZh(l) {
  return { hook: "Hook (Scene 1)", scene_bridge: "场景衔接 (S1→S2)", midroll: "中段 (Scene 3)", payoff: "高潮 (Scene 4)", cta: "结尾 CTA" }[l] ?? l;
}

function buildVdRootCauses(d) {
  // 字段名修正：根因对象的真实 schema 是 {severity, layer, evidence, action}
  // （见 src/lib/analytics/types.ts:47-52）。旧版读 rc.reason/description/suggestion
  // 永远是 undefined，整张卡只剩一个 "—"。
  return el("section", { class: "card" }, [
    el("header", { class: "card__head" }, [
      el("h3", { class: "card__title" }, "根因诊断"),
      el("span", { class: "card__sub" }, `${d.rootCauses.length} 条`)
    ]),
    el("ul", { style: "padding: 0 var(--space-4) var(--space-4); margin: 0; list-style: none; display: flex; flex-direction: column; gap: var(--space-2);" },
      d.rootCauses.map((rc) => el("li", {
        style: `padding: 10px 12px; background: var(--bg-sunken); border-radius: var(--radius-sm); border-left: 3px solid ${severityColor(rc.severity)};`
      }, [
        el("div", { style: "display: flex; justify-content: space-between; margin-bottom: 4px;" }, [
          el("span", { style: "font-weight: 600; font-size: var(--text-sm);" }, layerLabelZh(rc.layer)),
          el("span", { style: `font-family: var(--font-mono); font-size: var(--text-xs); color: ${severityColor(rc.severity)};` }, severityLabelZh(rc.severity))
        ]),
        // 证据：量化描述（如 "桶 1（19s）留存从 1.00 降到 0.00，单桶流失 100%"）
        rc.evidence ? el("div", {
          style: "font-size: var(--text-sm); color: var(--text-secondary); line-height: var(--leading-normal); margin-bottom: 6px;"
        }, rc.evidence) : null,
        // 行动建议：该如何改（如 "第一桶流失 100%：改写 Scene 1 首句为..."）
        rc.action ? el("div", {
          style: "font-size: var(--text-xs); color: var(--accent-warm); line-height: var(--leading-normal); padding: 6px 8px; background: var(--accent-warm-bg); border-radius: var(--radius-xs);"
        }, `💡 ${rc.action}`) : null
      ].filter(Boolean)))
    )
  ]);
}

function severityColor(s) {
  // 类型 `Severity = "critical" | "high" | "medium" | "low"` — 旧映射用的
  // major/minor 名字，两侧从来没对上，每条根因都显示成灰色 text-muted。
  return {
    critical: "var(--state-failed)",
    high:     "var(--accent-warm)",
    medium:   "var(--accent-cool)",
    low:      "var(--text-muted)"
  }[s] ?? "var(--text-muted)";
}

function severityLabelZh(s) {
  return { critical: "严重", high: "高", medium: "中", low: "低" }[s] ?? s;
}

function buildVdSceneAlignment(d) {
  // 字段名修正：sceneAlignment[] 的真实 schema 包含 voiceoverPreview（旁白
  // 前 40 字）、retentionStart/retentionEnd（0..1 rate）、drop（= start-end）。
  // 旧版读 sa.planText/sa.text，永远 undefined。
  return el("section", { class: "card" }, [
    el("header", { class: "card__head" }, [
      el("h3", { class: "card__title" }, "场景对齐"),
      el("span", { class: "card__sub" }, `plan ↔ 实际 · 每场景留存`)
    ]),
    el("ul", {
      style: "padding: 0 var(--space-4) var(--space-4); margin: 0; list-style: none; display: flex; flex-direction: column; gap: var(--space-2);"
    }, (d.sceneAlignment ?? []).map((sa) => {
      const start = (sa.retentionStart ?? 0) * 100;
      const end = (sa.retentionEnd ?? 0) * 100;
      const drop = (sa.drop ?? 0) * 100;
      const dropColor = drop > 20 ? "var(--state-failed)"
                      : drop > 10 ? "var(--accent-warm)"
                      : "var(--text-muted)";
      return el("li", {
        style: "padding: 10px 12px; background: var(--bg-sunken); border-radius: var(--radius-sm); border-left: 3px solid var(--border-subtle); display: grid; grid-template-columns: 80px 1fr auto; gap: 12px; align-items: start;"
      }, [
        el("div", { style: "font-family: var(--font-mono); font-size: var(--text-xs); color: var(--text-muted);" }, [
          el("div", {}, `Scene ${(sa.sceneIdx ?? 0) + 1}`),
          el("div", { style: "color: var(--text-dim); margin-top: 2px;" }, `${(sa.startSec ?? 0).toFixed(0)}–${(sa.endSec ?? 0).toFixed(0)}s`)
        ]),
        el("div", {}, [
          el("div", {
            style: "font-size: var(--text-sm); color: var(--text-primary); line-height: var(--leading-normal);"
          }, sa.voiceoverPreview?.trim() || "—"),
          el("div", {
            style: "font-family: var(--font-mono); font-size: var(--text-xs); color: var(--text-muted); margin-top: 4px;"
          }, `留存 ${start.toFixed(1)}% → ${end.toFixed(1)}%`)
        ]),
        el("div", {
          style: `font-family: var(--font-mono); font-size: var(--text-sm); color: ${dropColor}; text-align: right; white-space: nowrap;`
        }, drop > 0 ? `−${drop.toFixed(1)}pt` : "0pt")
      ]);
    }))
  ]);
}

function buildVdBenchmark(d) {
  // 字段名修正：BenchmarkDelta = {completionRateDelta, firstDropDelta, shareRateDelta}。
  // 三个都是 "percentage-point diff vs 样本基准" —— 正数 = 好过基准。
  // 旧版读 medianCompletion/medianSkip/sampleSize，完全没这些字段，整块直接空。
  const b = d.benchmark ?? {};
  const fmtDelta = (v, better) => {
    if (v == null) return { text: "—", color: "var(--text-muted)" };
    const sign = v >= 0 ? "+" : "";
    const isGood = better === "higher" ? v >= 0 : v <= 0;
    return {
      text: `${sign}${v.toFixed(1)}pt`,
      color: isGood ? "var(--status-ok)" : "var(--state-failed)"
    };
  };
  const rows = [
    { label: "完播率 vs 基准", hint: "越高越好", delta: fmtDelta(b.completionRateDelta, "higher") },
    { label: "首跳点 vs 基准", hint: "越低越好（越晚开始掉）", delta: fmtDelta(b.firstDropDelta, "lower") },
    { label: "分享率 vs 基准", hint: "越高越好",  delta: fmtDelta(b.shareRateDelta, "higher") }
  ];
  return el("section", { class: "card" }, [
    el("header", { class: "card__head" }, [
      el("h3", { class: "card__title" }, "基准对比"),
      el("span", { class: "card__sub" }, "与本次样本均值的差异（percentage-point）")
    ]),
    el("dl", {
      style: "display: grid; grid-template-columns: 1fr auto; gap: 8px 16px; padding: 0 var(--space-4) var(--space-4); margin: 0; font-size: var(--text-sm);"
    }, rows.flatMap((r) => [
      el("dt", { style: "color: var(--text-secondary);" }, [
        el("span", {}, r.label),
        el("span", { style: "color: var(--text-dim); font-size: var(--text-xs); margin-left: 6px;" }, `· ${r.hint}`)
      ]),
      el("dd", {
        style: `margin: 0; font-family: var(--font-mono); color: ${r.delta.color}; text-align: right;`
      }, r.delta.text)
    ]))
  ]);
}

function buildVdMeta(d) {
  const rows = [];
  if (d.feedId) rows.push(["feedId", d.feedId]);
  if (d.publishedAt) rows.push(["发布时间", d.publishedAt]);
  if (d.durationSec != null) rows.push(["时长", `${d.durationSec}s`]);
  if (d.planFile) rows.push(["planFile", d.planFile]);
  return el("section", { class: "card", style: "background: var(--bg-sunken);" }, [
    el("header", { class: "card__head" }, [el("h3", { class: "card__title" }, "元数据")]),
    el("dl", {
      style: "display: grid; grid-template-columns: 120px 1fr; gap: 6px 16px; padding: 0 var(--space-4) var(--space-4); margin: 0; font-size: var(--text-xs); font-family: var(--font-mono); word-break: break-all;"
    }, rows.flatMap(([k, v]) => [
      el("dt", { style: "color: var(--text-muted);" }, k),
      el("dd", { style: "margin: 0; color: var(--text-secondary);" }, v)
    ]))
  ]);
}
