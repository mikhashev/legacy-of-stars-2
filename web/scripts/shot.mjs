// One frame of the game as a PNG (DEMO_PLAN 5.4):
//
//   npm run shot -- --params "<query>" [--fixture <name>] --out <png> [--w 1920 --h 1080] [--no-build]
//
// It builds the production bundle (skip with --no-build when dist/ is already current),
// serves it, opens it in the Playwright Chromium installed with this package, waits until
// `window.__los.ready` holds, writes the PNG and prints one JSON line with `__los.info()`.
// The exit code is non-zero when `__los.errors` is not empty, when the page never came to
// rest, or when the arguments are wrong.
//
// The port is LOS_PORT (default 4173); if it is taken the next free one is used, so a shot
// never talks to a server it did not start. `shoot()` is exported for scripts that take
// several frames from one server (shot-store.mjs).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import { preview } from "vite";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const READY_TIMEOUT_MS = 180_000;

export function parseArgs(argv) {
  const args = { params: "", fixture: null, out: null, w: 1920, h: 1080, build: true };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = () => {
      i += 1;
      if (argv[i] === undefined) throw new Error(`${flag} needs a value`);
      return argv[i];
    };
    if (flag === "--params") args.params = value().replace(/^\?/, "");
    else if (flag === "--fixture") args.fixture = value();
    else if (flag === "--out") args.out = value();
    else if (flag === "--w") args.w = Number(value());
    else if (flag === "--h") args.h = Number(value());
    else if (flag === "--no-build") args.build = false;
    else throw new Error(`unknown argument ${flag}`);
  }
  if (!args.out) throw new Error("--out <png> is required");
  if (!Number.isInteger(args.w) || !Number.isInteger(args.h) || args.w < 1 || args.h < 1) {
    throw new Error("--w and --h must be whole numbers of pixels");
  }
  return args;
}

/** `npm run build`: the engine archive, the type check and the bundle, as a player gets them. */
export function build() {
  const run = spawnSync("npm run build", { cwd: WEB, stdio: ["ignore", "inherit", "inherit"], shell: true });
  if (run.status !== 0) throw new Error(`npm run build failed (exit ${run.status})`);
}

/** Serves dist/ from this process; closing the returned server is all the cleanup there is. */
export async function serve() {
  if (!existsSync(join(WEB, "dist", "index.html"))) throw new Error("dist/ is missing: run without --no-build");
  const port = Number(process.env.LOS_PORT ?? 4173);
  const server = await preview({ root: WEB, logLevel: "warn", preview: { host: "127.0.0.1", port, strictPort: false } });
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error("the preview server did not report its address");
  return { url, close: () => server.close() };
}

function fixtureText(name) {
  const path = join(WEB, "tests", "fixtures", name.endsWith(".json") ? name : `${name}.json`);
  if (!existsSync(path)) throw new Error(`no fixture ${path}`);
  return readFileSync(path, "utf8");
}

/**
 * One frame from a running server. Returns `{ info, errors }`; throws when the page never
 * came to rest. The caller decides what a non-empty `errors` means.
 */
export async function shoot(browser, baseUrl, { params = "", fixture = null, out, w = 1920, h = 1080 }) {
  // A service worker would answer from a cache this frame did not fill; a shot wants the build.
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, serviceWorkers: "block" });
  const page = await context.newPage();
  try {
    // The hooks are published only when a debug parameter is present; `debug=1` changes nothing else.
    const query = /(^|&)debug=1(&|$)/.test(params) ? params : [params, "debug=1"].filter(Boolean).join("&");
    await page.goto(`${baseUrl}?${query}`);
    await page.waitForFunction(() => window.__los !== undefined, undefined, { timeout: 30_000 });
    await page.waitForFunction(
      () => document.getElementById("app")?.dataset.ready !== "false",
      undefined,
      { timeout: READY_TIMEOUT_MS },
    );
    if (fixture) await page.evaluate((save) => window.__los.load(save), fixtureText(fixture));
    // At rest for three frames in a row: `ready` can be true for the one frame between a
    // state change and the scene hearing of it.
    await page.waitForFunction(
      () =>
        new Promise((done) => {
          let calm = 0;
          const frame = () => {
            calm = window.__los.ready ? calm + 1 : 0;
            if (calm >= 3) done(true);
            else requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        }),
      undefined,
      { timeout: READY_TIMEOUT_MS },
    );
    mkdirSync(dirname(resolve(out)), { recursive: true });
    await page.screenshot({ path: resolve(out), type: "png" });
    return await page.evaluate(() => ({
      info: window.__los.info(),
      errors: [...window.__los.errors],
      phase: document.getElementById("app")?.dataset.phase ?? null,
      generation: window.__los.state()?.generation ?? null,
    }));
  } finally {
    await context.close();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.build) build();
  const server = await serve();
  const browser = await chromium.launch();
  try {
    const result = await shoot(browser, server.url, args);
    console.log(JSON.stringify({ out: resolve(args.out), width: args.w, height: args.h, ...result }));
    if (result.errors.length > 0) {
      console.error(`shot: ${result.errors.length} error(s) on the page:`);
      for (const error of result.errors) console.error(`  ${error}`);
      return 1;
    }
    return 0;
  } finally {
    await browser.close();
    await server.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(`shot: ${error instanceof Error ? error.message : error}`);
      process.exit(2);
    },
  );
}
