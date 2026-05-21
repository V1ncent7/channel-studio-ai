/**
 * CommandMenu — ⌘-K command palette (UIUX-SPEC §6 命令面板).
 *
 * 这是 workspace 风格交互的灵魂：单个 ⌘-K 让用户**不用鼠标找菜单**直达
 * 任何东西。键盘流的产品（Linear / Notion / VSCode）都靠它把功能藏起来
 * 而不失可达性。本组件落地它。
 *
 * 5 类命令源（按 group 排列于面板内）：
 *   - 导航      跳到 4 大入口（总览 / 排期 / 分析 / 编辑器）+ 抽屉关闭
 *   - 切换垂类  5 个 domain + __all__；显示当前 active
 *   - 选题/任务 实时搜索 $topics / $entries / $jobs 的 idea / title 字段
 *   - 操作      "审核所有就绪条目"、"重跑所有基础设施失败"等批量动作
 *   - 设置      reset retry budget、open 编辑器等专家操作
 *
 * 交互契约：
 *   - 通过 `hotkey.register("Mod+K", openMenu)` 全局触发（已 allowInInput）
 *   - Esc 关闭；点击外部关闭；选中 Enter 执行；↑↓ 导航
 *   - fuzzy 子字符串匹配（任意位置含输入即命中），按 group 排序
 *   - 最多显示 8 行，可滚动
 *   - 选中项执行后自动关闭面板（除非 action 返回 false 显式 keep-open）
 *
 * 不做的事（明确避免范围蔓延）：
 *   - 不带历史/recent（v1 用 nanostores 持久就够，先观察用法再加）
 *   - 不带语义搜索（无 LLM 模糊匹配，子字符串够用）
 *   - 不带快捷键覆盖配置（hotkey 表是只读单一来源）
 */

import {Component} from "../../lib/component";
import {escapeAttr, escapeHtml} from "../../lib/escape";
import {hotkey} from "../../lib/hotkey";
import {
  $activeDomain,
  $domainCatalog,
  $entries,
  $jobs,
  $topics,
  setActiveDomain
} from "../../store";
import {router} from "../../router";
import type {DomainId} from "../../types/index";
import {toast} from "../toast/Toast";

export type CommandGroup =
  | "navigate"
  | "switch-domain"
  | "search"
  | "action"
  | "settings";

export interface CommandItem {
  /** Stable identifier (used for keying + tests). */
  id: string;
  /** Bucket header in the panel. */
  group: CommandGroup;
  /** Short, action-imperative Chinese label (≤ 24 chars). */
  label: string;
  /** Optional second-line context (domain / status / id tail). */
  hint?: string;
  /** Optional inline keyboard hint, rendered as <kbd>. */
  shortcut?: string;
  /** Returns void to close menu; `false` to keep open. */
  action: () => void | boolean | Promise<void | boolean>;
}

const GROUP_LABEL: Record<CommandGroup, string> = {
  navigate: "导航",
  "switch-domain": "切换垂类",
  search: "选题与任务",
  action: "批量操作",
  settings: "设置"
};

const DOMAIN_LABEL: Record<string, string> = {
  "senior-life": "银龄生活",
  "family-cooking": "家常菜",
  "retirement-life": "退休生活",
  "mobile-tutor": "手机教学",
  "anti-scam": "反诈防骗",
  __all__: "全部垂类"
};

interface CommandMenuState {
  open: boolean;
  query: string;
  selectedIndex: number;
  /** Cached filtered+grouped list flat array — drives ↑↓ + indices. */
  filtered: CommandItem[];
  unsubs: Array<() => void>;
  hotkeyDispose?: () => void;
}

const cmState = new WeakMap<object, CommandMenuState>();

const SEARCH_LIMIT_PER_GROUP = 5;

export class CommandMenu extends Component<Record<string, never>> {
  private state(): CommandMenuState {
    let s = cmState.get(this);
    if (!s) {
      s = {open: false, query: "", selectedIndex: 0, filtered: [], unsubs: []};
      cmState.set(this, s);
    }
    return s;
  }

  constructor(host: HTMLElement) {
    super(host, {} as Record<string, never>);

    // Register ⌘-K globally. allowInInput so the operator can launch the
    // palette from inside the Compose input too — that's the whole point.
    const dispose = hotkey.register(
      "Mod+K",
      (e) => {
        e.preventDefault();
        this.open();
      },
      {allowInInput: true}
    );
    this.state().hotkeyDispose = dispose;

    // Re-render on store changes so the search results stay live while
    // the panel is open (job appears mid-search → immediately listed).
    const s = this.state();
    s.unsubs.push(
      $topics.subscribe(() => this.refreshIfOpen()),
      $entries.subscribe(() => this.refreshIfOpen()),
      $jobs.subscribe(() => this.refreshIfOpen()),
      $domainCatalog.subscribe(() => this.refreshIfOpen()),
      $activeDomain.subscribe(() => this.refreshIfOpen())
    );
  }

  open(): void {
    const s = this.state();
    if (s.open) return;
    s.open = true;
    s.query = "";
    s.selectedIndex = 0;
    this.render();
    // Focus the input on next frame so the <dialog>.showModal() animation
    // doesn't fight the autofocus attribute on Chrome.
    requestAnimationFrame(() => {
      const input = this.el.querySelector<HTMLInputElement>(".command-menu__input");
      input?.focus();
    });
  }

  close(): void {
    const s = this.state();
    if (!s.open) return;
    s.open = false;
    this.render();
  }

  private refreshIfOpen(): void {
    if (this.state().open) this.render();
  }

  /** All command sources concatenated. Cheap to recompute on every render. */
  private collectAll(): CommandItem[] {
    const out: CommandItem[] = [];

    // ─── Navigate ───────────────────────────────────────────────
    out.push(
      {
        id: "nav.kanban",
        group: "navigate",
        label: "跳转 · 总览 Kanban",
        shortcut: "G K",
        action: () => {
          window.location.href = "/app/";
        }
      },
      {
        id: "nav.schedule",
        group: "navigate",
        label: "跳转 · 排期",
        shortcut: "G S",
        action: () => {
          window.location.href = "/app/schedule";
        }
      },
      {
        id: "nav.analytics",
        group: "navigate",
        label: "跳转 · 分析",
        shortcut: "G A",
        action: () => {
          window.location.href = "/app/analytics";
        }
      },
      {
        id: "nav.editor",
        group: "navigate",
        label: "跳转 · 编辑器",
        shortcut: "G E",
        action: () => {
          window.location.href = "/app/editor";
        }
      },
      {
        id: "nav.drawer-close",
        group: "navigate",
        label: "关闭详情抽屉",
        shortcut: "Esc",
        action: () => {
          router.setDrawer(null);
        }
      }
    );

    // ─── Switch domain ──────────────────────────────────────────
    // Always include the 5 known + __all__ even when catalog is empty
    // (boot may not have completed yet). Catalog provides authoritative
    // labels; falls back to the static DOMAIN_LABEL map.
    const activeDomain = $activeDomain.get();
    const catalog = $domainCatalog.get();
    const KNOWN_DOMAIN_IDS = [
      "__all__",
      "senior-life",
      "family-cooking",
      "retirement-life",
      "mobile-tutor",
      "anti-scam"
    ] as const;
    // Dedupe with catalog keys (in case a new domain shows up).
    const domainIds: string[] = [
      ...new Set([...KNOWN_DOMAIN_IDS, ...Object.keys(catalog)])
    ];
    for (const id of domainIds) {
      const label = catalog[id]?.label ?? DOMAIN_LABEL[id] ?? id;
      out.push({
        id: `domain.${id}`,
        group: "switch-domain",
        label: `切换到 ${label}`,
        hint: id === activeDomain ? "当前" : undefined,
        action: () => {
          if (id === activeDomain) return false; // no-op + keep open
          setActiveDomain(id as DomainId);
          toast(`已切换到 ${label}`, {kind: "info"});
        }
      });
    }

    // ─── Search (topics / entries / jobs) ───────────────────────
    // Only show search results when the user types something — empty query
    // keeps the panel "command-first" rather than dumping a 500-item list.
    const query = this.state().query.trim().toLowerCase();
    if (query.length > 0) {
      const topics = Object.values($topics.get());
      const entries = Object.values($entries.get());
      const jobs = Object.values($jobs.get());

      // Topics — ClientTopic.title is the idea string.
      let n = 0;
      for (const t of topics) {
        if (n >= SEARCH_LIMIT_PER_GROUP) break;
        const titleText = t.title ?? "";
        if (!titleText.toLowerCase().includes(query)) continue;
        out.push({
          id: `topic.${t.id}`,
          group: "search",
          label: `[选题] ${titleText || "(无标题)"}`,
          hint: t.id.slice(-12),
          action: () => {
            // Topic activation today: deep-link back to legacy / so the
            // operator can promote-to-job (BP-7 bridge). When SplitDrawer
            // gains a "promote" action this can become inline.
            window.location.href = `/?topic=${encodeURIComponent(t.id)}`;
          }
        });
        n++;
      }

      // Entries — `idea` lives in metadata.title for new wires; legacy
      // rows have it on metadata.idea. Both are `unknown` so we narrow.
      n = 0;
      for (const e of entries) {
        if (n >= SEARCH_LIMIT_PER_GROUP) break;
        const meta = (e.metadata ?? {}) as Record<string, unknown>;
        const rawTitle =
          (typeof meta.title === "string" && meta.title) ||
          (typeof meta.idea === "string" && meta.idea) ||
          "";
        if (!rawTitle.toLowerCase().includes(query)) continue;
        out.push({
          id: `entry.${e.id}`,
          group: "search",
          label: `[条目] ${rawTitle || e.id.slice(-12)}`,
          hint: `${e.status} · ${e.id.slice(-12)}`,
          action: () => {
            router.setDrawer({entryId: e.id, tab: "overview"});
          }
        });
        n++;
      }

      // Jobs (limit further; jobs are usually transient). request.topic
      // / request.idea fields are loosely typed unknown — narrow.
      n = 0;
      for (const j of jobs) {
        if (n >= SEARCH_LIMIT_PER_GROUP) break;
        const req = (j.request ?? {}) as Record<string, unknown>;
        const ideaText =
          (typeof req.idea === "string" && req.idea) ||
          (typeof req.topic === "string" && req.topic) ||
          "";
        if (!ideaText.toLowerCase().includes(query)) continue;
        out.push({
          id: `job.${j.id}`,
          group: "search",
          label: `[任务] ${ideaText || j.id.slice(-12)}`,
          hint: `${j.status} · ${j.id.slice(-12)}`,
          action: () => {
            router.setDrawer({entryId: j.id, tab: "overview"});
          }
        });
        n++;
      }
    }

    // ─── Batch actions ──────────────────────────────────────────
    // Counts come from current store snapshot so user sees impact size
    // before pressing Enter.
    const allEntries = Object.values($entries.get());
    const readyCount = allEntries.filter((e) => e.status === "ready").length;
    const failedCount = allEntries.filter((e) => e.status === "failed").length;
    if (readyCount > 0) {
      out.push({
        id: "action.approve-all-ready",
        group: "action",
        label: `批量审核：自动通过所有就绪条目 (${readyCount})`,
        action: async () => {
          // Defensive: confirm so we don't auto-approve a domain's worth
          // of failed compliance accidentally.
          if (
            !window.confirm(
              `将自动通过 ${readyCount} 条就绪条目，进入排期。继续？`
            )
          ) {
            return false;
          }
          const ready = allEntries.filter((e) => e.status === "ready");
          let approved = 0;
          for (const e of ready) {
            try {
              await fetch(`/api/schedule/${encodeURIComponent(e.id)}/approve`, {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({wechatTitle: undefined})
              });
              approved++;
            } catch {
              /* swallow — toast at end */
            }
          }
          toast(`已批量审核 ${approved}/${readyCount} 条`, {kind: "ok"});
        }
      });
    }
    if (failedCount > 0) {
      out.push({
        id: "action.revive-all-failed",
        group: "action",
        label: `批量复活：重置所有失败条目的 retry 计数 (${failedCount})`,
        action: async () => {
          if (
            !window.confirm(
              `将复活 ${failedCount} 条失败条目（retry 重置为 0）。继续？`
            )
          ) {
            return false;
          }
          const failed = allEntries.filter((e) => e.status === "failed");
          let revived = 0;
          for (const e of failed) {
            try {
              await fetch(`/api/schedule/${encodeURIComponent(e.id)}/revive`, {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: "{}"
              });
              revived++;
            } catch {
              /* ignore */
            }
          }
          toast(`已复活 ${revived}/${failedCount} 条`, {kind: "ok"});
        }
      });
    }

    // ─── Settings ──────────────────────────────────────────────
    out.push({
      id: "settings.help",
      group: "settings",
      label: "快捷键帮助",
      shortcut: "?",
      action: () => {
        toast(
          "⌘K 命令面板 · ⌘Enter 提交 · J/K 列内导航 · A 通过 · R 驳回 · Esc 关闭",
          {kind: "info", timeout: 6000}
        );
      }
    });

    return out;
  }

  /** Subsequence-tolerant filter — "fcgp" matches "family-cooking". */
  private filterItems(all: CommandItem[], query: string): CommandItem[] {
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter((cmd) => {
      const haystack = (cmd.label + " " + (cmd.hint ?? "")).toLowerCase();
      // First try substring (cheap, covers 90% cases)
      if (haystack.includes(q)) return true;
      // Then subsequence (so "k审" matches "Kanban 审核")
      let qi = 0;
      for (let i = 0; i < haystack.length && qi < q.length; i++) {
        if (haystack[i] === q[qi]) qi++;
      }
      return qi === q.length;
    });
  }

  render(): void {
    const s = this.state();
    if (!s.open) {
      // Detach DOM when closed so it doesn't intercept hovers / clicks.
      this.el.innerHTML = "";
      return;
    }

    // Compute filtered list once per render to drive both indices + DOM.
    const all = this.collectAll();
    s.filtered = this.filterItems(all, s.query);
    // Clamp selection to remain in bounds after filter changes.
    if (s.selectedIndex >= s.filtered.length) {
      s.selectedIndex = Math.max(0, s.filtered.length - 1);
    }

    // Group items in display order — preserve group sequence.
    const groupOrder: CommandGroup[] = [
      "navigate",
      "switch-domain",
      "search",
      "action",
      "settings"
    ];
    const byGroup = new Map<CommandGroup, CommandItem[]>();
    for (const g of groupOrder) byGroup.set(g, []);
    for (const cmd of s.filtered) {
      byGroup.get(cmd.group)?.push(cmd);
    }

    // Build a flat index so up/down nav can map physical row to data index.
    let flatIdx = 0;
    const rowHtml: string[] = [];
    for (const g of groupOrder) {
      const items = byGroup.get(g)!;
      if (items.length === 0) continue;
      rowHtml.push(
        `<div class="command-menu__group-label">${escapeHtml(GROUP_LABEL[g])}</div>`
      );
      for (const cmd of items) {
        const selected = flatIdx === s.selectedIndex;
        rowHtml.push(
          `<button type="button"
            class="command-menu__row"
            role="option"
            data-cmd-id="${escapeAttr(cmd.id)}"
            data-cmd-idx="${flatIdx}"
            data-selected="${selected ? "true" : "false"}"
            aria-selected="${selected ? "true" : "false"}"
            id="${escapeAttr(`cm-row-${flatIdx}`)}"
          >
            <span class="command-menu__row-label">${escapeHtml(cmd.label)}</span>
            ${cmd.hint ? `<span class="command-menu__row-hint">${escapeHtml(cmd.hint)}</span>` : ""}
            ${cmd.shortcut ? `<kbd class="command-menu__row-kbd">${escapeHtml(cmd.shortcut)}</kbd>` : ""}
          </button>`
        );
        flatIdx++;
      }
    }

    const empty =
      s.filtered.length === 0
        ? `<div class="command-menu__empty">没有匹配的命令</div>`
        : "";

    const activeId =
      s.filtered[s.selectedIndex] && `cm-row-${s.selectedIndex}`;

    this.el.innerHTML = `<div class="command-menu__overlay" role="presentation">
      <div
        class="command-menu__panel"
        role="dialog"
        aria-modal="true"
        aria-label="命令面板"
      >
        <input
          class="command-menu__input"
          type="text"
          autocomplete="off"
          spellcheck="false"
          aria-label="搜索命令或选题"
          aria-controls="cm-list"
          aria-activedescendant="${escapeAttr(activeId ?? "")}"
          placeholder="搜索命令、垂类、选题…"
          value="${escapeAttr(s.query)}"
        />
        <div
          class="command-menu__list"
          id="cm-list"
          role="listbox"
        >${rowHtml.join("")}${empty}</div>
        <footer class="command-menu__foot">
          <span><kbd>↑↓</kbd> 选择</span>
          <span><kbd>↵</kbd> 执行</span>
          <span><kbd>Esc</kbd> 关闭</span>
        </footer>
      </div>
    </div>`;

    // ─── Event wiring ──────────────────────────────────────────
    const overlay = this.el.querySelector<HTMLElement>(".command-menu__overlay");
    const input = this.el.querySelector<HTMLInputElement>(".command-menu__input");
    if (overlay) {
      this.addListener(overlay, "click", (ev) => {
        if (ev.target === overlay) this.close();
      });
    }
    if (input) {
      this.addListener(input, "input", () => {
        s.query = input.value;
        s.selectedIndex = 0;
        this.render();
      });
      this.addListener(input, "keydown", (ev) => {
        const e = ev as KeyboardEvent;
        switch (e.key) {
          case "Escape":
            e.preventDefault();
            this.close();
            return;
          case "ArrowDown":
            e.preventDefault();
            if (s.filtered.length === 0) return;
            s.selectedIndex = (s.selectedIndex + 1) % s.filtered.length;
            this.render();
            this.scrollSelectedIntoView();
            return;
          case "ArrowUp":
            e.preventDefault();
            if (s.filtered.length === 0) return;
            s.selectedIndex =
              (s.selectedIndex - 1 + s.filtered.length) % s.filtered.length;
            this.render();
            this.scrollSelectedIntoView();
            return;
          case "Enter":
            e.preventDefault();
            void this.executeSelected();
            return;
          default:
            return;
        }
      });
    }
    // Row clicks (delegated)
    const list = this.el.querySelector<HTMLElement>(".command-menu__list");
    if (list) {
      this.addListener(list, "click", (ev) => {
        const row = (ev.target as HTMLElement | null)?.closest<HTMLElement>(
          "[data-cmd-idx]"
        );
        if (!row) return;
        const idx = Number(row.dataset.cmdIdx);
        if (!Number.isInteger(idx)) return;
        s.selectedIndex = idx;
        void this.executeSelected();
      });
    }
  }

  private scrollSelectedIntoView(): void {
    const row = this.el.querySelector<HTMLElement>(
      `[data-cmd-idx="${this.state().selectedIndex}"]`
    );
    row?.scrollIntoView({block: "nearest"});
  }

  private async executeSelected(): Promise<void> {
    const s = this.state();
    const cmd = s.filtered[s.selectedIndex];
    if (!cmd) return;
    try {
      const result = cmd.action();
      // Sync-fast path: if the action returned a non-promise we can close
      // immediately, keeping the click → close transition observable
      // within the same tick (tests + UX both rely on it).
      if (result && typeof (result as Promise<unknown>).then === "function") {
        const awaited = await result;
        if (awaited !== false) this.close();
      } else if (result !== false) {
        this.close();
      }
    } catch (err) {
      toast(
        `操作失败：${err instanceof Error ? err.message : String(err)}`,
        {kind: "err"}
      );
    }
  }

  override destroy(): void {
    const s = this.state();
    s.hotkeyDispose?.();
    s.hotkeyDispose = undefined;
    for (const u of s.unsubs) u();
    s.unsubs = [];
    super.destroy();
  }
}

/** Mount helper — same idiom as the rest of the SPA. */
export const mountCommandMenu = (host: HTMLElement): CommandMenu =>
  new CommandMenu(host);
