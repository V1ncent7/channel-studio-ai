/**
 * Strategy Editor
 * Loads /api/strategy, renders editable fields per tab, and PATCHes changes back.
 */

/** @type {{ defaults: any, overrides: any } | null} */
let strategyData = null;

/** @type {Record<string, string>} live field values keyed by "section.field" */
const edits = {};

/** Whether the user has made unsaved changes */
let dirty = false;

const contentArea = document.getElementById("content-area");
const saveBtn = document.getElementById("save-btn");
const statusMsg = document.getElementById("status-msg");

// ── Tab routing ──────────────────────────────────────────────────────────────

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const paneId = btn.dataset.pane;
    document.querySelectorAll(".pane").forEach((p) => p.classList.remove("active"));
    const pane = document.getElementById(`pane-${paneId}`);
    if (pane) pane.classList.add("active");
  });
});

// ── Load ─────────────────────────────────────────────────────────────────────

async function load() {
  try {
    const res = await fetch("/api/strategy");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    strategyData = await res.json();
    render();
  } catch (err) {
    // R5 (Stage 5.6 Code Review CR-S3): use textContent not innerHTML so a
    // server-side error containing HTML (5xx body, malformed JSON, …) can't
    // inject into the DOM. UIUX-SPEC §8.1 keeps editor.js "as-is" but this
    // is a real XSS bug we won't carry into v2.
    const p = document.createElement("p");
    p.style.cssText = "color:#c0392b;padding:40px";
    p.textContent = `加载失败：${err instanceof Error ? err.message : String(err)}`;
    contentArea.replaceChildren(p);
  }
}

// ── Render ───────────────────────────────────────────────────────────────────

function render() {
  if (!strategyData) return;
  const { defaults, overrides } = strategyData;

  contentArea.innerHTML = "";

  // System prompt pane
  contentArea.appendChild(buildSystemPromptPane(defaults.systemPrompt, overrides.systemPrompt));

  // Visual style panes
  for (const [styleId, defaultStyle] of Object.entries(defaults.visualStyles)) {
    const overrideStyle = overrides.visualStyles?.[styleId] ?? {};
    contentArea.appendChild(buildStylePane(styleId, defaultStyle, overrideStyle));
  }

  saveBtn.disabled = false;
}

function buildSystemPromptPane(defaultVal, overrideVal) {
  const pane = document.createElement("div");
  pane.className = "pane active";
  pane.id = "pane-system-prompt";

  const hasOverride = overrideVal != null && overrideVal !== "";
  const key = "root.systemPrompt";
  if (!(key in edits)) edits[key] = overrideVal ?? "";

  pane.innerHTML = `
    <h2 class="pane-title">
      系统提示词
      ${hasOverride ? '<span class="override-badge">已覆盖</span>' : ""}
    </h2>
    <p class="pane-desc">控制 LLM 生成视频脚本的核心指令。留空则使用默认值。</p>
  `;

  pane.appendChild(buildTextareaField({
    label: "自定义系统提示词",
    hint: "完全替换默认提示词。推荐先复制默认值后再修改。",
    key,
    rows: 28,
    monospace: true,
    placeholder: "（留空使用默认值）",
  }));

  const defaultBox = document.createElement("div");
  defaultBox.className = "field-group";
  defaultBox.innerHTML = `
    <span class="field-label">默认值（只读）</span>
    <textarea rows="12" readonly style="opacity:0.45;resize:vertical">${escHtml(defaultVal)}</textarea>
    <button class="reset-link" data-key="${key}" data-from="default">复制默认值到编辑框</button>
  `;
  defaultBox.querySelector("button").addEventListener("click", () => {
    edits[key] = defaultVal;
    const ta = pane.querySelector(`textarea[data-key="${key}"]`);
    if (ta) ta.value = defaultVal;
    markDirty();
    updateBadge(pane, true);
  });
  pane.appendChild(defaultBox);

  attachTextareaListeners(pane);
  return pane;
}

function buildStylePane(styleId, defaultStyle, overrideStyle) {
  const labels = {
    "realistic": "写实风格",
    "ink-painting": "水墨国画"
  };
  const label = labels[styleId] ?? styleId;

  const pane = document.createElement("div");
  pane.className = "pane";
  pane.id = `pane-style-${styleId}`;

  const hasAnyOverride = Object.values(overrideStyle).some((v) => v != null && v !== "");

  pane.innerHTML = `
    <h2 class="pane-title">
      视觉风格 — ${label}
      ${hasAnyOverride ? '<span class="override-badge">部分覆盖</span>' : ""}
    </h2>
    <p class="pane-desc">控制该风格下图像生成提示词的构建方式和文案写作风格。</p>
  `;

  const fields = [
    {
      key: `style.${styleId}.imagePromptAnchor`,
      label: "图像锚定短语（Image Prompt Anchor）",
      hint: "追加到每个场景 imagePrompt 末尾，确保视觉一致性。",
      defaultVal: defaultStyle.imagePromptAnchor,
      overrideVal: overrideStyle.imagePromptAnchor,
      rows: 3
    },
    {
      key: `style.${styleId}.imagePromptFormat`,
      label: "图像提示词格式说明（Image Prompt Format）",
      hint: "告知 LLM 如何构建 imagePrompt 字段的结构。",
      defaultVal: defaultStyle.imagePromptFormat,
      overrideVal: overrideStyle.imagePromptFormat,
      rows: 10
    },
    {
      key: `style.${styleId}.visualRules`,
      label: "视觉规则（Visual Rules）",
      hint: "注入到 LLM 系统提示词中的图像生成约束规则。",
      defaultVal: defaultStyle.visualRules,
      overrideVal: overrideStyle.visualRules,
      rows: 8
    },
    {
      key: `style.${styleId}.copywritingDirectives`,
      label: "文案写作指令（Copywriting Directives）",
      hint: "控制该风格下文案的叙述风格、结构和语气要求。",
      defaultVal: defaultStyle.copywritingDirectives,
      overrideVal: overrideStyle.copywritingDirectives,
      rows: 10
    }
  ];

  for (const f of fields) {
    if (!(f.key in edits)) edits[f.key] = f.overrideVal ?? "";

    const group = buildTextareaField({
      label: f.label,
      hint: f.hint,
      key: f.key,
      rows: f.rows,
      monospace: true,
      placeholder: "（留空使用默认值）",
      badge: f.overrideVal != null && f.overrideVal !== ""
    });

    // Default value preview + copy button
    const defaultBox = document.createElement("details");
    defaultBox.className = "field-group";
    defaultBox.style.cssText = "margin-top:-8px";
    const summary = document.createElement("summary");
    summary.style.cssText = "font-size:11px;color:var(--text-muted);cursor:pointer;user-select:none";
    summary.textContent = "查看默认值";
    defaultBox.appendChild(summary);

    const defTa = document.createElement("textarea");
    defTa.rows = Math.min(f.rows, 6);
    defTa.readOnly = true;
    defTa.style.cssText = "opacity:0.45;resize:vertical;margin-top:4px";
    defTa.value = f.defaultVal ?? "";
    defaultBox.appendChild(defTa);

    const copyBtn = document.createElement("button");
    copyBtn.className = "reset-link";
    copyBtn.textContent = "复制默认值到编辑框";
    copyBtn.style.cssText = "margin-top:4px";
    copyBtn.addEventListener("click", () => {
      edits[f.key] = f.defaultVal ?? "";
      const ta = pane.querySelector(`textarea[data-key="${f.key}"]`);
      if (ta) ta.value = f.defaultVal ?? "";
      markDirty();
    });
    defaultBox.appendChild(copyBtn);
    group.appendChild(defaultBox);

    pane.appendChild(group);
  }

  attachTextareaListeners(pane);
  return pane;
}

function buildTextareaField({ label, hint, key, rows, monospace, placeholder, badge }) {
  const group = document.createElement("div");
  group.className = "field-group";

  const labelEl = document.createElement("span");
  labelEl.className = "field-label";
  labelEl.innerHTML = escHtml(label) + (badge ? ' <span class="override-badge">已覆盖</span>' : "");
  group.appendChild(labelEl);

  if (hint) {
    const hintEl = document.createElement("span");
    hintEl.className = "field-hint";
    hintEl.textContent = hint;
    group.appendChild(hintEl);
  }

  const ta = document.createElement("textarea");
  ta.rows = rows ?? 6;
  ta.dataset.key = key;
  ta.placeholder = placeholder ?? "";
  ta.value = edits[key] ?? "";
  if (!monospace) ta.style.fontFamily = "inherit";
  group.appendChild(ta);

  return group;
}

function attachTextareaListeners(pane) {
  pane.querySelectorAll("textarea[data-key]").forEach((ta) => {
    ta.addEventListener("input", () => {
      edits[ta.dataset.key] = ta.value;
      markDirty();
    });
  });
}

function updateBadge(pane, hasOverride) {
  const title = pane.querySelector(".pane-title");
  if (!title) return;
  const existing = title.querySelector(".override-badge");
  if (hasOverride && !existing) {
    const badge = document.createElement("span");
    badge.className = "override-badge";
    badge.textContent = "已覆盖";
    title.appendChild(badge);
  } else if (!hasOverride && existing) {
    existing.remove();
  }
}

// ── Save ─────────────────────────────────────────────────────────────────────

saveBtn.addEventListener("click", save);

async function save() {
  saveBtn.disabled = true;
  setStatus("保存中…", "");

  const payload = buildPayload();

  try {
    const res = await fetch("/api/strategy", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? `HTTP ${res.status}`);
    }
    strategyData.overrides = payload;
    dirty = false;
    setStatus("已保存 ✓", "ok");
    setTimeout(() => setStatus("", ""), 3000);
  } catch (err) {
    setStatus(`保存失败：${err.message}`, "err");
  } finally {
    saveBtn.disabled = false;
  }
}

function buildPayload() {
  const overrides = {};

  const sysPrompt = edits["root.systemPrompt"]?.trim();
  if (sysPrompt) overrides.systemPrompt = sysPrompt;

  const styleKeys = ["realistic", "ink-painting"];
  const styleFields = ["imagePromptAnchor", "imagePromptFormat", "visualRules", "copywritingDirectives"];

  for (const styleId of styleKeys) {
    const styleOverride = {};
    for (const field of styleFields) {
      const val = edits[`style.${styleId}.${field}`]?.trim();
      if (val) styleOverride[field] = val;
    }
    if (Object.keys(styleOverride).length > 0) {
      if (!overrides.visualStyles) overrides.visualStyles = {};
      overrides.visualStyles[styleId] = styleOverride;
    }
  }

  return overrides;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function markDirty() {
  dirty = true;
  setStatus("有未保存的修改", "");
}

function setStatus(msg, cls) {
  statusMsg.textContent = msg;
  statusMsg.className = "top-bar-status" + (cls ? ` ${cls}` : "");
}

function escHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escAttr(str) {
  return String(str ?? "").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
});

// ── Init ─────────────────────────────────────────────────────────────────────
load();
