/**
 * Demo entry — mounts every Day-2 + Day-3 component into a single offline
 * page so designers and reviewers can eyeball every variant without
 * spinning up the real SPA shell.
 *
 * Why vanilla DOM instead of a tiny framework:
 *   The demo page must consume the production component classes directly.
 *   Wrapping them in a framework would obscure the props→DOM contract.
 *   Each section here calls `new Component(host, {...})` exactly the way
 *   the real SPA does, so any regression in props handling shows up here
 *   first.
 *
 * Layout: each section is a `<section class="demo__section">` with a
 * `<h2 class="demo__section-title">` and a grid of tiles. Each tile is
 * an isolated host element, so component listener tracking stays scoped.
 */

import "../styles/reset.css";
import "../styles/tokens.css";
import "../components/badge/Badge.css";
import "../components/domain-pill/DomainPill.css";
import "../components/icon/Icon.css";
import "../components/kbd/Kbd.css";
import "../components/status-dot/StatusDot.css";
import "../components/toast/Toast.css";
import "./components.css";

import {Badge, type BadgeIcon, type BadgeVariant} from "../components/badge/Badge";
import {DomainPill} from "../components/domain-pill/DomainPill";
import {Icon, type IconName, type IconSize} from "../components/icon/Icon";
import {Kbd} from "../components/kbd/Kbd";
import {StatusDot} from "../components/status-dot/StatusDot";
import {toast} from "../components/toast/Toast";
import type {DomainId, StateId} from "../types/index";

const root = document.getElementById("demo-root");
if (!root) {
  throw new Error("[demo] #demo-root missing in components.html");
}

/**
 * Build a labelled section container. Returns the inner grid host the
 * caller appends tiles into.
 */
const section = (title: string, meta: string): HTMLElement => {
  const sec = document.createElement("section");
  sec.className = "demo__section";

  const h = document.createElement("h2");
  h.className = "demo__section-title";
  h.textContent = title;
  sec.appendChild(h);

  const m = document.createElement("p");
  m.className = "demo__section-meta";
  m.textContent = meta;
  sec.appendChild(m);

  const grid = document.createElement("div");
  grid.className = "demo__grid";
  sec.appendChild(grid);

  root!.appendChild(sec);
  return grid;
};

/**
 * Build a tile with a mount slot + caption. Returns the slot element so
 * the caller can `new Component(slot, props)` directly.
 */
const tile = (parent: HTMLElement, caption: string): HTMLElement => {
  const t = document.createElement("div");
  t.className = "demo__tile";

  const mount = document.createElement("div");
  mount.className = "demo__tile-mount";
  t.appendChild(mount);

  const cap = document.createElement("div");
  cap.className = "demo__tile-caption";
  cap.textContent = caption;
  t.appendChild(cap);

  parent.appendChild(t);
  return mount;
};

/* ── 1. Badge ──────────────────────────────────────────────────── */
{
  const grid = section(
    "Badge",
    "4 variants × 4 icons (含 null)。icon 调用 Icon 组件，data-icon 已统一。"
  );
  const variants: BadgeVariant[] = ["danger", "warn", "success", "neutral"];
  const icons: BadgeIcon[] = [null, "dot", "alert", "check"];
  for (const v of variants) {
    for (const ic of icons) {
      const slot = tile(grid, `variant=${v}, icon=${ic ?? "null"}`);
      new Badge(slot, {
        variant: v,
        label: v === "neutral" ? "12" : labelFor(v),
        icon: ic
      });
    }
  }
}

function labelFor(v: BadgeVariant): string {
  if (v === "danger") return "拦截";
  if (v === "warn") return "需复核";
  if (v === "success") return "已通过";
  return "12";
}

/* ── 2. DomainPill ────────────────────────────────────────────── */
{
  const grid = section(
    "DomainPill",
    "5 域 + __all__ × md/sm × showLabel on/off。__all__ 为只读灰底。"
  );
  const domains: DomainId[] = [
    "senior-life",
    "family-cooking",
    "retirement-life",
    "mobile-tutor",
    "anti-scam",
    "__all__"
  ];
  for (const d of domains) {
    for (const size of ["md", "sm"] as const) {
      for (const showLabel of [true, false]) {
        const slot = tile(
          grid,
          `domain=${d}, size=${size}, showLabel=${showLabel}`
        );
        new DomainPill(slot, {domain: d, size, showLabel});
      }
    }
  }
}

/* ── 3. Kbd ───────────────────────────────────────────────────── */
{
  const grid = section(
    "Kbd",
    "单键 / 组合键 / chord。两档尺寸，命令面板用 md，行内 meta 用 sm。"
  );
  const cases: Array<[string[], "sm" | "md", string]> = [
    [["⌘", "K"], "md", "命令面板触发"],
    [["g", "d"], "sm", "vim 风跳转"],
    [["?"], "sm", "快捷键帮助"],
    [["ESC"], "sm", "drawer / toast 关闭"],
    [["Shift", "Enter"], "md", "强制提交"],
    [["⌘", "Shift", "P"], "md", "次级面板"]
  ];
  for (const [keys, size, caption] of cases) {
    const slot = tile(grid, `${caption} · size=${size}`);
    new Kbd(slot, {keys, size});
  }
}

/* ── 4. StatusDot ─────────────────────────────────────────────── */
{
  const grid = section(
    "StatusDot",
    "12 状态 × md/sm × pulse on/off。颜色映射在 CSS 中按 data-state 归类。"
  );
  const states: StateId[] = [
    "pending",
    "queued",
    "running",
    "plan_ready",
    "review_ready",
    "succeeded",
    "failed",
    "cancelled",
    "generating",
    "scheduled",
    "publishing",
    "published"
  ];
  const pulseable: ReadonlySet<StateId> = new Set<StateId>([
    "running",
    "generating",
    "publishing"
  ]);
  for (const s of states) {
    for (const size of ["md", "sm"] as const) {
      const slot = tile(grid, `state=${s}, size=${size}, pulse=${pulseable.has(s)}`);
      new StatusDot(slot, {state: s, size, pulse: pulseable.has(s)});
    }
  }
}

/* ── 5. Toast ─────────────────────────────────────────────────── */
{
  const grid = section(
    "Toast",
    "4 kind × timeout 0/3500 + action 按钮。点击按钮触发，ESC 全部关闭。"
  );
  const kinds = ["info", "ok", "warn", "err"] as const;
  for (const kind of kinds) {
    const slot = tile(grid, `kind=${kind}, timeout=3500`);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "demo__btn";
    btn.textContent = `触发 ${kind}`;
    btn.addEventListener("click", () => {
      toast(`这是一条 ${kind} 通知`, {kind});
    });
    slot.appendChild(btn);
  }

  const persistSlot = tile(grid, "kind=warn, timeout=0 + action");
  const persistBtn = document.createElement("button");
  persistBtn.type = "button";
  persistBtn.className = "demo__btn";
  persistBtn.textContent = "触发常驻 toast";
  persistBtn.addEventListener("click", () => {
    toast("点击右侧按钮关闭", {
      kind: "warn",
      timeout: 0,
      action: {
        label: "我知道了",
        onClick: () => {
          /* no-op — the toast layer dismisses on action click. */
        }
      }
    });
  });
  persistSlot.appendChild(persistBtn);
}

/* ── 6. Icon ──────────────────────────────────────────────────── */
{
  const grid = section(
    "Icon",
    "5 域图标（外链 SVG）+ 9 通用图标（内联 SVG）× 4 尺寸 12/14/16/20。"
  );
  const names: IconName[] = [
    "domain-senior-life",
    "domain-family-cooking",
    "domain-retirement-life",
    "domain-mobile-tutor",
    "domain-anti-scam",
    "dot",
    "alert",
    "check",
    "x",
    "chevron-right",
    "command",
    "shift",
    "enter",
    "esc"
  ];
  for (const n of names) {
    const slot = tile(grid, `name=${n}`);
    const sizes: IconSize[] = [12, 14, 16, 20];
    for (const sz of sizes) {
      const inline = document.createElement("span");
      slot.appendChild(inline);
      new Icon(inline, {name: n, size: sz, ariaLabel: n});
    }
  }
}

// eslint-disable-next-line no-console -- offline demo placeholder banner
console.info("[channel-studio] demo page mounted");
