/**
 * ui-server.ts — `/app/*` SPA shell routes (Channel Studio v2 UI).
 *
 * The new Vite-built SPA lives at `web/dist/` and is served under `/app/*`
 * during the M1 → M2 transition window. The legacy `web/*.html` flat pages
 * keep answering `/`, `/schedule`, etc. — see `static-pages.ts` for those.
 *
 * Routes handled here:
 *
 *   GET  /app                  → 302 redirect to /app/   (canonicalise trailing slash)
 *   GET  /app/                 → web/dist/index.html      (SPA shell)
 *   GET  /app/<no-extension>   → web/dist/index.html      (SPA shell — client-side router takes over)
 *   GET  /app/assets/*         → web/dist/assets/*        (Vite-hashed JS/CSS)
 *   GET  /app/<file>.<ext>     → web/dist/<file>.<ext>    (favicons, manifest.json, etc.)
 *   HEAD /app/...              → identical headers to the GET response, but no body
 *
 * If `web/dist/index.html` does not exist (i.e. the operator has not run
 * `npm run build:ui` yet), we return 503 with a Chinese hint instead of
 * crashing the server. This is the "first-time-clone, dev hasn't built
 * yet" failure mode — we want the message to be obvious, not a 404.
 *
 * HEAD support (S2 day-1 followup #1):
 *   The shared `serveStaticFile` helper in `ui-server.ts` is GET-only —
 *   it always pipes the file body. Rather than refactor that helper (and
 *   ripple the change through every static route), we handle HEAD locally
 *   in this module: probe the same path GET would, then write the same
 *   headers and `response.end()` without streaming a body. RFC 7231 §4.3.2
 *   requires HEAD responses to be byte-identical to GET responses minus
 *   the body, so the `Content-Length` we emit IS the GET body length.
 *
 * Returns boolean — true means the request was handled (response sent).
 */

import {existsSync, statSync} from "node:fs";
import type {IncomingMessage, ServerResponse} from "node:http";
import path from "node:path";

export type SpaAppDeps = {
  /** Repo root (or wherever `web/` lives). Resolved absolute path. */
  webRoot: string;
  serveStaticFile: (
    request: IncomingMessage,
    response: ServerResponse,
    filePath: string
  ) => Promise<void>;
  sendText: (response: ServerResponse, statusCode: number, message: string) => void;
};

const SPA_HINT = [
  "新工作台（/app/*）尚未构建。",
  "在仓库根目录运行：npm run build:ui",
  "构建产物会落到 web/dist/，刷新此页即可。"
].join("\n");

/**
 * Content-type table used only by the HEAD-response writer below. We
 * cannot reach into `ui-server.ts`'s private `contentTypes` Map without
 * a deps-injection refactor that's out of scope for this followup, so
 * we mirror the eight extensions HEAD probes typically encounter.
 * Anything missing falls back to `application/octet-stream` — same as
 * the GET path.
 */
const HEAD_CONTENT_TYPES = new Map<string, string>([
  [".html", "text/html; charset=utf-8"],
  [".js", "application/javascript; charset=utf-8"],
  [".mjs", "application/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".ico", "image/x-icon"]
]);

/**
 * Write the headers a GET would write for `filePath`, but no body.
 *
 * Why `statSync`: HEAD requests are a tiny share of traffic (curl -I
 * health checks + monitoring probes), and the route has already
 * verified `existsSync(filePath)`. Going async here would force an
 * extra `await` chain through the dispatcher for negligible benefit.
 *
 * Sets `Cache-Control: no-store` to match `serveStaticFile`'s GET
 * behaviour exactly — HEAD MUST be byte-identical except for the body.
 */
const sendHeadResponse = (response: ServerResponse, filePath: string): void => {
  const fileStat = statSync(filePath);
  const extension = path.extname(filePath).toLowerCase();
  const contentType = HEAD_CONTENT_TYPES.get(extension) ?? "application/octet-stream";
  response.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": fileStat.size,
    "Cache-Control": "no-store",
    "Accept-Ranges": "bytes"
  });
  response.end();
};

/**
 * Path-safety guard. Resolves a relative file path inside `web/dist/` and
 * refuses anything that escapes the dist directory. Mirrors the
 * `resolveSafeFile` pattern used by `/files/*` in static-pages.ts.
 */
const resolveDistFile = (distRoot: string, relativePath: string): string | null => {
  const resolved = path.resolve(distRoot, relativePath);
  const distAbs = path.resolve(distRoot);
  // Must live strictly under distRoot (or equal it).
  if (resolved !== distAbs && !resolved.startsWith(distAbs + path.sep)) {
    return null;
  }
  return resolved;
};

export const handleSpaAppRoutes = async (
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  deps: SpaAppDeps
): Promise<boolean> => {
  const {webRoot, serveStaticFile, sendText} = deps;

  // GET = serve body. HEAD = serve headers only. Anything else falls
  // through to the next route cluster (which will reject with 405 or
  // similar).
  const method = request.method;
  if (method !== "GET" && method !== "HEAD") return false;
  if (!url.pathname.startsWith("/app")) return false;

  const isHead = method === "HEAD";
  const distRoot = path.join(webRoot, "dist");
  const indexPath = path.join(distRoot, "index.html");

  // Canonicalise `/app` → `/app/` so relative module URLs in the bundle
  // resolve correctly. Browsers happily follow a 302. HEAD honours the
  // redirect too — no body to omit on a 302.
  if (url.pathname === "/app") {
    response.writeHead(302, {Location: "/app/"});
    response.end();
    return true;
  }

  // SPA shell — `/app/` itself, plus any pathname that doesn't have an
  // extension (history-mode routes like `/app/schedule`).
  const isExtensionless = !/\.[a-zA-Z0-9]+$/.test(url.pathname);
  if (isExtensionless) {
    if (!existsSync(indexPath)) {
      sendText(response, 503, SPA_HINT);
      return true;
    }
    if (isHead) {
      sendHeadResponse(response, indexPath);
      return true;
    }
    await serveStaticFile(request, response, indexPath);
    return true;
  }

  // Static asset under /app/. Strip the `/app/` prefix and look up under
  // dist/. Path-safety-gated.
  const relative = decodeURIComponent(url.pathname.replace(/^\/app\//, ""));
  const target = resolveDistFile(distRoot, relative);
  if (!target) {
    sendText(response, 403, "禁止访问。");
    return true;
  }
  if (!existsSync(target)) {
    sendText(response, 404, "文件未找到。");
    return true;
  }
  if (isHead) {
    sendHeadResponse(response, target);
    return true;
  }
  await serveStaticFile(request, response, target);
  return true;
};
