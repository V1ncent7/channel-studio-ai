/**
 * ui-server.ts — WeChat login routes.
 *
 * Three routes backing the remote QR-code login flow (A5):
 *   POST /api/wechat/login/qr      — start a session, returns QR data URL
 *   GET  /api/wechat/login/status  — poll (QR stripped to avoid 50KB/tick)
 *   POST /api/wechat/login/cancel  — close the session early
 *
 * All three funnel into `src/lib/wechat/login-relay.ts` — this module
 * owns ONLY the HTTP shape, not the login mechanics themselves. Lazy
 * imports mean the Chromium launcher only spins up when a route fires.
 */

import type {IncomingMessage, ServerResponse} from "node:http";

export type WechatLoginDeps = {
  sendJson: (response: ServerResponse, statusCode: number, payload: unknown) => void;
};

export const handleWechatLoginRoutes = async (
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  deps: WechatLoginDeps
): Promise<boolean> => {
  const {sendJson} = deps;

  if (request.method === "POST" && url.pathname === "/api/wechat/login/qr") {
    try {
      const {startLoginSession} = await import("../../../lib/wechat/login-relay");
      const meta = await startLoginSession();
      sendJson(response, 200, {session: meta});
    } catch (err) {
      sendJson(response, 500, {error: err instanceof Error ? err.message : String(err)});
    }
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/wechat/login/status") {
    const {getActiveSession} = await import("../../../lib/wechat/login-relay");
    const meta = getActiveSession();
    if (!meta) {
      sendJson(response, 200, {session: null});
      return true;
    }
    // Strip the QR data URL from the polled payload — the client already
    // has it from the initial /qr response, no need to resend ~50KB/tick.
    const {qrDataUrl: _omitted, ...lite} = meta;
    sendJson(response, 200, {session: lite});
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/wechat/login/cancel") {
    try {
      const {stopLoginSession, getActiveSession} = await import("../../../lib/wechat/login-relay");
      await stopLoginSession();
      sendJson(response, 200, {session: getActiveSession()});
    } catch (err) {
      sendJson(response, 500, {error: err instanceof Error ? err.message : String(err)});
    }
    return true;
  }

  return false;
};
