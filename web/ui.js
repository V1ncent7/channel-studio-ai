// ═══════════════════════════════════════════════════════════════
// 银龄视频 · UI 工具层
// ───────────────────────────────────────────────────────────────
// 零框架、零依赖的工具 helper。所有后续页面（index / schedule /
// editor / analytics / publish）都共享这一层，避免各自搓一套。
//
// 导出：
//   toast(msg, opts?)               → 显示一条 toast，自动排队
//   confirmDialog({title, body})    → Promise<boolean>
//   onEsc(fn)                       → 注册 Esc 全局处理，返回 cleanup
//   hotkey(combo, fn)               → 注册快捷键（支持 "mod+k", "j", "g s"）
//   statusText(status)              → 6 个调度状态的中文名
//   tierText(tier)                  → S/A/B 的中文名
//   fmtRelTime(iso)                 → "3 分钟前" / "昨天 14:22"
//   fmtAbsTime(iso)                 → "04-18 14:22"
//   fmtNumber(n)                    → "1.2k" / "3.4 万"
//   fmtPct(n, digits?)              → "83.4%"
//   apiJson(url, init?)             → fetch + json + err 包装
//   debounce(fn, ms)
//   escapeHtml(str)
//   el(tag, attrs?, children?)      → DOM helper
// ═══════════════════════════════════════════════════════════════

// ── toast ───────────────────────────────────────────────────

let toastStackEl = null;

function ensureToastStack() {
  if (toastStackEl) return toastStackEl;
  toastStackEl = document.createElement("div");
  toastStackEl.className = "toast-stack";
  document.body.appendChild(toastStackEl);
  return toastStackEl;
}

/**
 * 显示一条 toast。
 * @param {string} msg
 * @param {{ kind?: "ok"|"warn"|"err"|"info", timeout?: number }} [opts]
 */
export function toast(msg, opts = {}) {
  const { kind = "info", timeout = 3200 } = opts;
  const stack = ensureToastStack();
  const node = document.createElement("div");
  node.className = "toast";
  node.dataset.kind = kind;
  node.textContent = msg;
  stack.appendChild(node);

  const dismiss = () => {
    node.classList.add("toast--leaving");
    setTimeout(() => node.remove(), 180);
  };

  if (timeout > 0) setTimeout(dismiss, timeout);
  node.addEventListener("click", dismiss);

  return dismiss;
}

// ── confirmDialog ───────────────────────────────────────────

/**
 * 弹出确认对话框，返回 Promise<boolean>。
 * 用原生 <dialog> —— 配合 layout.css 的 .drawer 可共享样式。
 */
export function confirmDialog({ title, body, okText = "确认", cancelText = "取消", danger = false } = {}) {
  return new Promise((resolve) => {
    const dlg = document.createElement("dialog");
    dlg.className = "drawer";
    dlg.style.width = "min(420px, 92vw)";
    dlg.style.height = "auto";
    dlg.style.maxHeight = "60vh";
    dlg.style.borderRadius = "var(--radius-md)";
    dlg.style.top = "50%";
    dlg.style.right = "50%";
    dlg.style.transform = "translate(50%, -50%)";
    dlg.style.borderLeft = "1px solid var(--border-subtle)";
    dlg.innerHTML = `
      <div class="drawer__inner">
        <div class="drawer__head"><h3></h3></div>
        <div class="drawer__body"><p style="margin:0;color:var(--text-secondary);line-height:var(--leading-relaxed);"></p></div>
        <div class="drawer__foot">
          <button class="btn btn--ghost" data-act="cancel"></button>
          <button class="btn ${danger ? "btn--danger" : "btn--primary"}" data-act="ok"></button>
        </div>
      </div>`;
    dlg.querySelector("h3").textContent = title ?? "确认操作";
    dlg.querySelector("p").textContent = body ?? "";
    dlg.querySelector('[data-act="cancel"]').textContent = cancelText;
    dlg.querySelector('[data-act="ok"]').textContent = okText;

    const done = (result) => {
      dlg.close();
      dlg.remove();
      resolve(result);
    };

    dlg.addEventListener("click", (ev) => {
      const act = ev.target.closest?.("[data-act]")?.dataset.act;
      if (act === "ok") done(true);
      if (act === "cancel") done(false);
    });
    dlg.addEventListener("cancel", (ev) => { ev.preventDefault(); done(false); });

    document.body.appendChild(dlg);
    dlg.showModal();
  });
}

// ── Esc handler ─────────────────────────────────────────────

/**
 * 注册一次性 Esc 处理。返回 cleanup 函数。
 * 多个 onEsc 会按 LIFO 触发（最后注册的先响应）。
 */
const escStack = [];
window.addEventListener("keydown", (ev) => {
  if (ev.key !== "Escape") return;
  const fn = escStack[escStack.length - 1];
  if (fn) fn(ev);
});

export function onEsc(fn) {
  escStack.push(fn);
  return () => {
    const idx = escStack.indexOf(fn);
    if (idx >= 0) escStack.splice(idx, 1);
  };
}

// ── hotkey ──────────────────────────────────────────────────

/**
 * 注册全局快捷键。支持：
 *   hotkey("mod+k", fn)    → Cmd/Ctrl + K
 *   hotkey("n", fn)        → 单键 n
 *   hotkey("g s", fn)      → 先 g 后 s 的双键组合
 * 返回 cleanup 函数。
 * 焦点在 input/textarea 时单键不触发（避免影响输入）。
 */
export function hotkey(combo, fn) {
  const tokens = combo.trim().toLowerCase().split(/\s+/);
  const isSequence = tokens.length > 1;
  let seqIdx = 0;
  let seqTimer = null;

  const matchSingle = (ev, token) => {
    const parts = token.split("+");
    const key = parts[parts.length - 1];
    const wantMod = parts.includes("mod");
    const wantShift = parts.includes("shift");
    const wantAlt = parts.includes("alt");
    const modPressed = ev.metaKey || ev.ctrlKey;
    if (wantMod !== modPressed) return false;
    if (wantShift !== ev.shiftKey) return false;
    if (wantAlt !== ev.altKey) return false;
    return ev.key.toLowerCase() === key;
  };

  const isEditable = (target) => {
    const tag = target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (target?.isContentEditable) return true;
    return false;
  };

  const onKey = (ev) => {
    const single = tokens[seqIdx];
    // 单键组合（无修饰）在可编辑元素内不响应
    if (isEditable(ev.target) && !single.includes("+")) return;
    if (!matchSingle(ev, single)) {
      if (isSequence) { seqIdx = 0; clearTimeout(seqTimer); }
      return;
    }
    if (!isSequence || seqIdx === tokens.length - 1) {
      ev.preventDefault();
      fn(ev);
      seqIdx = 0;
      clearTimeout(seqTimer);
    } else {
      seqIdx++;
      clearTimeout(seqTimer);
      seqTimer = setTimeout(() => { seqIdx = 0; }, 900);
    }
  };

  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}

// ── 状态 / tier 文案 ───────────────────────────────────────

const STATUS_ZH = {
  pending: "排队中",
  generating: "生成中",
  ready: "待审核",
  scheduled: "已排期",
  publishing: "发布中",
  published: "已发布",
  failed: "异常"
};

export function statusText(status) {
  return STATUS_ZH[status] ?? status ?? "—";
}

const TIER_ZH = { s: "S · 优先", a: "A · 标准", b: "B · 辅助" };

export function tierText(tier) {
  if (!tier) return "";
  return TIER_ZH[tier.toLowerCase()] ?? tier;
}

// ── 时间 / 数字格式化 ──────────────────────────────────────

export function fmtRelTime(input) {
  if (!input) return "—";
  const t = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(t.getTime())) return "—";
  const diff = t.getTime() - Date.now();
  const absS = Math.round(Math.abs(diff) / 1000);
  const sign = diff >= 0 ? "后" : "前";
  if (absS < 60) return diff >= 0 ? "即将" : "刚刚";
  const absM = Math.round(absS / 60);
  if (absM < 60) return `${absM} 分钟${sign}`;
  const absH = Math.round(absM / 60);
  if (absH < 24) return `${absH} 小时${sign}`;
  const absD = Math.round(absH / 24);
  if (absD < 7) return `${absD} 天${sign}`;
  return fmtAbsTime(t);
}

export function fmtAbsTime(input) {
  if (!input) return "—";
  const t = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(t.getTime())) return "—";
  const mm = String(t.getMonth() + 1).padStart(2, "0");
  const dd = String(t.getDate()).padStart(2, "0");
  const hh = String(t.getHours()).padStart(2, "0");
  const mi = String(t.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${mi}`;
}

export function fmtNumber(n) {
  if (n == null || Number.isNaN(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 100_000_000) return (n / 100_000_000).toFixed(1) + " 亿";
  if (abs >= 10_000) return (n / 10_000).toFixed(1) + " 万";
  if (abs >= 1000) return (n / 1000).toFixed(1) + "k";
  return String(n);
}

export function fmtPct(n, digits = 1) {
  if (n == null || Number.isNaN(n)) return "—";
  return `${(n * 100).toFixed(digits)}%`;
}

// ── fetch 包装 ──────────────────────────────────────────────

/**
 * JSON fetch helper。
 * 非 2xx 会抛 Error（带 status + 响应体）。
 */
export async function apiJson(url, init = {}) {
  const headers = { "Content-Type": "application/json", ...(init.headers ?? {}) };
  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  const body = text ? safeJson(text) : null;
  if (!res.ok) {
    const msg = body?.error ?? body?.message ?? text ?? res.statusText;
    const err = new Error(`${res.status} ${msg}`);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body;
}

function safeJson(text) {
  try { return JSON.parse(text); } catch { return text; }
}

// ── misc ────────────────────────────────────────────────────

export function debounce(fn, ms = 200) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export function escapeHtml(str) {
  if (str == null) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * 简单 DOM builder。
 * el("div", {class: "x"}, [el("span", {}, "hi")])
 */
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "dataset") Object.assign(node.dataset, v);
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "html") node.innerHTML = v;
    else node.setAttribute(k, v);
  }
  const kids = Array.isArray(children) ? children : [children];
  for (const c of kids) {
    if (c == null || c === false) continue;
    if (c instanceof Node) node.appendChild(c);
    else node.appendChild(document.createTextNode(String(c)));
  }
  return node;
}
