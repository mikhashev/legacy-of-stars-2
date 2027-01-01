/**
 * The star map: it draws the systems the engine knows about and nothing else, clicking a
 * caption selects that star, the selection is what the next action is aimed at, and the scale
 * control changes what the canvas draws.
 *
 * Seed 1, and nothing here depends on a random outcome: the systems, the nearest star and the
 * WOW source are all read from the engine's state.
 */
import { act, atRest, byId, captioned, closeSheet, newGame, open, state } from "../scripts/e2e/driver";
import { expect, test } from "../scripts/e2e/fixtures";

test.use({ viewport: { width: 1280, height: 800 } });

test("the star map draws every known system and selects the one you click", async ({ page, lang }, testInfo) => {
  await open(page, "", lang);
  await newGame(page, 1);
  await atRest(page);
  const app = page.locator("#app");
  const view = await state(page);

  // The WebGL canvas exists and has room to be read.
  const canvas = byId(page, "scene-canvas");
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box, "the map canvas has no layout box").not.toBeNull();
  expect(box!.width).toBeGreaterThan(200);
  expect(box!.height).toBeGreaterThan(200);

  // Nothing is on the map that the engine did not list: one caption per system and Earth's
  // own, each naming a different star.
  expect(view.systems.length).toBeGreaterThan(0);
  await expect(app).toHaveAttribute("data-systems", String(view.systems.length));
  const labels = byId(page, "star-label");
  await expect(labels).toHaveCount(view.systems.length + 1);
  const named = await labels.evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset["star"] ?? ""));
  expect([...named].sort()).toEqual([...view.systems.map((s) => s.name), "Earth"].sort());

  // The WOW source, 1,800 light-years out, is on the map once the 1977 decision is made.
  const wow = view.systems.filter((s) => s.distance >= 1000);
  expect(wow).toHaveLength(1);
  await expect(page.locator(`[data-testid="star-label"][data-star=${JSON.stringify(wow[0]!.name)}]`)).toHaveCount(1);

  const scale = await canvas.getAttribute("data-scale");
  expect(scale, "the canvas does not say which scale it drew").toBeTruthy();
  await page.screenshot({ path: testInfo.outputPath("map.png"), fullPage: true });

  // Click a caption: the nearest star whose caption found room on the map (two stars a
  // fraction of a light-year apart cannot both have one). Its dossier opens, saying when
  // its light left.
  const onMap = await captioned(page);
  expect(onMap, "Earth has no caption").toContain("Earth");
  const nearest = [...view.systems].sort((a, b) => a.distance - b.distance).find((s) => onMap.includes(s.name));
  expect(nearest, `no star has a caption on the map; captions: [${onMap.join(", ")}]`).toBeDefined();
  if (!nearest) return;
  await page.locator(`[data-testid="star-label"][data-star=${JSON.stringify(nearest.name)}]`).click({ timeout: 15_000 });
  const dossier = page.locator(`[data-testid="region-dossier"][data-system=${JSON.stringify(nearest.name)}]`);
  await expect(dossier).toBeVisible();
  await expect(byId(page, "dossier-title")).not.toBeEmpty();
  await expect(byId(page, "dossier-observed-year")).toContainText(String(nearest.observed_year));
  await page.screenshot({ path: testInfo.outputPath("map-selected.png"), fullPage: true });

  // The selection is what the next action is aimed at: observing studies this star.
  await act(page, "focus_research", { system: nearest.name });
  const after = await state(page);
  expect(after.systems.find((s) => s.name === nearest.name)!.knowledge).toBeGreaterThan(nearest.knowledge);
  for (const other of view.systems.filter((s) => s.name !== nearest.name)) {
    expect(after.systems.find((s) => s.name === other.name)!.knowledge, other.name).toBe(other.knowledge);
  }

  // Escape closes whatever is on top, one thing at a time: a hint that is showing first, then
  // the selection, and the star's dossier goes with it. It never opens something instead.
  const onTop = async (): Promise<string> =>
    `${await byId(page, "hint").count()} hint(s), ${await dossier.count()} dossier(s) of ${nearest.name}`;
  for (let presses = 0; presses < 3 && (await dossier.count()) > 0; presses += 1) {
    const before = await onTop();
    await page.keyboard.press("Escape");
    await expect.poll(onTop, { message: "Escape changed nothing", timeout: 10_000 }).not.toBe(before);
  }
  await expect(dossier).toHaveCount(0);
  await expect(byId(page, "sheet-saves")).toHaveCount(0);

  // The list of stars holds every system the engine lists, and selects the way the map does:
  // it is how a star whose caption found no room is reached.
  await byId(page, "map-list").click();
  const list = byId(page, "sheet-stars");
  await expect(list).toBeVisible();
  const rows = list.locator("[data-system]");
  await expect(rows).toHaveCount(view.systems.length);
  const farthest = [...view.systems].sort((a, b) => b.distance - a.distance)[0]!;
  await list.locator(`[data-system=${JSON.stringify(farthest.name)}]`).click();
  await closeSheet(page);
  await expect(list).toBeHidden();
  await expect(page.locator(`[data-testid="region-dossier"][data-system=${JSON.stringify(farthest.name)}]`)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("map-selected-from-list.png"), fullPage: true });

  // The scale control: every press draws a different scale, and the presses come round again.
  const toggle = byId(page, "map-scale");
  const drawn = [scale];
  for (let presses = 0; presses < 4; presses += 1) {
    const before = drawn[drawn.length - 1]!;
    await toggle.click();
    // The canvas stamps the scale it last drew, so a screenshot cannot beat the frame.
    await expect(canvas).not.toHaveAttribute("data-scale", before);
    const now = await canvas.getAttribute("data-scale");
    await expect(toggle).toHaveAttribute("data-value", now!);
    await page.screenshot({ path: testInfo.outputPath(`map-scale-${now}.png`), fullPage: true });
    drawn.push(now);
    if (now === scale) break;
  }
  expect(drawn.length, "the scale control never changed the scale").toBeGreaterThan(2);
  expect(drawn[drawn.length - 1], `the scale control never came back to ${scale}: ${drawn.join(" -> ")}`).toBe(scale);

  // The smaller target size: the map still has room to read.
  await page.setViewportSize({ width: 1024, height: 700 });
  await expect(canvas).toBeVisible();
  await atRest(page);
  const small = await canvas.boundingBox();
  expect(small!.width).toBeGreaterThan(380);
  expect(small!.height).toBeGreaterThan(380);
  await page.screenshot({ path: testInfo.outputPath("map-1024x700.png"), fullPage: true });
});
