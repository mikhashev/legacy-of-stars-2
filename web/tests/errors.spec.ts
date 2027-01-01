/**
 * Errors. Every spec fails when its page left an error behind (`scripts/e2e/fixtures.ts`
 * reads the console, uncaught exceptions and `window.__los.errors` when the spec ends). This
 * file is about the rest:
 *
 * - that net itself: each kind of failure really lands in it, or "no errors" means nothing;
 * - the paths no other spec walks: every fixture loaded the way `npm run shot` loads it,
 *   every sheet opened, every debug parameter of DEMO_PLAN 5.4.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { atRest, byId, decideWow, newGame, open, phase, state } from "../scripts/e2e/driver";
import { expect, test } from "../scripts/e2e/fixtures";

const FIXTURES_DIR = join(import.meta.dirname, "fixtures");
const FIXTURES = readdirSync(FIXTURES_DIR).filter((name) => name.endsWith(".json")).sort();

test("the net: a console error, an exception, a rejection and two failed requests are all caught", async ({
  page,
  lang,
  errorNet,
}) => {
  await open(page, "", lang);
  expect(await errorNet.all(), "the start screen already has errors").toEqual([]);

  // Each of these is caused on purpose and named here; anything else still fails the spec.
  errorNet.expect(/net-probe/);
  // The browser's own line for the refused fetch below names no address.
  errorNet.expect(/^console: Failed to load resource: net::ERR_UNSAFE_PORT$/);
  await page.evaluate(() => {
    console.error("net-probe: console");
    setTimeout(() => {
      throw new Error("net-probe: uncaught");
    }, 0);
    void Promise.reject(new Error("net-probe: rejection"));
    // Port 1 is one the browser refuses to talk to at all: a failed fetch with no network in it.
    void fetch("http://127.0.0.1:1/net-probe.json").catch(() => {});
    const image = new Image();
    image.src = "net-probe-missing.png";
    document.body.appendChild(image);
  });
  const wanted = [
    /__los: console\.error: net-probe: console/,
    /__los: uncaught: .*net-probe: uncaught/,
    /__los: unhandled rejection: net-probe: rejection/,
    /__los: failed request: .*net-probe\.json/,
    /__los: failed request: .*net-probe-missing\.png/,
    // The browser's own report of the same exception, which needs no hook in the page.
    /pageerror: net-probe: uncaught/,
  ];
  await expect
    .poll(
      async () => {
        const caught = await errorNet.all();
        return wanted.filter((pattern) => !caught.some((line) => pattern.test(line))).map(String);
      },
      { timeout: 15_000 },
    )
    .toEqual([]);
});

test("the net: an address the game cannot honour is reported, not ignored", async ({ page, lang, errorNet }) => {
  errorNet.expect(/select=No Such Star: no such star in this game/);
  await open(page, "seed=1&select=No Such Star", lang);
  await decideWow(page, "silent");
  const caught = await errorNet.all();
  expect(caught.filter((line) => line.includes("select=No Such Star"))).not.toEqual([]);
});

for (const fixture of FIXTURES) {
  test(`${fixture}: loads through __los.load and comes to rest without an error`, async ({ page, lang }, testInfo) => {
    await open(page, "", lang);
    const save = readFileSync(join(FIXTURES_DIR, fixture), "utf-8");
    await page.evaluate((text) => window.__los!.load(text), save);
    await phase(page, "main");
    await atRest(page);

    const wanted = JSON.parse(save) as { generation: number };
    const view = await state(page);
    expect(view.generation).toBe(wanted.generation);
    await expect(page.locator("#app")).toHaveAttribute("data-systems", String(view.systems.length));
    // The scene drew it: the counters a frame is judged by are real numbers.
    const info = await page.evaluate(() => window.__los!.info());
    expect(info.drawCalls, "the scene reported no draw calls").toBeGreaterThan(0);
    testInfo.annotations.push({ type: "drawCalls", description: `${fixture} ${info.drawCalls}` });
    await page.screenshot({ path: testInfo.outputPath(`${fixture}.png`) });
  });
}

test("every sheet on the main screen opens without an error", async ({ page, lang }, testInfo) => {
  await open(page, "", lang);
  await newGame(page, 1);
  await atRest(page);

  const openers = await page
    .locator('[data-testid^="sheet-open-"]')
    .evaluateAll((els) => [...new Set(els.map((el) => (el as HTMLElement).dataset["testid"]!.slice("sheet-open-".length)))]);
  expect(openers, "the main screen offers no sheet at all").not.toEqual([]);

  for (const name of openers) {
    await byId(page, `sheet-open-${name}`).first().click();
    const sheet = byId(page, `sheet-${name}`).first();
    await expect(sheet, `sheet-open-${name} did not open sheet-${name}`).toBeVisible();
    await expect(sheet).not.toBeEmpty();
    await atRest(page);
    await page.screenshot({ path: testInfo.outputPath(`sheet-${name}.png`) });
    await page.keyboard.press("Escape");
    await expect(sheet, `Escape did not close sheet-${name}`).toBeHidden();
    await expect(byId(page, "dialog"), `Escape left sheet-${name} with a dialog open`).toHaveCount(0);
  }
  // The game under the sheets is untouched.
  expect((await state(page)).generation_log).toEqual([]);
});

test("the debug parameters: scene only, reduced effects, mute, a selected star", async ({ page, lang }, testInfo) => {
  await open(page, "seed=1&ui=0&reduce=1&mute=1", lang);
  const app = page.locator("#app");
  // `seed=` skips the start screen.
  await phase(page, "opening");
  expect((await page.evaluate(() => window.__los!.params)).seed).toBe(1);
  await decideWow(page, "silent");
  await atRest(page);
  await expect(app).toHaveAttribute("data-ui", "0");
  await expect(byId(page, "scene-canvas")).toBeVisible();
  // `ui=0`: nothing of the interface is left to see.
  await expect(byId(page, "region-status")).toBeHidden();
  expect(await page.evaluate(() => window.__losMap?.reduced())).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("scene-only.png") });

  const nearest = [...(await state(page)).systems].sort((a, b) => a.distance - b.distance)[0]!;
  await open(page, `seed=1&select=${encodeURIComponent(nearest.name)}`, lang);
  await decideWow(page, "silent");
  await atRest(page);
  await expect(page.locator(`[data-testid="region-dossier"][data-system=${JSON.stringify(nearest.name)}]`)).toBeVisible();
  await expect(app).not.toHaveAttribute("data-ui", "0");
});

test("a file that is no save is refused in the player's language, and the game goes on", async ({ page, lang }) => {
  await open(page, "", lang);
  await newGame(page, 7);
  const before = await state(page);
  const say = (text: string) => page.evaluate((save) => window.__los!.load(save).then(() => "loaded", (e: Error) => e.message), text);
  expect(await say("{")).toBe("this is not a Legacy of Stars save file");
  expect(await say('{"format_version": 1, "program": {}}')).toBe("the save file is damaged");
  expect(await state(page)).toEqual(before);

  await open(page, "", lang);
  await byId(page, "start-import").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("{") });
  const words = lang === "ru" ? "это не файл сохранения игры." : "this is not a Legacy of Stars save file.";
  await expect(page.locator("#app")).toContainText(words);
  await expect(page.locator("#app")).not.toContainText("Traceback");
});
