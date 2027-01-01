/**
 * The Home view in a real browser (DEMO_PLAN 8.4, the stretch): every body of `bodies.ts` is
 * labelled, no two labels intersect, each label carries its distance and the light time that
 * distance implies, a body can be selected, and leaving the view brings the stars back.
 *
 * Read through test ids and `window.__losMap` only, so a language cannot break a check.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Page, expect, test } from "@playwright/test";
import { drawableBodies } from "../../../src/scene/home/bodies";
import { LIGHT_SECONDS_PER_AU } from "../../../src/scene/home/scale";

const FIXTURE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "fixtures", "reply.json"), "utf8");
const BODIES = '[data-testid="home-body"]';
const REGIONS = '[data-testid="region-status"], [data-testid="region-dossier"], [data-testid="region-ribbon"]';

interface Box {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

async function atRest(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      new Promise<boolean>((done) => {
        let calm = 0;
        const frame = (): void => {
          calm = window.__los?.ready ? calm + 1 : 0;
          if (calm >= 3) done(true);
          else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }),
    undefined,
    { timeout: 120_000 },
  );
}

async function openHome(page: Page, lang: string, size: readonly [number, number]): Promise<void> {
  await page.setViewportSize({ width: size[0], height: size[1] });
  await page.goto(`/?lang=${lang}&debug=1&mute=1`);
  await page.waitForFunction(() => window.__los !== undefined, undefined, { timeout: 30_000 });
  await page.waitForFunction(() => document.getElementById("app")?.dataset["ready"] !== "false", undefined, {
    timeout: 120_000,
  });
  await page.evaluate((save) => window.__los!.load(save), FIXTURE);
  await page.waitForFunction(() => window.__losMap !== undefined, undefined, { timeout: 60_000 });
  await atRest(page);
  await page.evaluate(() => window.__losMap!.map.zoomTo("home"));
  await page.waitForFunction(() => window.__losMap!.zoom() === "home", undefined, { timeout: 30_000 });
  await atRest(page);
}

async function boxes(page: Page, selector: string): Promise<Box[]> {
  return page.evaluate((sel) => {
    const out: { name: string; x: number; y: number; w: number; h: number }[] = [];
    for (const element of document.querySelectorAll<HTMLElement>(sel)) {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      if (style.visibility === "hidden" || style.display === "none" || rect.width === 0 || rect.height === 0) continue;
      out.push({ name: element.dataset["body"] ?? element.dataset["testid"] ?? "", x: rect.left, y: rect.top, w: rect.width, h: rect.height });
    }
    return out;
  }, selector);
}

function intersections(a: readonly Box[], b: readonly Box[] = a): string[] {
  const found: string[] = [];
  for (let i = 0; i < a.length; i += 1) {
    for (let j = a === b ? i + 1 : 0; j < b.length; j += 1) {
      const p = a[i]!;
      const q = b[j]!;
      if (p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h) found.push(`${p.name} x ${q.name}`);
    }
  }
  return found;
}

for (const lang of ["en", "ru"]) {
  for (const size of [[1920, 1080], [1280, 800]] as const) {
    test(`the Home view labels every body without a collision: ${lang}, ${size[0]}x${size[1]}`, async ({ page }) => {
      await openHome(page, lang, size);
      await expect(page.locator('[data-testid="scene-canvas"]')).toHaveAttribute("data-zoom", "home");

      const labels = await boxes(page, BODIES);
      const bodies = drawableBodies();
      expect(labels.map((label) => label.name).sort()).toEqual(bodies.map((body) => body.id).sort());
      expect(intersections(labels)).toEqual([]);
      expect(intersections(labels, await boxes(page, REGIONS))).toEqual([]);
      // No caption of the light-year board is drawn through the drawing.
      expect(await boxes(page, '[data-testid="star-label"]')).toEqual([]);

      // Each label carries its body's distance and the light time that distance implies.
      const carried = await page.evaluate((sel) =>
        [...document.querySelectorAll<HTMLElement>(sel)].map((element) => ({
          id: element.dataset["body"] ?? "",
          au: Number(element.dataset["au"]),
          lightSeconds: Number(element.dataset["lightSeconds"]),
        })), BODIES);
      for (const body of bodies) {
        const label = carried.find((entry) => entry.id === body.id);
        expect(label, body.id).toBeTruthy();
        expect(label!.au).toBeCloseTo(body.semiMajorAxisAu, 4);
        expect(label!.lightSeconds).toBeCloseTo(LIGHT_SECONDS_PER_AU * body.semiMajorAxisAu, 1);
      }

      // A body can be selected, and the labels still do not collide.
      await page.locator(`${BODIES}[data-body="jupiter"]`).click();
      await expect(page.locator(`${BODIES}[data-body="jupiter"]`)).toHaveAttribute("data-selected", "true");
      await atRest(page);
      expect(intersections(await boxes(page, BODIES))).toEqual([]);

      // Leaving the view brings the stars back.
      await page.evaluate(() => window.__losMap!.map.zoomTo("neighbourhood"));
      await page.waitForFunction(() => window.__losMap!.zoom() === "neighbourhood", undefined, { timeout: 30_000 });
      await atRest(page);
      expect((await boxes(page, '[data-testid="star-label"]')).length).toBeGreaterThan(1);
      expect(await boxes(page, BODIES)).toEqual([]);
      expect(await page.evaluate(() => window.__los!.errors)).toEqual([]);
    });
  }
}

test("every word of the Home view goes through t(): lang=xx", async ({ page }) => {
  await openHome(page, "xx", [1920, 1080]);
  const texts = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-testid="home-body"] span:not(.scene-unit), [data-testid="home-title"] span:not(.scene-unit)')].map((line) =>
      (line.textContent ?? "").trim(),
    ),
  );
  expect(texts.length).toBeGreaterThanOrEqual(18);
  for (const text of texts) expect(text.startsWith("⟦") && text.endsWith("⟧"), `"${text}" did not go through t()`).toBe(true);
});

/** Waits until the map shows `zoom` and is at rest. */
async function zoomIs(page: Page, zoom: string): Promise<void> {
  await expect(page.locator('[data-testid="scene-canvas"]')).toHaveAttribute("data-zoom", zoom, { timeout: 30_000 });
  await atRest(page);
}

test("the Home view opens and closes by its button, its key and the wheel", async ({ page }) => {
  await openHome(page, "en", [1920, 1080]);
  const button = page.locator('[data-testid="map-solar"]');
  await button.click();
  await zoomIs(page, "neighbourhood");
  await button.click();
  await zoomIs(page, "home");
  await page.keyboard.press("o");
  await zoomIs(page, "neighbourhood");

  // The wheel, over a star's caption: in until the nearest star is passed, then back out. The
  // captions take the pointer, and the wheel must still reach the camera through them.
  const [caption] = await boxes(page, '[data-testid="star-label"]');
  await page.mouse.move(caption!.x + caption!.w / 2, caption!.y + caption!.h / 2);
  for (const [step, zoom] of [[-240, "home"], [240, "neighbourhood"]] as const) {
    await expect(async () => {
      await page.mouse.wheel(0, step);
      await expect(page.locator('[data-testid="scene-canvas"]')).toHaveAttribute("data-zoom", zoom, { timeout: 100 });
    }).toPass({ timeout: 30_000, intervals: [50] });
    await atRest(page);
  }
  expect((await boxes(page, '[data-testid="star-label"]')).length).toBeGreaterThan(1);
  expect(await page.evaluate(() => window.__los!.errors)).toEqual([]);
});
