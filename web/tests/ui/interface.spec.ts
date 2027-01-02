/**
 * The interface's own behaviour (DEMO_PLAN 8.5): the language switch, a whole generation by
 * keyboard alone, the hints, the end card, the glossary terms, and that no test id of the
 * contract has gone missing.
 */
import { expect, test } from "@playwright/test";
import { LANGS, atRest, byId, ended, nearestStar, newGame, open, pageErrors, preview, state, tabTo } from "./helpers";

/** DEMO_PLAN 5.4 and 8.2a: what the main screen must offer by test id. */
const ON_THE_MAIN_SCREEN = [
  "region-status",
  "region-dossier",
  "region-ribbon",
  "status-year",
  "status-generation",
  "status-director",
  "gauge-funding",
  "gauge-support",
  "gauge-ap",
  "action-focus_research",
  "action-send_message",
  "action-public_outreach",
  "action-research_tech",
  "action-advance_generation",
  "sheet-open-technology",
  "sheet-open-journal",
  "sheet-open-help",
  "sheet-open-settings",
  "sheet-open-saves",
  "sheet-open-glossary",
  "sheet-open-discoveries",
  "map-home",
  "map-focus",
  "map-solar",
  "map-scale",
  "map-effects",
  "map-list",
] as const;

test("the title carries the assumption line and every way in", async ({ page }) => {
  for (const lang of LANGS) {
    await open(page, `lang=${lang}`);
    for (const id of ["start-demo", "start-seed", "start-new", "start-import", "sheet-open-help", "assumption"]) {
      await expect(byId(page, id), `${lang}: ${id}`).toHaveCount(1);
    }
    await expect(byId(page, "assumption")).toBeVisible();
    await expect(byId(page, "assumption")).not.toBeEmpty();
  }
});

test("a full game starts in the world the player chose, and Help tells that world's assumption", async ({ page }) => {
  await open(page, "lang=en");
  await expect(byId(page, "world-crowded")).toBeChecked();
  const texts = new Set<string>();
  for (const world of ["crowded", "ancient", "rare"]) {
    await byId(page, `world-${world}`).check();
    texts.add(`${await byId(page, "world-note").textContent()} ${await byId(page, "assumption").textContent()}`);
  }
  expect(texts.size, "each world has its own note").toBe(3);
  const assumption = (await byId(page, "assumption").textContent()) ?? "";

  // The choice is an ordinary group of radio buttons: the arrow keys move it.
  await page.keyboard.press("ArrowLeft");
  await expect(byId(page, "world-ancient")).toBeChecked();
  await page.keyboard.press("ArrowRight");
  await expect(byId(page, "world-rare")).toBeChecked();
  await byId(page, "sheet-open-help").click();
  await expect(byId(page, "sheet-help")).toContainText(assumption);
  await expect(byId(page, "assumption-births")).toContainText("330,000");
  await page.keyboard.press("Escape");

  await byId(page, "start-seed").fill("7");
  await byId(page, "start-new").click();
  await expect(page.locator("#app")).toHaveAttribute("data-phase", "opening");
  await byId(page, "action-wow_silent").click();
  await byId(page, "opening-begin").click();
  await expect(page.locator("#app")).toHaveAttribute("data-phase", "main");
  await atRest(page);
  expect((await state(page)).world).toBe("rare");
  await byId(page, "sheet-open-help").click();
  await expect(byId(page, "sheet-help")).toContainText(assumption);

  // The demo is one world whatever was chosen on the title before.
  await open(page, "lang=en");
  await byId(page, "world-rare").check();
  await byId(page, "start-demo").click();
  await expect(page.locator("#app")).toHaveAttribute("data-phase", "opening");
  expect((await state(page)).world).toBe("crowded");
  expect(await pageErrors(page)).toEqual([]);
});

test("no test id of the contract is missing from the main screen", async ({ page }) => {
  await newGame(page, "en");
  for (const id of ON_THE_MAIN_SCREEN) await expect(byId(page, id), id).toBeVisible();
  await page.keyboard.press("BracketRight");
  for (const id of ["dossier-title", "dossier-observed-year"]) await expect(byId(page, id), id).toBeVisible();
  await expect(byId(page, "region-dossier")).toHaveAttribute("data-system", await nearestStar(page));
  expect(await pageErrors(page)).toEqual([]);
});

test("the language switch takes effect at once, without a reload, and is remembered", async ({ page }) => {
  await newGame(page, "en");
  const app = page.locator("#app");
  await expect(app).toHaveAttribute("data-lang", "en");
  const before = await byId(page, "status-generation").textContent();

  await byId(page, "sheet-open-settings").click();
  const language = byId(page, "setting-language");
  await expect(language).toHaveAttribute("data-value", "en");
  // Which build this is: the version, its commit and the day, the same in every language.
  await expect(byId(page, "game-version")).toHaveText(/^Game version \d+\.\d+\.\d+\+[0-9a-f]{7,} · \d{4}-\d\d-\d\d$/);
  // A marker on the page object: a reload would lose it.
  await page.evaluate(() => ((window as unknown as { stayed: boolean }).stayed = true));
  await language.click();
  await expect(app).toHaveAttribute("data-lang", "ru");
  await expect(language).toHaveAttribute("data-value", "ru");
  await page.keyboard.press("Escape");
  await expect(byId(page, "status-generation")).not.toHaveText(before ?? "");
  expect(await page.evaluate(() => (window as unknown as { stayed?: boolean }).stayed)).toBe(true);
  expect((await state(page)).generation).toBe(1);

  // Remembered: the next visit, with no language in the address, opens in Russian.
  await open(page, "");
  await expect(app).toHaveAttribute("data-lang", "ru");
  expect(await pageErrors(page)).toEqual([]);
});

test("a whole generation by keyboard only: select, observe, transmit, hand over, confirm", async ({ page }) => {
  await open(page, "seed=1&lang=en");
  const app = page.locator("#app");
  await expect(app).toHaveAttribute("data-phase", "opening");

  // The 1977 decision: Tab reaches the two answers (past the glossary terms on the way),
  // every stop shows a focus ring, and Enter takes the focused answer.
  await tabTo(page, "action-wow_reply");
  await tabTo(page, "action-wow_silent");
  await page.keyboard.press("Enter");
  await expect(byId(page, "opening-begin")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(app).toHaveAttribute("data-phase", "main");
  await atRest(page);

  const start = await state(page);
  const nearest = await nearestStar(page);
  await page.keyboard.press("BracketRight");
  await expect(byId(page, "region-dossier")).toHaveAttribute("data-system", nearest);

  await page.keyboard.press("Digit1");
  await expect.poll(async () => (await state(page)).generation_log.map((entry) => entry.action)).toEqual(["focus_research"]);

  await page.keyboard.press("Digit2");
  const letter = byId(page, "dialog-text");
  await expect(letter).toBeFocused();
  await page.keyboard.type("Hello");
  await page.keyboard.press("Control+Enter");
  await expect
    .poll(async () => (await state(page)).generation_log.map((entry) => entry.action))
    .toEqual(["focus_research", "send_message"]);
  const sent = (await state(page)).systems.find((system) => system.name === nearest)!.messages_sent.at(-1)!;
  expect(sent.text).toBe("Hello");

  await page.keyboard.press("Enter");
  await expect(byId(page, "dialog-confirm")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(app).toHaveAttribute("data-generation", String(start.generation + 1));
  expect(await pageErrors(page)).toEqual([]);
});

test("each hint is shown once, in its moment, and all of them can be switched off", async ({ page }) => {
  await newGame(page, "en");
  const hint = byId(page, "hint");
  await expect(hint).toHaveAttribute("data-hint", "select");

  await page.keyboard.press("BracketRight");
  await expect(hint).toHaveAttribute("data-hint", "observed");
  // The year in it is the engine's own: the year this light left the star.
  const nearest = await nearestStar(page);
  const star = (await state(page)).systems.find((system) => system.name === nearest)!;
  await expect(hint).toContainText(String(star.observed_year));
  await byId(page, "hint-dismiss").click();
  await expect(hint).toHaveCount(0);

  // Deselect and select again: neither of the two comes back.
  await page.keyboard.press("Escape");
  await expect(byId(page, "region-dossier")).toHaveAttribute("data-system", "");
  await expect(hint).toHaveCount(0);
  await page.keyboard.press("BracketRight");
  await expect(hint).toHaveCount(0);

  // The first transmission brings the reply window's hint.
  await page.keyboard.press("Digit2");
  await byId(page, "dialog-confirm").click();
  await expect(hint).toHaveAttribute("data-hint", "reply_window");
  const sent = (await state(page)).systems.flatMap((system) => system.messages_sent)[0]!;
  await expect(hint).toContainText(String(sent.expected_reply_year));

  // Off in settings: nothing more is shown; "again" brings them back from the first.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await byId(page, "sheet-open-settings").click();
  await byId(page, "setting-hints").click();
  await expect(byId(page, "setting-hints")).toHaveAttribute("data-value", "off");
  await page.keyboard.press("Escape");
  await expect(hint).toHaveCount(0);
});

test("the Light Ribbon shows a transmission's three dates, and the dossier says the same years", async ({ page }) => {
  await newGame(page, "en");
  await page.keyboard.press("BracketRight");
  await page.keyboard.press("Digit2");
  await byId(page, "dialog-confirm").click();
  await expect.poll(async () => (await state(page)).generation_log.length).toBe(1);
  const view = await state(page);
  const star = view.systems.find((system) => system.messages_sent.length > 0)!;
  const sent = star.messages_sent[0]!;
  const item = (kind: string): string => `[data-testid="ribbon-item"][data-kind="${kind}"][data-system=${JSON.stringify(star.name)}]`;
  await expect(page.locator(item("message"))).toBeVisible();
  await expect(page.locator(`${item("reply-window")}[data-year="${sent.expected_reply_year}"]`)).toBeVisible();
  await expect(byId(page, "dossier-reply-window")).toContainText(String(sent.expected_reply_year));
  // `all_clear_year` arrives with the engine's new date fields; without the field there is no row.
  if (sent.all_clear_year !== undefined) {
    await expect(byId(page, "dossier-all-clear")).toContainText(String(sent.all_clear_year));
  } else {
    await expect(byId(page, "dossier-all-clear")).toHaveCount(0);
  }
  // A mark on the ribbon selects its star; "," and "." walk the marks.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Period");
  await expect(page.locator('[data-testid="ribbon-item"]').first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(byId(page, "region-dossier")).toHaveAttribute("data-system", star.name);
});

test("the end card lists what is still in flight, oldest first, with the assumption line", async ({ page }) => {
  for (const lang of LANGS) {
    await newGame(page, lang);
    const last = ended(await state(page));
    await preview(page, last);
    await expect(page.locator("#app")).toHaveAttribute("data-demo-ended", "true");
    const card = byId(page, "end-card");
    await expect(card).toBeVisible();
    const shown = await byId(page, "end-card-item").evaluateAll((els) =>
      els.map((el) => ({ kind: (el as HTMLElement).dataset["kind"], year: Number((el as HTMLElement).dataset["year"]) })),
    );
    expect(shown.map((item) => item.year)).toEqual([2302, 2302, 2320, 2402, 3777]);
    expect(shown.map((item) => item.kind).sort()).toEqual(["all_clear", "fleet", "message", "reply_window", "wow_reply"]);
    await expect(byId(page, "end-card-follow")).toBeVisible();
    await expect(card.locator('[data-testid="assumption"]')).toBeVisible();
    // Nothing more can be handed over, and nothing under the card answers a key.
    await expect(byId(page, "action-advance_generation")).toHaveCount(0);
    await page.keyboard.press("Digit1");
    expect((await state(page)).generation).toBe(13);
    const box = (await card.boundingBox())!;
    const view = page.viewportSize()!;
    expect(box.y + box.height, `${lang}: the end card is cut off`).toBeLessThanOrEqual(view.height + 0.5);
    expect(await pageErrors(page)).toEqual([]);
  }
});

test("a glossary term explains itself on hover, on keyboard focus and on tap", async ({ page }) => {
  await newGame(page, "en");
  const glossary = await page.evaluate(() => document.querySelectorAll(".term").length);
  test.skip(glossary === 0, "the glossary of this build is empty: there is no term on screen to press");
  const term = page.locator('[data-testid="region-status"] .term').first();
  const tip = page.locator('[role="tooltip"]');
  await term.hover();
  await expect(tip).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(tip).toHaveCount(0);
  await term.focus();
  await expect(tip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tip).toHaveCount(0);
  await term.click();
  await expect(tip).toBeVisible();
  await term.click();
  await expect(tip, "a second click puts it away").toHaveCount(0);
  await term.click();
  await expect(tip).toBeVisible();
  const box = (await tip.boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  // The glossary sheet lists every entry and can be searched.
  await page.keyboard.press("Escape");
  await byId(page, "sheet-open-glossary").click();
  const entries = byId(page, "glossary-entry");
  const all = await entries.count();
  expect(all).toBeGreaterThan(0);
  const first = (await entries.first().getAttribute("data-term"))!;
  await byId(page, "glossary-search").fill((await entries.first().locator("dt").textContent()) ?? first);
  expect(await entries.count()).toBeLessThanOrEqual(all);
  await expect(page.locator(`[data-testid="glossary-entry"][data-term="${first}"]`)).toBeVisible();
});

test("a passing notice never lies over an open sheet", async ({ page }) => {
  for (const [width, height] of [[1920, 1080], [1280, 720], [1280, 800]] as const) {
    await page.setViewportSize({ width, height });
    await newGame(page, "ru");
    await page.keyboard.press("KeyS");
    await expect(byId(page, "toast")).toBeVisible();
    await page.keyboard.press("KeyJ");
    await expect(byId(page, "sheet-journal")).toBeVisible();
    const sheet = (await byId(page, "sheet-journal").boundingBox())!;
    const toast = (await byId(page, "toast").boundingBox())!;
    const dossier = (await byId(page, "region-dossier").boundingBox())!;
    expect(toast.x, `${width}x${height}`).toBeGreaterThanOrEqual(sheet.x + sheet.width);
    expect(toast.x + toast.width, `${width}x${height}`).toBeLessThanOrEqual(dossier.x);
  }
});

test("the two scales stand in the programme, and in the dossier once it names a stage", async ({ page }) => {
  await newGame(page, "en");
  const star = await nearestStar(page);
  const seen = async (stage?: string): Promise<void> => {
    const view = await state(page);
    const systems = view.systems.map((one) => (one.name === star && stage ? { ...one, knowledge: 90, description: stage, description_key: "dossier.full", description_params: { stage } } : one));
    await preview(page, { ...view, systems }, { select: star });
  };
  await seen("INTERSTELLAR");
  await expect(byId(page, "scales-theirs")).toContainText("the nucleus of the atom");
  await expect(byId(page, "scales-theirs")).toContainText("1.2 · 100 times what a planet takes");
  await byId(page, "sheet-open-programme").click();
  await expect(byId(page, "scales-ours")).toContainText("a planet takes 1,100 times more");
  await page.keyboard.press("Escape");
  await newGame(page, "en");
  await page.keyboard.press("BracketRight");
  await expect(byId(page, "dossier-title")).toBeVisible();
  await expect(byId(page, "scales-theirs"), "nobody has studied this star yet").toHaveCount(0);
  expect(await pageErrors(page)).toEqual([]);
});
