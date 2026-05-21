/**
 * @vitest-environment happy-dom
 *
 * SseDot — covers each of the 4 connection states:
 *   - connecting → neutral, pulse on
 *   - open       → success, no pulse
 *   - reconnecting → warn, pulse on
 *   - closed     → danger, no pulse
 */

import {beforeEach, describe, expect, it} from "vitest";

import {$sseState} from "../../../store/sse";
import {SseDot} from "../SseDot";

let host: HTMLElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  $sseState.set("connecting");
});

describe("SseDot — state mapping", () => {
  it("renders 'connecting' as neutral with pulse on", () => {
    $sseState.set("connecting");
    new SseDot(host);
    const dot = host.querySelector<HTMLElement>(".sse-dot");
    expect(dot?.dataset.state).toBe("connecting");
    expect(dot?.dataset.tone).toBe("neutral");
    expect(dot?.dataset.pulse).toBe("true");
  });

  it("renders 'open' as success with pulse off", () => {
    $sseState.set("open");
    new SseDot(host);
    const dot = host.querySelector<HTMLElement>(".sse-dot");
    expect(dot?.dataset.state).toBe("open");
    expect(dot?.dataset.tone).toBe("success");
    expect(dot?.dataset.pulse).toBe("false");
  });

  it("renders 'reconnecting' as warn with pulse on", () => {
    $sseState.set("reconnecting");
    new SseDot(host);
    const dot = host.querySelector<HTMLElement>(".sse-dot");
    expect(dot?.dataset.tone).toBe("warn");
    expect(dot?.dataset.pulse).toBe("true");
  });

  it("renders 'closed' as danger with pulse off", () => {
    $sseState.set("closed");
    new SseDot(host);
    const dot = host.querySelector<HTMLElement>(".sse-dot");
    expect(dot?.dataset.tone).toBe("danger");
    expect(dot?.dataset.pulse).toBe("false");
  });

  it("re-renders when $sseState transitions after mount", () => {
    new SseDot(host);
    expect(
      host.querySelector<HTMLElement>(".sse-dot")?.dataset.tone
    ).toBe("neutral");
    $sseState.set("open");
    expect(
      host.querySelector<HTMLElement>(".sse-dot")?.dataset.tone
    ).toBe("success");
  });
});
