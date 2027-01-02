/**
 * The compact layout (src/ui/compact.ts): a phone upright and on its side, a small phone and a
 * tablet held upright, by touch alone. Nothing scrolls sideways, every button is large enough
 * for a finger and is not covered, and the first letter can be sent without a keyboard.
 */
import { expect, type Page, test } from "@playwright/test";
import { LANGS, atRest, byId, loadFixture, open, pageErrors } from "./helpers";

test.use({ hasTouch: true, isMobile: true, deviceScaleFactor: 1 });

const SCREENS = [
  { name: "phone", width: 390, height: 844 },
  { name: "small phone", width: 360, height: 640 },
  { name: "phone on its side", width: 844, height: 390 },
  { name: "tablet", width: 820, height: 1180 },
] as const;
const FINGER = 48;
const SHEETS = ["technology", "journal", "programme", "saves", "settings", "glossary", "discoveries", "help"] as const;

async function expectHandy(page: Page, where: string): Promise<void> {
  const found = await page.evaluate((finger) => {
    const problems: string[] = [];
    const side = document.documentElement.scrollWidth - window.innerWidth;
    if (side > 0) problems.push(`the page is ${side} px wider than the window`);
    for (const el of document.querySelectorAll<HTMLElement>("[data-fit]")) {
      if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) problems.push(`${el.className} does not hold its text`);
    }
    for (const el of document.querySelectorAll<HTMLElement>("button:not(.term, .reply-toggle)")) {
      if (!el.checkVisibility({ visibilityProperty: true })) continue;
      const box = el.getBoundingClientRect();
      const name = el.dataset["testid"] ?? el.className;
      if (box.height < finger) problems.push(`${name} is ${Math.round(box.height)} px high`);
      if (box.left < 0 || box.right > window.innerWidth + 0.5) problems.push(`${name} leaves the window`);
    }
    return problems;
  }, FINGER);
  expect(found, where).toEqual([]);
}

/** Opens a sheet through the menu and waits for it. */
async function openFromMenu(page: Page, testid: string): Promise<void> {
  await byId(page, "menu-open").tap({ timeout: 10_000 });
  await byId(page, testid).tap({ timeout: 10_000 });
}

for (const lang of LANGS) {
  for (const screen of SCREENS) {
    const where = `${lang}, ${screen.name}`;
    const size = { width: screen.width, height: screen.height };

    test(`${where}: from the title to the first letter, by touch`, async ({ page }) => {
      await page.setViewportSize(size);
      await open(page, `lang=${lang}`);
      await expectHandy(page, `${where}, title`);
      await byId(page, "start-demo").tap();
      await byId(page, "action-wow_reply").tap();
      await expectHandy(page, `${where}, the 1977 letter`);
      await byId(page, "opening-option").first().tap();
      // The letter is read before it goes, and it is the letter that goes.
      const letter = (await byId(page, "opening-text").innerText()).trim();
      expect(letter.length).toBeGreaterThan(100);
      await expectHandy(page, `${where}, the letter to send`);
      await byId(page, "opening-send").tap();
      await expect(page.locator(".opening .scene-quote")).toHaveText(letter);
      await byId(page, "opening-begin").tap();
      await atRest(page);
      await expectHandy(page, `${where}, sky`);

      // The star the first minute names, tapped on the sky, then its own tab.
      await page.locator('[data-testid="star-label"][data-star="Alpha Centauri"]').tap();
      await expect(byId(page, "sky-strip")).toHaveAttribute("data-system", "Alpha Centauri");
      await byId(page, "sky-strip-open").tap({ timeout: 10_000 });
      await expect(byId(page, "region-dossier")).toHaveAttribute("data-system", "Alpha Centauri");
      await expectHandy(page, `${where}, star`);
      await byId(page, "action-send_message").tap({ timeout: 10_000 });
      await expectHandy(page, `${where}, letter`);
      await byId(page, "dialog-confirm").tap({ timeout: 10_000 });

      // What is on its way is a list; a row of it opens the star.
      await byId(page, "tab-flight").tap({ timeout: 10_000 });
      const rows = byId(page, "ribbon-item");
      await expect(rows.first()).toHaveAttribute("data-system", "Alpha Centauri");
      const years = await rows.evaluateAll((all) => all.map((row) => Number((row as HTMLElement).dataset["year"])));
      expect(years).toEqual([...years].sort((a, b) => a - b));
      expect(years, "the reply of 1977 is far off and still listed").toContain(3777);
      await expectHandy(page, `${where}, in flight`);
      await rows.first().tap();
      await expect(byId(page, "tab-star")).toHaveAttribute("aria-current", "page");

      await byId(page, "tab-earth").tap();
      await expect(byId(page, "programme-title")).toBeVisible();
      await expect(byId(page, "action-send_message"), "no verb acts on a star that is out of sight").toHaveCount(0);
      await byId(page, "action-advance_generation").tap({ timeout: 10_000 });
      await expectHandy(page, `${where}, handover`);
      await byId(page, "dialog-close").tap();

      // The Solar System and the way back, which has no key here.
      await openFromMenu(page, "map-solar");
      await expect(byId(page, "tab-sky")).toHaveAttribute("aria-current", "page");
      await atRest(page);
      await byId(page, "sky-back").tap({ timeout: 10_000 });
      await expect(byId(page, "scene-canvas")).toHaveAttribute("data-zoom", "neighbourhood");
      expect(await pageErrors(page)).toEqual([]);
    });

    test(`${where}: a game under threat, every sheet`, async ({ page }) => {
      await page.setViewportSize(size);
      await open(page, `lang=${lang}`);
      await loadFixture(page, "threat");
      await expect(byId(page, "tab-flight")).toHaveAttribute("data-alert", "true");
      await byId(page, "tab-flight").tap();
      await page.locator('[data-testid="ribbon-item"][data-kind="fleet"]').first().tap();
      await expect(byId(page, "action-defend")).toBeVisible();
      await expectHandy(page, `${where}, star under threat`);
      const text = (await page.locator(".dossier-scroll").boundingBox())!;
      expect(text.height, `${where}: the verbs leave no room for the dossier`).toBeGreaterThan(size.height * 0.25);
      for (const sheet of SHEETS) {
        await openFromMenu(page, `sheet-open-${sheet}`);
        await expect(byId(page, `sheet-${sheet}`)).toBeVisible();
        await expectHandy(page, `${where}, sheet ${sheet}`);
        await byId(page, sheet === "technology" ? "dialog-close" : "sheet-close").tap();
        await expect(byId(page, `sheet-${sheet}`)).toHaveCount(0);
      }
      expect(await pageErrors(page)).toEqual([]);
    });
  }
}

test("an explanation opened by a tap is closed by a tap: on the word, on itself, anywhere else", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "lang=ru");
  await byId(page, "start-demo").tap();
  const terms = page.locator(".opening .term");
  const tip = page.locator('[role="tooltip"]');
  await terms.first().tap();
  await expect(tip).toBeVisible();
  await terms.first().tap();
  await expect(tip, "a second tap on the word").toHaveCount(0);

  await terms.first().tap();
  await tip.tap();
  await expect(tip, "a tap on the explanation").toHaveCount(0);

  await terms.first().tap();
  await expect(tip).toBeVisible();
  await page.locator(".opening-title").tap();
  await expect(tip, "a tap on plain text").toHaveCount(0);

  // Another word: its explanation replaces the one on screen.
  await terms.first().tap();
  const first = await tip.innerText();
  await terms.last().tap();
  await expect(tip).toHaveCount(1);
  expect(await tip.innerText()).not.toBe(first);
  await page.locator(".opening").evaluate((el) => el.dispatchEvent(new Event("scroll")));
  await expect(tip, "the page scrolled away from under it").toHaveCount(0);
  await expect(page.locator("#app")).toHaveAttribute("data-phase", "opening");
  expect(await pageErrors(page)).toEqual([]);
});

test("an empty letter cannot be sent from the page for one's own words", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "lang=ru");
  await byId(page, "start-demo").tap();
  await byId(page, "action-wow_reply").tap();
  await page.locator('[data-testid="opening-option"][data-option="custom"]').tap();
  await expect(byId(page, "opening-send")).toBeDisabled();
  await page.locator(".scene textarea").fill("Мы здесь.");
  await byId(page, "opening-send").tap();
  await expect(page.locator(".opening .scene-quote")).toHaveText("Мы здесь.");
});

test("a window that grows past the compact width shows the three regions again", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await open(page, "lang=en");
  await loadFixture(page, "threat");
  await expect(byId(page, "tabs")).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(byId(page, "tabs")).toHaveCount(0);
  for (const region of ["region-status", "region-dossier", "region-ribbon"]) await expect(byId(page, region)).toBeVisible();
  expect(await pageErrors(page)).toEqual([]);
});
