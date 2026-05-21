const STATUS_LABEL = {
  pending: "待生成",
  generating: "生成中",
  ready: "已就绪",
  publishing: "投放中",
  published: "已发布",
  failed: "失败",
};

const weekStart = (d) => {
  const x = new Date(d);
  const day = x.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  x.setDate(x.getDate() + diff);
  x.setHours(0, 0, 0, 0);
  return x;
};

const fmtShort = (iso) => {
  const d = new Date(iso);
  return `${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}`;
};

const renderCalendar = (entries) => {
  const monday = weekStart(new Date());
  const days = Array.from({length: 7}, (_, i) => {
    const d = new Date(monday.getTime() + i * 86400000);
    return {date: d, iso: d.toISOString().slice(0, 10), label: `周${["一", "二", "三", "四", "五", "六", "日"][i]} ${d.toISOString().slice(5, 10)}`};
  });

  const byDay = new Map(days.map((d) => [d.iso, []]));
  for (const e of entries) {
    const dIso = e.scheduledAt.slice(0, 10);
    if (byDay.has(dIso)) byDay.get(dIso).push(e);
  }

  const rows = [`<table class="cal"><thead><tr>${days.map((d) => `<th>${d.label}</th>`).join("")}</tr></thead><tbody><tr>`];
  for (const day of days) {
    const cells = (byDay.get(day.iso) ?? []).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
    const cellHtml = cells.map((e) => renderEntry(e)).join("") || "<div style=\"opacity:0.3;font-size:11px\">·</div>";
    rows.push(`<td>${cellHtml}</td>`);
  }
  rows.push("</tr></tbody></table>");
  return rows.join("");
};

const renderEntry = (e) => {
  const idea = e.idea.length > 22 ? e.idea.slice(0, 22) + "…" : e.idea;
  const actions = e.status === "publishing" ? `
    <div class="actions">
      <input placeholder="feedId" data-id="${e.id}" class="fid" />
      <button onclick="publishEntry('${e.id}')">回填</button>
      <button class="fail" onclick="failEntry('${e.id}')">标记失败</button>
    </div>` : "";
  return `
    <div class="entry st-${e.status}">
      <strong>${fmtShort(e.scheduledAt)}</strong> · ${STATUS_LABEL[e.status]}
      <div>${idea}</div>
      ${e.feedId ? `<div style="opacity:0.7;font-size:11px">🔗 ${e.feedId}</div>` : ""}
      ${actions}
    </div>
  `;
};

const renderTopics = (topics) => {
  if (topics.length === 0) return "<h2>📦 选题池</h2><div style=\"opacity:0.6\">（空）运行 <code>npm run schedule:add -- --ai-topics</code></div>";
  const rows = topics.map((t) => `
    <div class="topic">
      <span class="tier tier-${t.tier ?? ""}">${t.tier ?? "·"}</span>
      <span style="opacity:0.7">${t.source}</span>
      · pri=${t.priority}
      · ${t.idea}
    </div>
  `).join("");
  return `<h2>📦 选题池（${topics.length} 条）</h2>${rows}`;
};

async function publishEntry(id) {
  const fid = document.querySelector(`.fid[data-id="${id}"]`)?.value?.trim();
  if (!fid) return alert("请先填 feedId");
  const r = await fetch("/api/schedule/publish", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({id, feedId: fid})});
  if (!r.ok) return alert((await r.json()).error);
  load();
}

async function failEntry(id) {
  const reason = prompt("失败原因？") || "manual";
  const r = await fetch("/api/schedule/publish", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({id, fail: reason})});
  if (!r.ok) return alert((await r.json()).error);
  load();
}

async function load() {
  const r = await fetch("/api/schedule");
  const {entries, topics} = await r.json();
  document.getElementById("calendar").innerHTML = renderCalendar(entries);
  document.getElementById("topics").innerHTML = renderTopics(topics);
}

window.publishEntry = publishEntry;
window.failEntry = failEntry;
load();
setInterval(load, 30_000);
