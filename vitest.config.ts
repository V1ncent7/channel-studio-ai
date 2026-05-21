/**
 * Vitest config — split test environments for backend (src/) vs SPA (web/src/).
 *
 * Why this file is separate from `vite.config.ts`:
 *   `vite.config.ts` sets `root: "web/src"` so the build pipeline only sees
 *   the SPA tree. Vitest auto-loads vite.config when present, but we don't
 *   want that root rewrite to apply to backend tests under `src/`. Defining
 *   a dedicated `vitest.config.ts` shadows the auto-load.
 *
 * Environment policy (R14):
 *   - Backend tests (`src/**`) run in `node` (default) — they touch fs,
 *     crypto, and external libraries that don't work under happy-dom.
 *   - SPA tests (`web/src/**`) opt into `happy-dom` per-file via the
 *     `// @vitest-environment happy-dom` docblock directive at the top of
 *     each test that needs DOM. We chose the per-file directive over a
 *     glob-based `environmentMatchGlobs` because the latter was
 *     deprecated in Vitest 4 (the v4 path forward is `projects`, but
 *     splitting into projects is heavier than S1 needs).
 *
 * R14 spike result (recorded in component.spike.test.ts):
 *   happy-dom 20.9.0 passes the listener-tracking spike in ~3ms warm.
 *   We default to happy-dom for any test that opts in to a DOM env.
 */

import {defineConfig} from "vitest/config";

export default defineConfig({
  test: {
    globals: false,
    environment: "node",
    include: [
      "src/**/*.{test,spec}.{ts,tsx}",
      "web/src/**/*.{test,spec}.{ts,tsx}"
    ],
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/web/dist/**"
    ]
  }
});
