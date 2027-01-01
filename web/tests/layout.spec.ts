/**
 * The main screen at the sizes a player may have: nothing ever forces the page to scroll
 * sideways, the map keeps a size it can be read at, and long engine text (the analyst's
 * briefing) wraps inside the journal instead of pushing it wider.
 *
 * The interface's own layout rules - the three regions not meeting, text that must not grow -
 * are tests/ui/layout.spec.ts (check L4); this spec is about the page as a whole.
 */
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { atRest, byId, handOver, importSave, newGame, open, openSheet } from "../scripts/e2e/driver";
import { expect, test } from "../scripts/e2e/fixtures";

const FIXTURES_DIR = join(import.meta.dirname, "fixtures");

/** `document.documentElement.scrollWidth <= innerWidth`: nothing forces horizontal scrolling. */
async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    overflow.scrollWidth,
    `scrollWidth ${overflow.scrollWidth} > innerWidth ${overflow.innerWidth}`,
  ).toBeLessThanOrEqual(overflow.innerWidth);
}

/** The element's box lies inside the viewport's width: none of it is cut off at a side. */
async function expectWithinWidth(page: Page, testid: string): Promise<void> {
  const box = await byId(page, testid).first().boundingBox();
  expect(box, `${testid} has no layout box`).not.toBeNull();
  const width = page.viewportSize()!.width;
  expect(box!.x, `${testid} starts left of the page`).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, `${testid} ends right of the page`).toBeLessThanOrEqual(width + 0.5);
}

for (const size of [
  { width: 1280, height: 800 },
  { width: 1024, height: 700 },
  { width: 800, height: 1000 },
]) {
  test(`${size.width}x${size.height}: nothing overflows, the map and the status are whole`, async ({
    page,
    lang,
  }, testInfo) => {
    await page.setViewportSize(size);
    await open(page, "", lang);
    await newGame(page, 1);
    await atRest(page);

    await expect(byId(page, "region-status")).toBeVisible();
    await expectWithinWidth(page, "region-status");
    const canvas = byId(page, "scene-canvas");
    await expect(canvas).toBeVisible();
    await expectWithinWidth(page, "scene-canvas");
    const map = (await canvas.boundingBox())!;
    if (size.width < 1000) {
      // Narrow: the map comes first, and keeps a block worth reading instead of a sliver.
      const status = (await byId(page, "region-status").boundingBox())!;
      expect(map.y, "the status region sits above the map and pushes it down").toBeLessThanOrEqual(status.y + 0.5);
      expect(map.height).toBeGreaterThanOrEqual(320);
      expect(map.width / map.height, "the map is taller than it is wide").toBeGreaterThan(1.0);
    } else {
      expect(map.width).toBeGreaterThan(380);
      expect(map.height).toBeGreaterThan(380);
    }

    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath(`layout-${size.width}.png`), fullPage: true });
  });
}

/**
 * `skychange.json` (`scripts/make_web_fixtures.py`) is an idle-generations save: handing over
 * from it raises the mission analyst's briefing - a fixed-width, multi-line report with
 * "====" rulers. That is exactly the long unbroken text that used to overflow the journal.
 */
for (const size of [
  { width: 1280, height: 800 },
  { width: 1024, height: 700 },
]) {
  test(`${size.width}x${size.height}: the briefing's long lines do not overflow the journal`, async ({
    page,
    lang,
  }, testInfo) => {
    await page.setViewportSize(size);
    await open(page, "", lang);
    await importSave(page, join(FIXTURES_DIR, "skychange.json"));

    const handed = await handOver(page);
    // The briefing is what exercises the wrapping, so the hand-over must have raised it.
    expect(
      handed.answered.some((answer) => answer.includes("briefing")),
      `no briefing among [${handed.answered.join(", ")}]`,
    ).toBe(true);
    await atRest(page);

    const journal = await openSheet(page, "journal");
    await expect(journal).toBeVisible();
    // Nothing in the journal is wider than the box it sits in: not the journal itself, and
    // not a list inside it that would quietly grow a sideways scrollbar of its own.
    const widest = await journal.evaluate((root) => {
      let worst = { by: 0, what: "" };
      for (const el of [root, ...root.querySelectorAll("*")]) {
        if (el.clientWidth === 0) continue;
        const by = el.scrollWidth - el.clientWidth;
        if (by > worst.by) worst = { by, what: `<${el.tagName.toLowerCase()} class="${el.className}">` };
      }
      return worst;
    });
    expect(widest.by, `${widest.what} in the journal is ${widest.by}px wider than its box`).toBeLessThanOrEqual(0);

    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath(`journal-${size.width}.png`), fullPage: true });
  });
}
