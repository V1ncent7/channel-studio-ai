/**
 * SseDot — UIUX-SPEC §2.2 the topbar's "live stream alive?" indicator.
 *
 * Subscribes directly to `$sseState` and maps the 4 connection states to
 * a `StatusDot`-style coloured circle plus a tooltip:
 *
 *   - "connecting"   → neutral (grey), pulse on. Boot or after a focus
 *                      regain — we haven't heard back from the server yet.
 *   - "open"         → success (green), no pulse. Stream is alive.
 *   - "closed"       → danger (red), no pulse. EventSource gave up;
 *                      reload or fix network.
 *   - "reconnecting" → warn (amber), pulse on. SseBus is in its
 *                      back-off retry loop.
 *
 * We DO NOT reuse the `StatusDot` component directly because StatusDot
 * keys off the `StateId` lifecycle enum (pending/queued/running/…),
 * which is conceptually separate from connection state. Mapping
 * "reconnecting" to "running" or similar would be misleading both for
 * readers of the markup and for QA's data-attr selectors.
 *
 * Tooltip: native `title` attribute. Day-4 might switch to a styled
 * tooltip primitive but for now `title` covers the keyboard + hover
 * paths the spec requires.
 */

import {Component} from "../../lib/component";
import {escapeAttr} from "../../lib/escape";
import {$sseState} from "../../store/sse";
import type {SseConnectionState} from "../../types/api";

const STATE_LABEL: Record<SseConnectionState, string> = {
  connecting: "连接中",
  open: "实时已连",
  closed: "断开",
  reconnecting: "重连中"
};

const STATE_TONE: Record<SseConnectionState, "neutral" | "success" | "danger" | "warn"> = {
  connecting: "neutral",
  open: "success",
  closed: "danger",
  reconnecting: "warn"
};

const STATE_PULSE: Record<SseConnectionState, "true" | "false"> = {
  connecting: "true",
  open: "false",
  closed: "false",
  reconnecting: "true"
};

interface DotState {
  current: SseConnectionState;
  unsub: (() => void) | null;
}

const dotState = new WeakMap<object, DotState>();

export class SseDot extends Component<Record<string, never>> {
  private state(): DotState {
    let s = dotState.get(this);
    if (!s) {
      s = {current: $sseState.get(), unsub: null};
      dotState.set(this, s);
    }
    return s;
  }

  constructor(host: HTMLElement) {
    super(host, {} as Record<string, never>);
    const s = this.state();
    s.unsub = $sseState.subscribe((next) => {
      const cur = this.state();
      if (next === cur.current) return;
      cur.current = next;
      this.update({});
    });
  }

  render(): void {
    const s = this.state();
    const cur = s.current;
    const label = STATE_LABEL[cur] ?? cur;
    const tone = STATE_TONE[cur] ?? "neutral";
    const pulse = STATE_PULSE[cur] ?? "false";

    this.el.innerHTML = `<span class="sse-dot" data-state="${escapeAttr(
      cur
    )}" data-tone="${escapeAttr(tone)}" data-pulse="${pulse}" role="status" aria-live="polite" title="${escapeAttr(
      label
    )}" aria-label="实时连接：${escapeAttr(label)}"></span>`;
  }

  override destroy(): void {
    const s = this.state();
    if (s.unsub) {
      s.unsub();
      s.unsub = null;
    }
    super.destroy();
  }
}

export const mountSseDot = (host: HTMLElement): SseDot => new SseDot(host);
