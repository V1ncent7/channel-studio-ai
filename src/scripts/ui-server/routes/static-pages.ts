/**
 * ui-server.ts — static-page routes.
 *
 * The seven GET routes that just read a file off disk and stream it back:
 *
 *   GET /                  → web/index.html   (main kanban)
 *   GET /schedule          → web/schedule.html
 *   GET /analytics         → web/analytics.html
 *   GET /editor            → web/editor.html
 *   GET /editor.js         → web/editor.js
 *   GET /{name}.{css|js}   → web/{name}.{ext}  (whitelisted flat files)
 *   GET /files/*           → out/** and public/** (artifact downloads)
 *
 * The `/files/*` route is path-safety-gated via `resolveSafeFile` — it
 * refuses anything outside `outRoot` / `publicRoot` so a malicious URL
 * like `/files/../../etc/passwd` can't escape the sandbox.
 *
 * Returns `boolean` — true means the request was handled and the
 * dispatcher should return. false means no match, try the next cluster.
 */

import {readFile} from "node:fs/promises";
import type {IncomingMessage, ServerResponse} from "node:http";
import path from "node:path";

export type StaticPagesDeps = {
  webRoot: string;
  serveStaticFile: (
    request: IncomingMessage,
    response: ServerResponse,
    filePath: string
  ) => Promise<void>;
  resolveSafeFile: (relativePath: string) => string | null;
  sendText: (response: ServerResponse, statusCode: number, message: string) => void;
};

export const handleStaticPageRoutes = async (
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  deps: StaticPagesDeps
): Promise<boolean> => {
  const {webRoot, serveStaticFile, resolveSafeFile, sendText} = deps;

  if (request.method !== "GET") return false;

  const serveHtml = async (filename: string): Promise<void> => {
    const html = await readFile(path.join(webRoot, filename), "utf8");
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store"
    });
    response.end(html);
  };

  if (url.pathname === "/") {
    await serveHtml("index.html");
    return true;
  }

  if (url.pathname === "/schedule") {
    await serveHtml("schedule.html");
    return true;
  }

  if (url.pathname === "/analytics") {
    await serveHtml("analytics.html");
    return true;
  }

  if (url.pathname === "/editor") {
    await serveHtml("editor.html");
    return true;
  }

  if (url.pathname === "/editor.js") {
    await serveStaticFile(request, response, path.join(webRoot, "editor.js"));
    return true;
  }

  // Whitelist flat .css / .js files under web/. Anything with a path
  // separator or funny char falls through.
  if (/^\/[a-zA-Z0-9_-]+\.(css|js)$/.test(url.pathname)) {
    await serveStaticFile(request, response, path.join(webRoot, url.pathname.slice(1)));
    return true;
  }

  if (url.pathname.startsWith("/files/")) {
    const relativePath = decodeURIComponent(url.pathname.replace(/^\/files\//, ""));
    const targetPath = resolveSafeFile(relativePath);
    if (!targetPath) {
      sendText(response, 403, "禁止访问。");
      return true;
    }
    await serveStaticFile(request, response, targetPath);
    return true;
  }

  return false;
};
