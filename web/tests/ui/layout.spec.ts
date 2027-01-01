/**
 * L4, the layout check (DEMO_PLAN section 6): with `lang=en` and `lang=ru`, at 1920x1080,
 * 1280x800 and 1280x720, there is no horizontal scroll, the three regions do not intersect,
 * no `[data-fit]` element is wider than its box, and no engine sentence is on screen in
 * English for want of a reference.
 */
import { expect, type Page, test } from "@playwright/test";
import { LANGS, SIZES, atRest, byId, loadFixture, nearestStar, open, pageErrors, state } from "./helpers";

const REGIONS = ["region-status", "region-dossier", "region-ribbon"] as const;
const SHEETS = ["technology", "journal", "programme", "saves", "settings", "glossary", "discoveries", "help"] as const;

/** The ones the title opens too, before there is a game. */
const TITLE_SHEETS = ["help", "settings", "glossary"] as const;

/** Under the width of the compact layout (src/ui/compact.ts), which phone.spec.ts is about. */
const NARROW = { width: 900, height: 900 };
/** The title also in a nearly square window: half of a large screen. */
const TITLE_SIZES = [...SIZES, { width: 1026, height: 965 }, NARROW];

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function intersect(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

async function expectNoSidewaysScroll(page: Page, where: string): Promise<void> {
  const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
  expect(widths.scroll, `${where}: the page scrolls sideways (${widths.scroll} > ${widths.inner})`).toBeLessThanOrEqual(widths.inner);
}

/** Every `[data-fit]` element holds its text: nothing in it is wider than its box. */
async function expectFits(page: Page, where: string): Promise<void> {
  const tight = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[data-fit]")]
      .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
      .map((el) => `${el.dataset["testid"] ?? el.className}: ${el.scrollWidth} > ${el.clientWidth}`),
  );
  expect(tight, `${where}: text wider than its box`).toEqual([]);
}

async function expectRegionsApart(page: Page, where: string): Promise<void> {
  const boxes: Box[] = [];
  for (const region of REGIONS) {
    const box = await byId(page, region).boundingBox();
    expect(box, `${where}: ${region} has no box`).not.toBeNull();
    boxes.push(box!);
    const view = page.viewportSize()!;
    expect(box!.x, `${where}: ${region} starts left of the window`).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width, `${where}: ${region} ends right of the window`).toBeLessThanOrEqual(view.width + 0.5);
    expect(box!.y + box!.height, `${where}: ${region} ends below the window`).toBeLessThanOrEqual(view.height + 0.5);
  }
  for (let a = 0; a < boxes.length; a += 1) {
    for (let b = a + 1; b < boxes.length; b += 1) {
      expect(intersect(boxes[a]!, boxes[b]!), `${where}: ${REGIONS[a]} and ${REGIONS[b]} intersect`).toBe(false);
    }
  }
}

/**
 * Nothing but the sheet is readable where the sheet lies. The map's captions are left out: on
 * the main screen they are under the sheet's scrim, which is solid there.
 */
async function expectSheetAlone(page: Page, sheet: string, where: string): Promise<void> {
  const under = await page.evaluate((testid) => {
    const panel = document.querySelector<HTMLElement>(`[data-testid="${testid}"]`)!;
    const box = panel.getBoundingClientRect();
    const found: string[] = [];
    const walker = document.createTreeWalker(document.querySelector("#app")!, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node.textContent ?? "").trim();
      const owner = node.parentElement!;
      if (!text || panel.contains(owner) || owner.closest(".star-map-labels, [aria-hidden='true']")) continue;
      if (!owner.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const hit = [...range.getClientRects()].some(
        (r) => r.width > 1 && r.height > 1 && r.left < box.right && box.left < r.right && r.top < box.bottom && box.top < r.bottom,
      );
      if (hit) found.push(text.slice(0, 60));
    }
    return found;
  }, sheet);
  expect(under, `${where}: text shows through ${sheet}`).toEqual([]);
}

/** The ribbon's own rule: two captions that are drawn never overlap. */
async function expectCaptionsApart(page: Page, where: string): Promise<void> {
  const overlaps = await page.evaluate(() => {
    const drawn = [...document.querySelectorAll<HTMLElement>('[data-testid="ribbon-item"][data-folded="false"] .ribbon-cap')].map((el) =>
      el.getBoundingClientRect(),
    );
    const found: string[] = [];
    for (let a = 0; a < drawn.length; a += 1) {
      for (let b = a + 1; b < drawn.length; b += 1) {
        const [p, q] = [drawn[a]!, drawn[b]!];
        if (p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom) found.push(`${a} and ${b}`);
      }
    }
    return found;
  });
  expect(overlaps, `${where}: ribbon captions overlap`).toEqual([]);
}

for (const lang of LANGS) {
  for (const size of SIZES) {
    const where = `${lang} ${size.width}x${size.height}`;

    test(`${where}: the three regions hold, on every fixture, with and without a dossier`, async ({ page }) => {
      await page.setViewportSize(size);
      await open(page, `lang=${lang}`);
      for (const fixture of ["threat", "reply", "skychange", "genesis"]) {
        await loadFixture(page, fixture);
        for (const selected of [false, true]) {
          if (selected) {
            await page.keyboard.press("BracketRight");
            await expect(byId(page, "region-dossier")).toHaveAttribute("data-system", await nearestStar(page));
            await atRest(page);
          }
          const moment = `${where}, ${fixture}${selected ? ", a star selected" : ""}`;
          await expectRegionsApart(page, moment);
          await expectNoSidewaysScroll(page, moment);
          await expectFits(page, moment);
          await expectCaptionsApart(page, moment);
        }
      }
      expect(await pageErrors(page)).toEqual([]);
    });

    test(`${where}: every sheet and the handover hold their text`, async ({ page }) => {
      await page.setViewportSize(size);
      await open(page, `lang=${lang}`);
      await loadFixture(page, "threat");
      for (const sheet of SHEETS) {
        await byId(page, `sheet-open-${sheet}`).click();
        await expect(byId(page, `sheet-${sheet}`)).toBeVisible();
        const box = (await byId(page, `sheet-${sheet}`).boundingBox())!;
        expect(box.x + box.width, `${where}: sheet-${sheet} ends right of the window`).toBeLessThanOrEqual(size.width + 0.5);
        await expectNoSidewaysScroll(page, `${where}, sheet ${sheet}`);
        await expectFits(page, `${where}, sheet ${sheet}`);
        await expectSheetAlone(page, `sheet-${sheet}`, where);
        await page.keyboard.press("Escape");
        await expect(byId(page, `sheet-${sheet}`)).toHaveCount(0);
      }
      await byId(page, "action-advance_generation").click();
      const dialog = byId(page, "dialog");
      await expect(dialog).toBeVisible();
      const box = (await dialog.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(size.width + 0.5);
      expect(box.y + box.height, `${where}: the handover does not fit the window`).toBeLessThanOrEqual(size.height + 0.5);
      await expectNoSidewaysScroll(page, `${where}, handover`);
      expect(await pageErrors(page)).toEqual([]);
    });
  }

  for (const size of TITLE_SIZES) {
    const where = `${lang} ${size.width}x${size.height}`;

    test(`${where}: a sheet opened from the title stands alone`, async ({ page }) => {
      await page.setViewportSize(size);
      await open(page, `lang=${lang}`);
      for (const sheet of TITLE_SHEETS) {
        await byId(page, `sheet-open-${sheet}`).click();
        const panel = byId(page, `sheet-${sheet}`);
        await expect(panel).toBeVisible();
        const box = (await panel.boundingBox())!;
        expect([box.y, box.height], `${where}: sheet-${sheet} does not fill the window's height`).toEqual([0, size.height]);
        await expectSheetAlone(page, `sheet-${sheet}`, `${where}, title`);
        await expectNoSidewaysScroll(page, `${where}, title, sheet ${sheet}`);
        await expectFits(page, `${where}, title, sheet ${sheet}`);
        await byId(page, "sheet-close").click();
        await expect(byId(page, "start-demo")).toBeVisible();
      }
      expect(await pageErrors(page)).toEqual([]);
    });
  }

  test(`${lang}: in a narrow window the hint has its own row and covers nothing`, async ({ page }) => {
    await page.setViewportSize(NARROW);
    await open(page, `lang=${lang}`);
    await loadFixture(page, "threat");
    const hint = (await byId(page, "hint").boundingBox())!;
    for (const other of ["region-status", "scene-canvas", "tabs"]) {
      const box = (await byId(page, other).boundingBox())!;
      expect(intersect(hint, box), `${lang}: the hint lies over ${other}`).toBe(false);
    }
    await byId(page, "menu-open").click({ timeout: 10_000 });
    await byId(page, "sheet-open-technology").click({ timeout: 10_000 });
    await expect(byId(page, "sheet-technology")).toBeVisible();
    expect(await pageErrors(page)).toEqual([]);
  });

  test(`${lang}: no engine text is on screen without its reference`, async ({ page }) => {
    await open(page, `lang=${lang}`);
    await loadFixture(page, "threat");
    await page.keyboard.press("BracketRight");
    await atRest(page);
    const view = await state(page);
    const english = await page.evaluate(() =>
      [...document.querySelectorAll("[data-i18n-fallback]")].map((el) => (el.textContent ?? "").trim().slice(0, 80)),
    );
    expect(english, `generation ${view.generation}: engine sentences shown in English for want of a key`).toEqual([]);
  });
}
