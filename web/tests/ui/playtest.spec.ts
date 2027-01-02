/**
 * What the first playtest asked for: what a point buys and where it went,
 * what can be researched and why the rest cannot, what an achievement is, and a way from a
 * star to its system, as far as astronomy knows it in the year on the clock.
 */
import { expect, type Page, test } from "@playwright/test";
import { selectStar } from "../../scripts/e2e/driver";
import { LANGS, atRest, byId, loadFixture, newGame, open, pageErrors, preview, state } from "./helpers";

/** The name over the open system: a star's own, "" for the Solar System; null with none open. */
const openedStar = (page: Page): Promise<string | null> =>
  page.evaluate(() => {
    const view = document.querySelector<HTMLElement>('[data-testid="home-title"]')?.closest<HTMLElement>("[data-star]");
    return view?.dataset["on"] === "true" ? (view.dataset["star"] ?? "") : null;
  });

for (const lang of LANGS) {
  test(`${lang}: a talk with the Earth says what it brings, and the point spent is named and can be taken back`, async ({ page }) => {
    await newGame(page, lang);
    const before = await state(page);
    const promised = before.actions.find((spec) => spec.id === "public_outreach")!.support_gain!;
    await expect(byId(page, "action-public_outreach").locator(".act-note")).toContainText(String(Math.round(before.status.public_support) + promised));
    await expect(byId(page, "budget")).toHaveAttribute("data-left", String(before.status.action_points));

    await byId(page, "action-public_outreach").click();
    await page.locator('[data-testid="dialog-option"][data-value="careful"]').click();
    await expect(byId(page, "budget")).toHaveAttribute("data-left", String(before.status.action_points - 1));
    await expect(byId(page, "budget").locator(".budget-spent")).toBeVisible();
    expect(Math.floor((await state(page)).status.public_support - before.status.public_support)).toBe(promised);

    await page.keyboard.press("]");
    await byId(page, "budget-undo").click();
    await expect(byId(page, "budget")).toHaveAttribute("data-left", String(before.status.action_points));
    expect(await pageErrors(page)).toEqual([]);
  });

  test(`${lang}: an offer of peace is sent, and the star says in which year its effect could be seen`, async ({ page }) => {
    await open(page, `seed=1&lang=${lang}`);
    await loadFixture(page, "threat");
    const source = (await state(page)).threats[0]!.source;
    await selectStar(page, source);
    await expect(byId(page, "peace-offered")).toHaveCount(0);
    await byId(page, "action-defend").click();
    await byId(page, "dialog-option").first().click({ timeout: 10_000 });
    await page.locator('[data-testid="dialog-option"][data-value="diplomacy"]').click({ timeout: 10_000 });
    await expect(byId(page, "peace-offered")).toBeVisible();
    const view = await state(page);
    const threat = view.threats.find((one) => one.source === source)!;
    const distance = view.systems.find((one) => one.name === source)!.distance;
    expect(threat.peace_answer_year).toBeGreaterThanOrEqual(view.year + 2 * distance);
    await expect(byId(page, "peace-offered")).toContainText(String(threat.peace_answer_year));
    if (process.env["LOS_SHOT"]) await page.screenshot({ path: `${process.env["LOS_SHOT"]}-${lang}.png` });
    expect(await pageErrors(page)).toEqual([]);
  });

  test(`${lang}: the research sheet sorts by what can be had now, and every technology opens to its sources`, async ({ page }) => {
    await open(page, `seed=1&lang=${lang}`);
    await loadFixture(page, "look");
    const view = await state(page);
    await byId(page, "action-research_tech").click();
    const ready = byId(page, "tech-ready").locator("[data-tech]");
    const affordable = view.technologies.available.filter((tech) => !tech.locked && tech.cost_now! <= view.status.research_points);
    await expect(ready).toHaveCount(affordable.length);
    await expect(byId(page, "dialog-option"), "only what can be bought has a button").toHaveCount(affordable.length);
    await expect(byId(page, "tech-researched").locator("[data-tech]")).toHaveCount(view.technologies.researched.length);

    const known = byId(page, "tech-researched").locator("[data-tech]").first();
    await known.locator('[data-testid="tech-toggle"]').click();
    await expect(known.locator('[data-testid="tech-details"]')).toBeVisible();
    for (const link of await known.locator(".tech-sources a").all()) await expect(link).toHaveAttribute("href", /^https:/);

    const first = ready.first();
    const id = (await first.getAttribute("data-tech"))!;
    const price = affordable.find((tech) => tech.id === id)!.cost_now!;
    await first.locator('[data-testid="dialog-option"]').click();
    await expect.poll(async () => (await state(page)).technologies.researched.includes(id)).toBe(true);
    expect((await state(page)).status.research_points).toBe(view.status.research_points - price);
    expect(await pageErrors(page)).toEqual([]);
  });

  test(`${lang}: the Sun opens the Solar System, a star its own, and a star from the list leads out again`, async ({ page }) => {
    await open(page, `seed=1&lang=${lang}`);
    await loadFixture(page, "look");
    expect(await openedStar(page)).toBeNull();
    await page.locator('[data-testid="star-label"][data-star="Earth"]').click();
    await expect.poll(() => openedStar(page)).toBe("");
    await expect(page.locator('[data-testid="home-body"][data-body="earth"]')).toHaveCount(1);
    await atRest(page);
    await byId(page, "home-back").click();
    await expect.poll(() => openedStar(page)).toBeNull();
    await atRest(page);

    await byId(page, "map-list").click();
    await page.locator('li:has([data-system="Proxima Centauri"]) [data-testid="star-view"]').click();
    await expect.poll(() => openedStar(page)).toBe("Proxima Centauri");
    await expect(byId(page, "region-dossier")).toHaveAttribute("data-system", "Proxima Centauri");
    await expect(byId(page, "home-body")).toHaveCount(2);
    await atRest(page);

    await byId(page, "map-list").click();
    await page.locator('.choice[data-system="Sirius"]').click();
    await expect.poll(() => openedStar(page)).toBeNull();
    expect(await pageErrors(page)).toEqual([]);
  });
}

for (const lang of LANGS) {
  test(`${lang}: with only the reply of 1977 under way, the ribbon names its year and leads to it`, async ({ page }) => {
    await open(page, `demo=1&lang=${lang}`);
    await byId(page, "action-wow_reply").click();
    await page.locator('[data-testid="opening-option"][data-option="standard"]').click();
    await byId(page, "opening-send").click();
    await byId(page, "opening-begin").click();
    await atRest(page);
    const far = byId(page, "ribbon-item");
    await expect(far).toHaveCount(1);
    await expect(far).toContainText("2177");
    await expect(far).toContainText("3777");
    await far.click();
    await expect(byId(page, "region-dossier")).toHaveAttribute("data-system", (await state(page)).wow.source!);

    // The last handover: no note of the turn before stays over the end card, and the reply is counted.
    // Every point goes into talks with Earth: a programme that only waits is closed before the end.
    const dialogs = ["event-continue", "event-respond", "dialog-option", "dialog-confirm"];
    await expect(async () => {
      for (let press = 0; press < 40 && !(await byId(page, "end-card").isVisible()); press += 1) {
        const points = (await state(page)).status.action_points;
        for (const id of [...dialogs, ...(points > 0 ? ["action-public_outreach"] : []), "action-advance_generation"]) {
          const button = byId(page, id).first();
          if (!(await button.isVisible()) || !(await button.isEnabled())) continue;
          await button.click({ timeout: 2_000 });
          break;
        }
      }
      expect(await byId(page, "end-card").isVisible()).toBe(true);
    }).toPass({ timeout: 90_000, intervals: [50] });
    await expect(byId(page, "end-card")).toContainText(lang === "ru" ? "Ответ на сигнал Wow! отправлен" : "The reply to the Wow! signal went out");
    await expect(byId(page, "toast")).toHaveCount(0);
    expect(await pageErrors(page)).toEqual([]);
  });
}

for (const lang of LANGS) {
  test(`${lang}: a promise to Earth is made on named terms and stays in sight, and a generation without a discovery is priced`, async ({ page }) => {
    await newGame(page, lang);
    const before = await state(page);
    const terms = before.actions.find((spec) => spec.id === "public_outreach")!.pledge!;
    await expect(byId(page, "interest")).toContainText(String(before.public_interest!.quiet_loss));
    await byId(page, "action-public_outreach").click();
    const option = page.locator('[data-testid="dialog-option"][data-value="pledge"]');
    for (const number of [terms.year, terms.loss]) await expect(option).toContainText(String(number));
    await option.click();
    await expect(byId(page, "pledge")).toContainText(String(terms.year));
    const after = await state(page);
    expect(after.public_interest!.pledge).toEqual({ year: terms.year, found: 0, needed: terms.needed });
    // One promise at a time: the next talk asks nothing.
    await byId(page, "action-public_outreach").click();
    await expect(byId(page, "dialog")).toHaveCount(0);
    await expect.poll(async () => (await state(page)).generation_log.length).toBe(2);
    await byId(page, "action-advance_generation").click();
    await expect(byId(page, "dialog").locator('[data-testid="interest"]')).toBeVisible();
    await expect(byId(page, "dialog").locator('[data-testid="pledge"]')).toBeVisible();
    // On a phone the last message lay over the button that hands the post on.
    await expect(byId(page, "toast")).toHaveCount(0);
    expect(await pageErrors(page)).toEqual([]);
  });
}

test("a planet is not on the chart before the year it was found", async ({ page }) => {
  await open(page, "seed=1&lang=en");
  await loadFixture(page, "look");
  const later = await state(page);
  await preview(page, { ...later, year: 2002 }, { select: "Proxima Centauri" });
  await byId(page, "star-view").click();
  await expect.poll(() => openedStar(page)).toBe("Proxima Centauri");
  await expect(byId(page, "home-body")).toHaveCount(0);
  await expect(byId(page, "home-title")).toBeVisible();
  expect(await pageErrors(page)).toEqual([]);
});

test("the journal says what an achievement is for", async ({ page }) => {
  await newGame(page, "en");
  await byId(page, "sheet-open-journal").click();
  const row = page.locator('[data-testid="sheet-journal"] [data-kind="achievement"]').first();
  await expect(row).toBeVisible();
  const { achievement_ids: ids } = await state(page);
  expect(ids!.length).toBeGreaterThan(0);
  await page.screenshot({ path: "test-results/journal.png" });
  expect((await row.innerText()).length, "a name alone explains nothing").toBeGreaterThan(80);
  expect(await pageErrors(page)).toEqual([]);
});

for (const lang of LANGS) {
  test(`${lang}: the register of discoveries shows what is published by this year, how sure it is and where it was read`, async ({ page }) => {
    await newGame(page, lang);
    await byId(page, "sheet-open-discoveries").click();
    const entries = page.locator('[data-testid="discovery"]');
    await expect(entries).toHaveCount(1);
    await byId(page, "sheet-close").click();
    const now = await state(page);
    await preview(page, {
      ...now,
      year: 2027,
      discoveries: [
        ...now.discoveries!,
        { id: "naked_singularity", year: 2026, status: "claimed", in_force: true, probe_report_year: 3427 },
        { id: "six_body_limit", year: 2026, status: "claimed", in_force: false, probe_report_year: null },
      ],
    });
    await byId(page, "sheet-open-discoveries").click();
    await expect(entries).toHaveCount(3);
    const claimed = page.locator('[data-testid="discovery"][data-id="naked_singularity"]');
    await expect(claimed).toContainText(lang === "ru" ? "заявлено" : "claimed");
    await expect(claimed.locator('[data-testid="discovery-probe"]')).toContainText("3427");
    await expect(claimed.locator("a").first()).toHaveAttribute("href", /^https:/);
    await page.screenshot({ path: `test-results/discoveries-${lang}.png` });
    expect(await pageErrors(page)).toEqual([]);
  });
}
