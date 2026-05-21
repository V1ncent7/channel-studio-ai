/**
 * Vite config for the new Channel Studio UI shell.
 *
 * Why this config, not the defaults:
 *
 * - `base: "/app/"` — the legacy `web/*.html` pages still answer `/` until M2,
 *   so the new SPA mounts under `/app/*`. After M2 we flip `base` to `/` and
 *   302 the legacy paths.
 * - `root: "web/src"` — Vite scans `web/src/index.html` as its entry.
 *   Critically, this avoids colliding with the existing legacy `web/index.html`
 *   (and `web/schedule.html`, `web/editor.html`, etc.) which are still served
 *   by ui-server's static-pages route during the transition window. Two
 *   tools writing into the same root would step on each other's HTML.
 * - `build.outDir: "../../web/dist"` — relative to `root` (`web/src`), so the
 *   resolved absolute path is `<repo>/web/dist`. ui-server reads from this
 *   directory at runtime when answering `/app/*`.
 * - `publicDir: "../public"` — relative to `root`, points at `web/public`
 *   for static assets the SPA needs (favicons, future domain icons). Files
 *   in this dir are copied to `dist/` verbatim.
 * - `manifest: true` — emits `web/dist/.vite/manifest.json` so the backend
 *   can pick hashed filenames when M2 swaps `/` to the new shell. S1 doesn't
 *   read it yet but emitting it is free.
 * - `server.proxy` — during `npx vite` dev (port 5173), `/api` + `/files`
 *   calls proxy to ui-server (port 3210) so SSE + REST keep working without
 *   CORS hacks. Note: dev not strictly required for S1 acceptance, only the
 *   build path.
 *
 * Trade-off vs putting `index.html` at `web/`:
 *   We give up Vite's default file-system layout and accept a non-standard
 *   `root`. In return we keep the legacy UI fully intact, so M1 → M2
 *   rollback is a one-line config change instead of an HTML-restore script.
 */

import path from "node:path";
import {fileURLToPath} from "node:url";

import {defineConfig} from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  base: "/app/",
  root: "web/src",
  publicDir: "../public",
  server: {
    port: 5173,
    strictPort: false,
    proxy: {
      "/api": {
        target: "http://localhost:3210",
        changeOrigin: false,
        ws: true
      },
      "/files": {
        target: "http://localhost:3210",
        changeOrigin: false
      }
    }
  },
  build: {
    outDir: "../../web/dist",
    emptyOutDir: true,
    manifest: true,
    sourcemap: true,
    target: "es2022",
    /**
     * Multi-entry build: the SPA shell (`index.html`) and the offline
     * component-library demo (`_demo/components.html`). The demo is a
     * developer-only surface — Vite still emits hashed assets for it,
     * and ui-server serves it via the same `/app/*` static-file route
     * (web/src/_demo/components.html → /app/_demo/components.html).
     *
     * Day-3 sprint plan §2 calls this out explicitly: "demo is open
     * via /app/_demo/components.html, not the production root".
     */
    rollupOptions: {
      input: {
        index: path.resolve(__dirname, "web/src/index.html"),
        demo: path.resolve(__dirname, "web/src/_demo/components.html"),
        // S2 day-2 R7 verification — 3000-card virtual scroll spike.
        // Loaded only via /app/_demo/virtual-scroll-spike.html in dev/QA.
        virtualScrollSpike: path.resolve(
          __dirname,
          "web/src/_demo/virtual-scroll-spike.html"
        )
      }
    }
  }
});
