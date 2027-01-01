// Frames of the scene for judging the look by eye (DEMO_PLAN section 6, item 8):
//
//   node tests/scene/frames.mjs <output-folder> [--no-build] [name ...]
//
// One build, one server, one browser; each frame is written as <name>.png and one JSON line
// with the counters of `__los.info()` and what the scene itself reports is printed for it.
// Without names every still frame is taken. A frame whose page reported an error makes the
// exit code non-zero. The name `motion` takes, besides, what a still cannot show: the event
// flashes at their height and the handover glide half way, as crops of the scene itself.
// The name `home` takes the Home view, which the map opens on request, in both languages.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { build, serve, shoot } from "../../scripts/shot.mjs";

const FIXTURES = resolve(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

/** The `look` fixture's target, the star its transmission is in flight to (the engine's note). */
function lookSelection() {
  return existsSync(join(FIXTURES, "look.json")) ? "&select=Arcturus" : "";
}

const SIZES = { hd: [1920, 1080], small: [1280, 800] };

function frames() {
  const list = [];
  const add = (name, options) => list.push({ name, ...options });
  for (const lang of ["en", "ru"]) {
    for (const [size, [w, h]] of Object.entries(SIZES)) {
      for (const fixture of ["threat", "reply", "look"]) {
        if (!existsSync(join(FIXTURES, `${fixture}.json`))) continue;
        const select = fixture === "look" ? lookSelection() : "";
        add(`${fixture}-${lang}-${size}`, { fixture, params: `lang=${lang}&mute=1${select}`, w, h });
        add(`${fixture}-${lang}-${size}-sky`, { fixture, params: `lang=${lang}&mute=1&ui=0${select}`, w, h });
      }
    }
    for (const gen of [1, 6, 9, 12]) {
      add(`demo-g${gen}-${lang}`, { params: `demo=1&gen=${gen}&lang=${lang}&mute=1&ui=0`, w: 1920, h: 1080 });
    }
  }
  return list;
}

const HOST = 'xpath=//*[@data-testid="scene-canvas"]/..';

/** The flashes and the glide, caught in flight on the `reply` fixture. */
async function motion(browser, baseUrl, out) {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, serviceWorkers: "block" });
  const page = await context.newPage();
  try {
    await page.goto(`${baseUrl}?debug=1&mute=1&lang=en`);
    await page.waitForFunction(() => window.__los !== undefined && document.getElementById("app")?.dataset.ready !== "false", undefined, { timeout: 180_000 });
    await page.evaluate((save) => window.__los.load(save), readFileSync(join(FIXTURES, "reply.json"), "utf8"));
    await page.waitForFunction(() => window.__losMap !== undefined && window.__los.ready, undefined, { timeout: 60_000 });
    const host = page.locator(HOST);
    await host.screenshot({ path: join(out, "motion-0-rest.png") });

    await page.evaluate(() => {
      const map = window.__losMap;
      const systems = window.__los.state().systems;
      const generation = map.targetGeneration();
      const at = (i) => systems[Math.min(i, systems.length - 1)].name;
      map.map.playEvents([
        { kind: "system_discovered", text: "", generation, data: { system: at(0), distance: 1 } },
        { kind: "response_received", text: "", generation, data: { system: at(1), text: "", first: true } },
        { kind: "sky_change", text: "", generation, data: { system: at(2), observed_year: 1, change: "extinction" } },
        { kind: "sky_change", text: "", generation, data: { system: at(3), observed_year: 1, change: "stage_up" } },
        { kind: "genesis", text: "", generation, data: { system: at(4) } },
      ]);
    });
    await page.waitForTimeout(120);
    await host.screenshot({ path: join(out, "motion-1-flashes.png") });
    await page.waitForFunction(() => window.__losMap.flashes().length === 0, undefined, { timeout: 30_000 });

    await page.locator('[data-testid="action-advance_generation"]').click();
    const confirm = page.locator('[data-testid="dialog-confirm"]');
    await confirm.waitFor({ state: "visible", timeout: 5_000 }).catch(() => {});
    if (await confirm.isVisible()) await confirm.click();
    await page.waitForFunction(() => window.__losMap.animating(), undefined, { timeout: 60_000 });
    await page.waitForTimeout(600);
    await host.screenshot({ path: join(out, "motion-2-glide.png") });
    const mid = await page.evaluate(() => ({ t: window.__losMap.sceneTime(), fronts: window.__losMap.fronts(), flashes: window.__losMap.flashes() }));
    await page.waitForFunction(() => !window.__losMap.animating(), undefined, { timeout: 60_000 });
    await page.waitForTimeout(400);
    await host.screenshot({ path: join(out, "motion-3-after.png") });
    const errors = await page.evaluate(() => [...window.__los.errors]);
    console.log(JSON.stringify({ frame: "motion", midGlide: mid, errors }));
    return errors.length;
  } finally {
    await context.close();
  }
}

/** The Home view, which no URL opens: the map is asked for it, and Jupiter is selected. */
async function home(browser, baseUrl, out, lang, [w, h], ui) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, serviceWorkers: "block" });
  const page = await context.newPage();
  try {
    await page.goto(`${baseUrl}?debug=1&mute=1&lang=${lang}${ui ? "" : "&ui=0"}`);
    await page.waitForFunction(() => window.__los !== undefined && document.getElementById("app")?.dataset.ready !== "false", undefined, { timeout: 180_000 });
    await page.evaluate((save) => window.__los.load(save), readFileSync(join(FIXTURES, "reply.json"), "utf8"));
    await page.waitForFunction(() => window.__losMap !== undefined && window.__los.ready, undefined, { timeout: 60_000 });
    await page.evaluate(() => window.__losMap.map.zoomTo("home"));
    await page.waitForFunction(() => window.__losMap.zoom() === "home" && window.__los.ready, undefined, { timeout: 60_000 });
    await page.locator('[data-testid="home-body"][data-body="jupiter"]').click();
    await page.waitForTimeout(700);
    const name = `home-${lang}-${w === 1920 ? "hd" : "small"}${ui ? "" : "-sky"}`;
    await page.screenshot({ path: join(out, `${name}.png`) });
    const errors = await page.evaluate(() => [...window.__los.errors]);
    console.log(JSON.stringify({ frame: name, bodies: await page.locator('[data-testid="home-body"][data-shown="true"]').count(), errors }));
    return errors.length;
  } finally {
    await context.close();
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const out = argv.find((arg) => !arg.startsWith("--"));
  if (!out) throw new Error("usage: node tests/scene/frames.mjs <output-folder> [--no-build] [name ...]");
  const names = argv.filter((arg) => !arg.startsWith("--") && arg !== out);
  if (!argv.includes("--no-build")) build();
  const wanted = frames().filter((frame) => names.length === 0 || names.includes(frame.name));
  if (wanted.length === 0 && !names.includes("motion") && !names.includes("home")) throw new Error(`no such frame; there are: ${frames().map((f) => f.name).join(", ")}`);

  const server = await serve();
  const browser = await chromium.launch();
  let failed = 0;
  try {
    for (const frame of wanted) {
      const result = await shoot(browser, server.url, { ...frame, out: join(out, `${frame.name}.png`) });
      const scene = result.info.providers?.scene ?? {};
      console.log(
        JSON.stringify({
          frame: frame.name,
          generation: result.generation,
          drawCalls: result.info.drawCalls,
          triangles: result.info.triangles,
          programs: result.info.programs,
          textures: result.info.textures,
          frameMs: result.info.frameMs,
          captions: scene.captions,
          fronts: scene.fronts,
          errors: result.errors,
        }),
      );
      if (result.errors.length > 0) failed += 1;
    }
    if (names.includes("motion")) failed += await motion(browser, server.url, out);
    if (names.includes("home")) {
      for (const lang of ["en", "ru"]) {
        failed += await home(browser, server.url, out, lang, SIZES.hd, false);
        failed += await home(browser, server.url, out, lang, SIZES.small, true);
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
  return failed === 0 ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(`frames: ${error instanceof Error ? error.message : error}`);
    process.exit(2);
  },
);
