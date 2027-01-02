import { defineConfig, devices } from "@playwright/test";
import type { LosOptions } from "./scripts/e2e/fixtures";

/**
 * The browser tests run against a production build: `npm run build` (which rebuilds
 * engine.zip first) and then `vite preview`. Pyodide needs a real HTTP server for its .wasm,
 * so there is no file:// shortcut.
 *
 * Environment:
 * - `LOS_PORT`: each package of the demo wave has its own (DEMO_PLAN section 7), so several
 *   worktrees can run their suites on one machine at once.
 * - `LOS_WORKERS`: how many browsers run at once (default 6). Every test has its own browser
 *   context, so storage, saves and the engine are never shared; the server only hands out
 *   static files. Lower it on a machine that is busy with something else.
 * - `LOS_NO_BUILD=1`: serve the `dist/` that is already there. For repeated runs of one spec
 *   while writing it; the default always builds, so a result is never about a stale bundle.
 * - `LOS_CORE=ts` or `python`: build, serve and test the game on that engine (`defaultCore.ts`).
 */
const PORT = Number(process.env["LOS_PORT"] ?? 4173);
const WORKERS = Number(process.env["LOS_WORKERS"] ?? 6);
const BUILD = process.env["LOS_NO_BUILD"] === "1" ? "" : "npm run build && ";

/** The specs that decide whether the demo works: `tests/*.spec.ts`, not the folders below it. */
const TOP_LEVEL = /[\\/]tests[\\/][^\\/]+\.spec\.ts$/;

export default defineConfig<LosOptions>({
  testDir: "./tests",
  // *.test.ts under tests/unit/ belongs to Vitest (`npm run unit`); Playwright takes the specs.
  testMatch: "**/*.spec.ts",
  outputDir: "./test-results",
  reporter: [["list"], ["html", { open: "never", outputFolder: "./playwright-report" }]],
  timeout: 180_000,
  expect: { timeout: 120_000 },
  fullyParallel: true,
  workers: WORKERS,
  // Never: a retry that passes hides a spec that waits on luck.
  retries: 0,
  use: {
    baseURL: `http://127.0.0.1:${PORT}/`,
    trace: "retain-on-failure",
  },
  projects: [
    // Every top-level spec runs once per language (DEMO_PLAN 8.7).
    { name: "en", testMatch: TOP_LEVEL, use: { ...devices["Desktop Chrome"], lang: "en" } },
    { name: "ru", testMatch: TOP_LEVEL, use: { ...devices["Desktop Chrome"], lang: "ru" } },
    // The packages' own specs (tests/scene, tests/ui, tests/audio) choose their languages
    // themselves, so they run once. Their tests run in parallel like the rest: each has its
    // own page and its own engine. A file whose tests do depend on their order says so
    // itself, with test.describe.configure({ mode: "serial" }).
    { name: "packages", testIgnore: TOP_LEVEL, use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: `${BUILD}npm run preview -- --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}/`,
    timeout: 300_000,
    // Never: a server already on the port may be serving another worktree's build.
    reuseExistingServer: false,
    stdout: "pipe",
  },
});
