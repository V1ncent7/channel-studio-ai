// Channel Studio — domain selector wiring
// =========================================
// Fetches /api/domains, populates the <select id="domain-selector">,
// persists the user's pick to localStorage, and emits a
// "cs:domain-change" CustomEvent so other scripts can react.
//
// Every Channel Studio HTML page that includes a domain selector should
// load this module last, after other page scripts have registered their
// own listeners (if any).

const STORAGE_KEY = "channel-studio.active-domain";
const DEFAULT_DOMAIN = "senior-life";

const getActiveDomain = () => {
  try {
    return localStorage.getItem(STORAGE_KEY) || DEFAULT_DOMAIN;
  } catch {
    return DEFAULT_DOMAIN;
  }
};

const setActiveDomain = (id) => {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    /* ignore */
  }
  document.documentElement.dataset.activeDomain = id;
  window.dispatchEvent(new CustomEvent("cs:domain-change", {detail: {id}}));
};

const renderSelector = async () => {
  const selector = document.getElementById("domain-selector");
  if (!selector) return;

  try {
    const response = await fetch("/api/domains", {cache: "no-store"});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const {domains} = await response.json();

    const current = getActiveDomain();
    const totalTopics = domains.reduce((sum, d) => sum + (d.topicTemplateCount ?? 0), 0);
    const allOption = `<option value="__all__" ${current === "__all__" ? "selected" : ""}>全部垂类（${totalTopics} 个选题 · ${domains.length} 个域）</option>`;
    selector.innerHTML = allOption + domains
      .map((d) => {
        const blocked = d.blockedTopicCount ?? 0;
        const suffix = blocked > 0 ? ` · ${blocked} 项受限` : "";
        return `<option value="${d.id}" ${d.id === current ? "selected" : ""}>${d.label}（${d.topicTemplateCount} 个选题${suffix}）</option>`;
      })
      .join("");

    setActiveDomain(current);

    selector.addEventListener("change", (e) => {
      setActiveDomain(e.target.value);
    });
  } catch (err) {
    selector.innerHTML = `<option value="${DEFAULT_DOMAIN}">${DEFAULT_DOMAIN}（默认）</option>`;
    // eslint-disable-next-line no-console
    console.warn("[channel-studio] failed to load domains:", err);
  }
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", renderSelector);
} else {
  renderSelector();
}

// BP-6 (产品决定 ①): 多 tab / 跨页同步。原方案靠 localStorage 同步读取，但
// 用户开了两个 tab，一个切了域、另一个不会自动反映。`storage` 事件正是为
// 这个场景设计的——任何 tab 改了 localStorage 都会派发到其他 tab。
// 收到事件后：
//   1) 更新 <select> 当前值（避免 UI 状态分叉）
//   2) 派发 cs:domain-change，触发本页订阅者（Kanban / Schedule / Analytics）刷新
window.addEventListener("storage", (ev) => {
  if (ev.key !== STORAGE_KEY) return;
  const newValue = ev.newValue || DEFAULT_DOMAIN;
  const selector = document.getElementById("domain-selector");
  if (selector && selector.value !== newValue) {
    selector.value = newValue;
  }
  document.documentElement.dataset.activeDomain = newValue;
  window.dispatchEvent(new CustomEvent("cs:domain-change", {detail: {id: newValue, source: "storage"}}));
});

export {getActiveDomain, setActiveDomain};
