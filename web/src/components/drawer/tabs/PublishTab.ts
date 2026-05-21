/**
 * PublishTab — BP-2 半手工 + 一键复制 形态.
 *
 * Authoritative spec: docs/UIUX-SPEC-channel-studio.md §4.5 ("发布"
 * tab) + 产品决定 ② ("放弃 Playwright auto-upload，转向半手工 + 一键复制").
 *
 * Layout:
 *   1. status banner — reflects entry.status text
 *   2. 5 copyable fields (title, summary, hashtags, cover path, video path)
 *   3. 6-item checklist (persisted to localStorage, scoped to entry.id)
 *   4. footer: ✅ 标记已发布 (requires all checks) + ⚠️ 标记失败
 *
 * Wiring contract:
 *   - "mark-published" event payload: {feedId}
 *   - "mark-failed" event payload:    {reason}
 *   - The parent owns the actual fetch — this component just gathers
 *     input and emits a typed event.
 *
 * Why we DON'T touch Playwright:
 *   产品决定 ② explicitly rejected the auto-upload path. The component
 *   exists exclusively to make manual publishing faster (copy-paste +
 *   checklist), not to automate it.
 */

import {Component} from "../../../lib/component";
import {escapeAttr, escapeHtml} from "../../../lib/escape";

import type {ClientEntry, ClientEntryStatus} from "../../../types/api";

export interface PublishTabFields {
  /** Title shown in 视频号. Falls back to entry.idea when missing. */
  title: string;
  /** Description / 简介. */
  description: string;
  /** Pre-assembled hashtag string (space-separated, e.g. "#家常菜 #买菜"). */
  hashtags: string;
  /** Absolute (browser-accessible) URL to the cover PNG. */
  coverUrl: string | null;
  /** Absolute URL to the rendered mp4. */
  videoUrl: string | null;
  /** "/files/<bundleDir>" — used for the "打开目录" anchor. */
  bundleDirHref: string | null;
}

export interface PublishTabProps {
  entry: ClientEntry | null;
  fields: PublishTabFields;
  /** Optional error hint pulled from entry.failureReason. */
  errorHint?: string | null;
  /** Published date in ISO when status === published. */
  publishedAt?: string | null;
}

interface ChecklistItem {
  id: string;
  label: string;
}

const CHECKLIST: ReadonlyArray<ChecklistItem> = [
  {id: "scan", label: "已在微信视频号扫码登录"},
  {id: "title", label: "已粘贴标题"},
  {id: "cover", label: "已上传封面"},
  {id: "video", label: "已上传视频"},
  {id: "hashtags", label: "已粘贴 hashtags + 描述"},
  {id: "click", label: "已在微信里点击「发布」"}
];

const STATUS_LABEL: Record<ClientEntryStatus, string> = {
  pending: "排队中（未到发布阶段）",
  generating: "生成中（未到发布阶段）",
  ready: "待审核（未到发布阶段）",
  scheduled: "等待发布",
  publishing: "已开始，等待标记完成",
  published: "已发布",
  failed: "上次发布失败"
};

const LS_PREFIX = "channel-studio:publish-checklist:";

const readChecklistFromLS = (entryId: string): Set<string> => {
  try {
    const raw = globalThis.localStorage?.getItem(LS_PREFIX + entryId);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return new Set();
    return new Set(arr.filter((x): x is string => typeof x === "string"));
  } catch {
    return new Set();
  }
};

const writeChecklistToLS = (entryId: string, checked: Set<string>): void => {
  try {
    globalThis.localStorage?.setItem(
      LS_PREFIX + entryId,
      JSON.stringify(Array.from(checked))
    );
  } catch {
    // localStorage may be unavailable (private mode etc.); silently skip
    // — the in-memory state still works for this session.
  }
};

export class PublishTab extends Component<PublishTabProps> {
  /** Per-instance ephemeral checklist state. Keyed off entry.id via LS. */
  private checked: Set<string> = new Set();

  override render(): void {
    const {entry, fields, errorHint, publishedAt} = this.props;
    // Re-hydrate from localStorage on every render (rebuild handles
    // SSE re-render race — keeping LS as the source of truth means
    // multi-tab editing is safe).
    this.checked = entry ? readChecklistFromLS(entry.id) : new Set();

    const status = entry?.status ?? "pending";

    let statusText = STATUS_LABEL[status] ?? status;
    if (status === "published" && publishedAt) {
      statusText = `已发布于 ${escapeHtml(formatLocal(publishedAt))}`;
    } else if (status === "failed" && errorHint) {
      statusText = `上次发布失败：${errorHint}`;
    }

    const fieldsHtml = this.renderFields(fields);
    const checklistHtml = this.renderChecklist();
    const footerHtml = this.renderFooter(status);

    this.el.innerHTML = `<div class="publish-tab" data-status="${escapeAttr(status)}">
      <header class="publish-tab__status" role="status">${escapeHtml(statusText)}</header>
      <section class="publish-tab__fields" aria-label="一键复制字段">
        ${fieldsHtml}
      </section>
      <section class="publish-tab__checklist" aria-label="手工发布步骤">
        <h3 class="publish-tab__section-title">手工发布步骤</h3>
        <ul class="publish-tab__check-list">${checklistHtml}</ul>
      </section>
      <footer class="publish-tab__footer">${footerHtml}</footer>
    </div>`;

    this.bindFieldCopies();
    this.bindChecklist();
    this.bindFooter();
  }

  private renderFields(fields: PublishTabFields): string {
    type Field = {
      key: string;
      label: string;
      value: string;
      kind: "copy" | "link";
      href?: string | null;
    };
    const items: Field[] = [
      {key: "title", label: "标题", value: fields.title, kind: "copy"},
      {key: "description", label: "摘要", value: fields.description, kind: "copy"},
      {key: "hashtags", label: "Hashtags", value: fields.hashtags, kind: "copy"},
      {
        key: "cover",
        label: "封面文件路径",
        value: fields.coverUrl ?? "（封面尚未生成）",
        kind: "link",
        href: fields.bundleDirHref ?? fields.coverUrl
      },
      {
        key: "video",
        label: "视频文件路径",
        value: fields.videoUrl ?? "（视频尚未生成）",
        kind: "link",
        href: fields.bundleDirHref ?? fields.videoUrl
      }
    ];

    return items
      .map(
        (it) =>
          `<div class="publish-tab__field" data-field="${escapeAttr(it.key)}">
            <div class="publish-tab__field-head">
              <span class="publish-tab__field-label">${escapeHtml(it.label)}</span>
              ${
                it.kind === "copy"
                  ? `<button type="button"
                       class="publish-tab__copy"
                       data-copy-key="${escapeAttr(it.key)}">📋 复制</button>`
                  : it.href
                  ? `<a class="publish-tab__open-dir"
                        href="${escapeAttr(it.href)}"
                        target="_blank"
                        rel="noopener">打开目录</a>`
                  : ""
              }
            </div>
            <pre class="publish-tab__field-value"
                 data-copy-source="${escapeAttr(it.key)}">${escapeHtml(
            it.value
          )}</pre>
          </div>`
      )
      .join("");
  }

  private renderChecklist(): string {
    return CHECKLIST.map(
      (c) =>
        `<li class="publish-tab__check-item">
          <label class="publish-tab__check-label">
            <input type="checkbox"
              data-check-id="${escapeAttr(c.id)}"
              ${this.checked.has(c.id) ? "checked" : ""}>
            <span>${escapeHtml(c.label)}</span>
          </label>
        </li>`
    ).join("");
  }

  private renderFooter(status: ClientEntryStatus): string {
    const allDone = CHECKLIST.every((c) => this.checked.has(c.id));
    const canMark =
      status === "scheduled" ||
      status === "publishing" ||
      status === "failed" ||
      status === "ready";

    if (!canMark) {
      return `<span class="publish-tab__hint">当前状态不允许标记发布结果</span>`;
    }
    return `
      <button type="button"
        class="publish-tab__mark publish-tab__mark--ok"
        data-action="mark-published"
        ${allDone ? "" : "disabled"}>
        ✅ 标记已发布
      </button>
      <button type="button"
        class="publish-tab__mark publish-tab__mark--fail"
        data-action="mark-failed">
        ⚠️ 标记失败
      </button>
    `;
  }

  private bindFieldCopies(): void {
    const buttons = this.el.querySelectorAll<HTMLButtonElement>(
      "[data-copy-key]"
    );
    buttons.forEach((btn) => {
      this.addListener(btn, "click", async () => {
        const key = btn.dataset.copyKey;
        if (!key) return;
        const source = this.el.querySelector<HTMLElement>(
          `[data-copy-source='${cssEscape(key)}']`
        );
        const text = source?.textContent ?? "";
        try {
          await globalThis.navigator?.clipboard?.writeText(text);
          flashLabel(btn, "✅ 已复制");
        } catch {
          flashLabel(btn, "复制失败");
        }
      });
    });
  }

  private bindChecklist(): void {
    const inputs = this.el.querySelectorAll<HTMLInputElement>(
      "[data-check-id]"
    );
    inputs.forEach((input) => {
      this.addListener(input, "change", () => {
        const id = input.dataset.checkId;
        if (!id) return;
        if (input.checked) {
          this.checked.add(id);
        } else {
          this.checked.delete(id);
        }
        const entryId = this.props.entry?.id;
        if (entryId) writeChecklistToLS(entryId, this.checked);
        // Re-evaluate the disabled state of the OK button without a
        // full re-render — render() would reset focus.
        const okBtn = this.el.querySelector<HTMLButtonElement>(
          "[data-action='mark-published']"
        );
        if (okBtn) {
          const allDone = CHECKLIST.every((c) => this.checked.has(c.id));
          okBtn.disabled = !allDone;
        }
      });
    });
  }

  private bindFooter(): void {
    const ok = this.el.querySelector<HTMLButtonElement>(
      "[data-action='mark-published']"
    );
    if (ok) {
      this.addListener(ok, "click", () => {
        if (ok.disabled) return;
        const feedId = globalThis.prompt?.("请录入 WeChat feedId：", "")?.trim();
        if (!feedId) return;
        this.dispatchEvent(
          new CustomEvent("mark-published", {detail: {feedId}})
        );
      });
    }
    const fail = this.el.querySelector<HTMLButtonElement>(
      "[data-action='mark-failed']"
    );
    if (fail) {
      this.addListener(fail, "click", () => {
        const reason = globalThis.prompt?.("失败原因：", "")?.trim();
        if (!reason) return;
        this.dispatchEvent(
          new CustomEvent("mark-failed", {detail: {reason}})
        );
      });
    }
  }
}

// ── helpers ────────────────────────────────────────────────────

const formatLocal = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
};

/**
 * CSS.escape polyfill scoped to keys we generate (alnum, '-', '_').
 * Skips loading a polyfill module — our keys are restricted enough
 * that a simple character allowlist suffices.
 */
const cssEscape = (raw: string): string =>
  raw.replace(/[^a-zA-Z0-9_-]/g, (m) => `\\${m}`);

const flashLabel = (btn: HTMLButtonElement, label: string): void => {
  const original = btn.textContent ?? "";
  btn.textContent = label;
  globalThis.setTimeout?.(() => {
    btn.textContent = original;
  }, 1200);
};
