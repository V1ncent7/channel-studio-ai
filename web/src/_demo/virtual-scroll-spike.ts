/**
 * Virtual-scroll spike for S2 day-2 (R7 day-0 verification).
 *
 * Spike answers: "does @tanstack/virtual-core actually solve the
 * 3000-card kanban scroll fps problem?"
 *
 * Method:
 *   - Mount two columns of 3000 KanCards.
 *   - Left column virtualises via the same `List` component the SPA uses.
 *   - Right column mounts every card directly (DOM-only baseline).
 *   - Each "Auto-scroll" button drives `scrollBy(8)` on rAF for 60 frames,
 *     timestamps each frame with `performance.now()`, and reports the
 *     average fps to the bottom-right HUD + console.
 *
 * Reading the result:
 *   - >= 50 fps in virtual mode = pass; we ship the threshold N=50.
 *   - < 50 fps = fall back to: (a) reducing KanCard complexity, or
 *     (b) increasing overscan and merging onChange ticks via rAF.
 *
 * The decision is recorded as a comment in `List.ts` once the spike is
 * green. This file is for diagnostic re-runs only; it does NOT ship to
 * production users (loaded from `_demo/virtual-scroll-spike.html` only).
 */

import "../components/badge/Badge.css";
import "../components/column-header/ColumnHeader.css";
import "../components/domain-pill/DomainPill.css";
import "../components/icon/Icon.css";
import "../components/kan-card/KanCard.css";
import "../components/kbd/Kbd.css";
import "../components/list/List.css";
import "../components/status-dot/StatusDot.css";
import "../components/toast/Toast.css";
import "../styles/reset.css";
import "../styles/tokens.css";

import {KanCard} from "../components/kan-card/KanCard";
import type {KanCardProps} from "../components/kan-card/KanCard";
import {List} from "../components/list/List";
import type {DomainId, StateId} from "../types/index";

const N = 3000;

const DOMAINS: ReadonlyArray<DomainId> = [
  "senior-life",
  "family-cooking",
  "retirement-life",
  "mobile-tutor",
  "anti-scam"
];

const STATES: ReadonlyArray<StateId> = [
  "pending",
  "queued",
  "running",
  "review_ready",
  "succeeded",
  "failed",
  "scheduled",
  "published"
];

/** Synthesise N fake cards. */
const makeFixture = (): KanCardProps[] => {
  const out: KanCardProps[] = [];
  for (let i = 0; i < N; i++) {
    out.push({
      id: `spike-${i}`,
      kind: i % 3 === 0 ? "topic" : i % 3 === 1 ? "entry" : "job",
      title: `卡片 #${i} · 这是一条用于压力测试的 idea 文本`,
      state: STATES[i % STATES.length]!,
      domain: DOMAINS[i % DOMAINS.length]!,
      retryCount: i % 7 === 0 ? (i % 4) + 1 : 0,
      complianceCount: i % 5 === 0 ? 1 : 0,
      updatedAt: new Date(Date.now() - i * 60_000).toISOString()
    });
  }
  return out;
};

const renderCard = (item: KanCardProps): HTMLElement => {
  const host = document.createElement("div");
  new KanCard(host, item);
  const article = host.querySelector<HTMLElement>(".kan-card");
  return article ?? host;
};

const fixture = makeFixture();

const virtualHost = document.getElementById("virtual-host")!;
const directHost = document.getElementById("direct-host")!;
const hud = document.getElementById("hud")!;

const virtualList = new List<KanCardProps>(virtualHost, {
  items: fixture,
  getKey: (it) => it.id,
  estimateSize: 84,
  renderItem: renderCard,
  ariaLabel: "spike-virtual"
});

// Direct path: bypass List.threshold by mounting raw <article>s.
const directScroll = document.createElement("div");
directScroll.style.height = "100%";
directScroll.style.overflowY = "auto";
directHost.appendChild(directScroll);
for (const it of fixture) {
  const card = renderCard(it);
  card.style.marginBottom = "8px";
  directScroll.appendChild(card);
}

const sampleFps = async (
  scrollEl: HTMLElement,
  label: string
): Promise<number> => {
  scrollEl.scrollTop = 0;
  const samples: number[] = [];
  let last = performance.now();
  let frames = 0;
  const total = 60;
  await new Promise<void>((resolve) => {
    const step = (): void => {
      const now = performance.now();
      const dt = now - last;
      if (dt > 0) samples.push(1000 / dt);
      last = now;
      scrollEl.scrollBy(0, 8);
      frames++;
      if (frames < total) {
        requestAnimationFrame(step);
      } else {
        resolve();
      }
    };
    requestAnimationFrame(step);
  });
  const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
  hud.textContent = `${label}: ${avg.toFixed(1)} fps`;
  // eslint-disable-next-line no-console -- spike diagnostic.
  console.info(`[spike] ${label} avg fps = ${avg.toFixed(1)} (samples=${samples.length})`);
  return avg;
};

document.querySelectorAll<HTMLButtonElement>(".spike__btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const act = btn.dataset.act;
    if (act === "scroll-virtual") {
      const target = virtualHost.querySelector<HTMLElement>(".list");
      if (target) void sampleFps(target, "virtual N=3000");
    }
    if (act === "scroll-direct") {
      void sampleFps(directScroll, "direct N=3000");
    }
  });
});

// Avoid unused-import warnings if a tree-shaker runs over this demo bundle.
// eslint-disable-next-line no-console -- spike boot proof.
console.info("[spike] mounted", {N, virtualList: !!virtualList});
