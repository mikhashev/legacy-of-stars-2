/**
 * The situations a seed-1 game rarely reaches within the length of a test: a fleet on its
 * way, a reply in flight, a landed ark, and a finished run. `scripts/make_web_fixtures.py`
 * builds a save in each; every test loads one through the start screen's own import, the
 * path a player would use, and checks that the map picked it up - through `window.__losMap`,
 * the scene's debug hook.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { atRest, byId, handOver, importSave, open, selectStar, state } from "../scripts/e2e/driver";
import { expect, test } from "../scripts/e2e/fixtures";

const FIXTURES_DIR = join(import.meta.dirname, "fixtures");

function fixtureGeneration(name: string): number {
  return (JSON.parse(readFileSync(join(FIXTURES_DIR, name), "utf-8")) as { generation: number }).generation;
}

test.use({ viewport: { width: 1280, height: 800 } });

test("threat.json: a hostile fleet is on the map", async ({ page, lang }, testInfo) => {
  await open(page, "", lang);
  await importSave(page, join(FIXTURES_DIR, "threat.json"));
  await atRest(page);

  const view = await state(page);
  expect(view.generation).toBe(fixtureGeneration("threat.json"));
  expect(view.threats.length, "the fixture lists no threat").toBeGreaterThan(0);

  const fleets = await page.evaluate(() => window.__losMap?.fleets() ?? []);
  expect(fleets.length, "no fleet marker in the scene").toBeGreaterThan(0);
  expect(fleets[0]!.eta).toBeGreaterThanOrEqual(3);
  expect(fleets[0]!.progress).toBeGreaterThanOrEqual(0);
  expect(fleets[0]!.progress).toBeLessThan(1);
  // The fleet is drawn twice, and each drawing has its caption: where its launch was seen
  // (at its star, in the light that left then) and where it must be now (inferred).
  const source = view.threats[0]!.source;
  const seen = page.locator(`[data-testid="fleet-seen"][data-source=${JSON.stringify(source)}]`);
  const inferred = page.locator(`[data-testid="fleet-inferred"][data-source=${JSON.stringify(source)}]`);
  await expect(seen).toHaveCount(1);
  await expect(inferred).toHaveCount(1);
  await expect(seen, "the launch seen at the star has no caption on screen").toBeVisible();
  await expect(inferred, "the fleet's inferred position has no caption on screen").toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("threat.png"), fullPage: true });

  // Selecting the star the fleet left - the first thing a player does on seeing a launch -
  // opens its dossier and takes neither caption away.
  await selectStar(page, source);
  await atRest(page);
  await page.screenshot({ path: testInfo.outputPath("threat-source-selected.png"), fullPage: true });
  await expect(seen, `with ${source} selected the launch has no caption`).toBeVisible();
  await expect(inferred, `with ${source} selected the fleet's inferred position has no caption`).toBeVisible();

  const handed = await handOver(page);
  expect(handed.to).toBe(view.generation + 1);
  await atRest(page);
  await page.screenshot({ path: testInfo.outputPath("threat-next-generation.png"), fullPage: true });
});

test("look.json: launch light, and the fleet keeps both captions when its star is selected", async ({
  page,
  lang,
}, testInfo) => {
  // The reference moment of the look (DEMO_PLAN 8.3): generation 10 of the demo's own line
  // of play, a letter in flight to a star beyond 25 light-years, and one fleet whose launch
  // light arrived within the last generation.
  await open(page, "", lang);
  await importSave(page, join(FIXTURES_DIR, "look.json"));
  await atRest(page);
  const view = await state(page);
  expect(view.threats.length, "the fixture lists no threat").toBeGreaterThan(0);
  const threat = view.threats[0]!;
  expect(threat.launch_seen_year, "the launch light did not arrive within the last generation").toBeGreaterThan(view.year - 25);
  expect(threat.launch_seen_year).toBeLessThanOrEqual(view.year);

  const seen = page.locator(`[data-testid="fleet-seen"][data-source=${JSON.stringify(threat.source)}]`);
  const inferred = page.locator(`[data-testid="fleet-inferred"][data-source=${JSON.stringify(threat.source)}]`);
  await expect(seen).toBeVisible();
  await expect(inferred).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("look.png"), fullPage: true });

  await selectStar(page, threat.source);
  await atRest(page);
  await page.screenshot({ path: testInfo.outputPath("look-source-selected.png"), fullPage: true });
  await expect(seen, `with ${threat.source} selected the launch has no caption`).toBeVisible();
  await expect(inferred, `with ${threat.source} selected the fleet's inferred position has no caption`).toBeVisible();
});

test("reply.json: a reply sphere is in flight", async ({ page, lang }, testInfo) => {
  await open(page, "", lang);
  await importSave(page, join(FIXTURES_DIR, "reply.json"));
  await atRest(page);
  const view = await state(page);
  expect(view.generation).toBe(fixtureGeneration("reply.json"));

  const spheres = await page.evaluate(() => window.__losMap?.spheres() ?? []);
  expect(spheres.filter((s) => s.kind === "reply").length, "no reply sphere in the scene").toBeGreaterThan(0);
  await page.screenshot({ path: testInfo.outputPath("reply.png"), fullPage: true });

  const handed = await handOver(page);
  expect(handed.to).toBe(view.generation + 1);
  await atRest(page);
  await page.screenshot({ path: testInfo.outputPath("reply-next-generation.png"), fullPage: true });
});

test("gameover.json: a finished run opens its report and offers no way forward", async ({ page, lang }, testInfo) => {
  await open(page, "", lang);
  await importSave(page, join(FIXTURES_DIR, "gameover.json"));
  await atRest(page);

  const view = await state(page);
  expect(view.game_over).toBe(true);
  // Nothing is pressed: a finished game opens the final report on its own.
  const report = byId(page, "summary");
  await expect(report).toBeVisible();
  await expect(report).not.toBeEmpty();
  expect(await report.evaluate((node) => node.scrollTop), "the report opens at its first line").toBe(0);
  await expect(byId(page, "dialog-close")).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("gameover-report.png"), fullPage: true });
  await page.keyboard.press("Escape");
  await expect(report).toBeHidden();
  // The engine refuses every action now, so the interface offers no hand-over to press.
  await expect(byId(page, "action-advance_generation")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("gameover.png"), fullPage: true });

  // The hotkeys are dead here: nothing they press asks a question or changes the game.
  await page.keyboard.press("Enter");
  await page.keyboard.press("5");
  await page.keyboard.press("1");
  await atRest(page);
  await expect(byId(page, "dialog")).toHaveCount(0);
  const after = await state(page);
  expect(after.generation).toBe(view.generation);
  expect(after.generation_log).toEqual(view.generation_log);
  await expect(page.locator("#app")).toHaveAttribute("data-phase", "main");
});

test("genesis.json: a landed ark's colony is on the map", async ({ page, lang }, testInfo) => {
  await open(page, "", lang);
  await importSave(page, join(FIXTURES_DIR, "genesis.json"));
  await atRest(page);
  const view = await state(page);
  expect(view.generation).toBe(fixtureGeneration("genesis.json"));

  const arks = await page.evaluate(() => window.__losMap?.arks() ?? []);
  expect(arks.length, "no ark in the scene").toBeGreaterThan(0);
  expect(arks.some((a) => a.landed), "no landed colony (stage >= 1) among the arks").toBe(true);
  await page.screenshot({ path: testInfo.outputPath("genesis.png"), fullPage: true });

  const handed = await handOver(page);
  expect(handed.to).toBe(view.generation + 1);
  await atRest(page);
  await page.screenshot({ path: testInfo.outputPath("genesis-next-generation.png"), fullPage: true });
});
