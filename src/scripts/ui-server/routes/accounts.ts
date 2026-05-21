/**
 * ui-server.ts — account CRUD routes.
 *
 *   GET    /api/accounts         — list all accounts
 *   POST   /api/accounts         — create
 *   PATCH  /api/accounts/:id     — update
 *   DELETE /api/accounts/:id     — delete
 *
 * Thin HTTP shell over `src/lib/account-manager`. No business logic
 * lives here; errors from the manager surface as 400s.
 */

import type {IncomingMessage, ServerResponse} from "node:http";
import {
  createAccount,
  deleteAccount,
  getAllAccounts,
  updateAccount
} from "../../../lib/account-manager";

export type AccountsDeps = {
  sendJson: (response: ServerResponse, statusCode: number, payload: unknown) => void;
  readRequestBody: (request: IncomingMessage) => Promise<string>;
};

export const handleAccountRoutes = async (
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  deps: AccountsDeps
): Promise<boolean> => {
  const {sendJson, readRequestBody} = deps;

  if (request.method === "GET" && url.pathname === "/api/accounts") {
    sendJson(response, 200, {accounts: getAllAccounts()});
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/accounts") {
    try {
      const rawBody = await readRequestBody(request);
      const payload = JSON.parse(rawBody) as Parameters<typeof createAccount>[0];
      const account = createAccount(payload);
      sendJson(response, 200, account);
    } catch (error) {
      sendJson(response, 400, {error: error instanceof Error ? error.message : "创建失败。"});
    }
    return true;
  }

  if (request.method === "PATCH" && url.pathname.startsWith("/api/accounts/")) {
    try {
      const accountId = decodeURIComponent(url.pathname.split("/").pop() ?? "");
      const rawBody = await readRequestBody(request);
      const payload = JSON.parse(rawBody) as Parameters<typeof updateAccount>[1];
      const updated = updateAccount(accountId, payload);
      if (!updated) {
        sendJson(response, 404, {error: "账号未找到。"});
        return true;
      }
      sendJson(response, 200, updated);
    } catch (error) {
      sendJson(response, 400, {error: error instanceof Error ? error.message : "更新失败。"});
    }
    return true;
  }

  if (request.method === "DELETE" && url.pathname.startsWith("/api/accounts/")) {
    const accountId = decodeURIComponent(url.pathname.split("/").pop() ?? "");
    const deleted = deleteAccount(accountId);
    sendJson(response, deleted ? 200 : 404, {ok: deleted});
    return true;
  }

  return false;
};
