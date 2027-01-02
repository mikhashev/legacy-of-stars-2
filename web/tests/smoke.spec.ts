/**
 * The engine boots and the start screen is usable, in the project's language, with no error.
 *
 * The full playable path is tests/play.spec.ts and the demo is tests/demo.spec.ts; this one
 * only proves the app reaches a usable state, and it does so twice: as a test opens it (with
 * the debug hooks) and as a player does (a bare address, the browser's own language).
 */
import { byId, open, booted } from "../scripts/e2e/driver";
import { chosenCore } from "../defaultCore";
import { expect, test } from "../scripts/e2e/fixtures";

test("the engine boots and the start screen is ready", async ({ page, lang }, testInfo) => {
  await open(page, "", lang);

  const app = page.locator("#app");
  await expect(app).toHaveAttribute("data-phase", "start");
  await expect(app).toHaveAttribute("data-lang", lang);
  await expect(app).toHaveAttribute("data-demo-ended", "false");
  await expect(byId(page, "start-seed")).toBeVisible();
  await expect(byId(page, "start-new")).toBeEnabled();
  await expect(byId(page, "sheet-open-help")).toBeVisible();

  // `LOS_CORE` names the engine this run is about: a run of the wrong one would prove nothing.
  expect((await page.evaluate(() => window.__los!.info())).core).toBe(chosenCore(process.env["LOS_CORE"]));

  // The cold start, as the worker measured it: reported on every run (DEMO_PLAN 5.5, 8.7).
  const info = await page.evaluate(() => window.__los!.info());
  expect(info.engineReadyMs, "the engine never reported its cold start").toBeGreaterThan(0);
  testInfo.annotations.push({ type: "engineReadyMs", description: String(info.engineReadyMs) });
  console.log(`engineReadyMs[${lang}] ${info.engineReadyMs} (build ${info.build})`);

  await page.screenshot({ path: testInfo.outputPath("start.png"), fullPage: true });
});

test("a bare address: the browser's language, and no debug hook published", async ({ page, lang }) => {
  // No `lang=` and no `debug=1`: nothing but what a player types.
  await page.goto("/");
  await page.waitForFunction(() => document.getElementById("app")?.dataset["ready"] === "true", undefined, {
    timeout: 180_000,
  });

  const app = page.locator("#app");
  await expect(app).toHaveAttribute("data-phase", "start");
  // DEMO_PLAN section 2: the default language is the browser's.
  await expect(app).toHaveAttribute("data-lang", lang);
  await expect(byId(page, "start-new")).toBeEnabled();
  expect(await page.evaluate(() => window.__los === undefined)).toBe(true);

  // With a parameter the same build publishes the hook: the address is all that differs.
  await page.goto("/?debug=1");
  await booted(page);
  expect(await page.evaluate(() => typeof window.__los?.info)).toBe("function");
});

test("the address takes either engine, and only that one is started", async ({ page, lang }) => {
  for (const core of ["ts", "python"] as const) {
    await open(page, `core=${core}&seed=7`, lang);
    await expect(page.locator("#app")).toHaveAttribute("data-generation", "1");
    expect((await page.evaluate(() => window.__los!.info())).core).toBe(core);
    const workers = page.workers().map((worker) => new URL(worker.url()).pathname.split("/").pop()!);
    expect(workers).toEqual([expect.stringMatching(core === "ts" ? /^coreWorker-/ : /^worker-/)]);
  }
});
