/**
 * A full playable slice through the interface: a seeded game from the start screen, the 1977
 * decision, two actions, the hand-over confirmation and its way back, a hand-over with
 * whatever dialogs the engine raises, then the save that hand-over wrote, a reload, and the
 * same game loaded again through the start screen.
 *
 * Seed 1 is used, but nothing here asserts a random outcome: every expected value is read
 * from the engine's own state (`window.__los.state()`), and the screen is checked against it.
 */
import { writeFileSync } from "node:fs";
import {
  act,
  byId,
  decideWow,
  directorShown,
  handOver,
  importSave,
  open,
  reload,
  startWithSeed,
  state,
} from "../scripts/e2e/driver";
import { expect, test } from "../scripts/e2e/fixtures";

/** Where `saves.ts` keeps the save it writes at every hand-over. */
const AUTOSAVE_KEY = "los.save.autosave";

test("a full slice: new game, the 1977 decision, actions, hand-over, save, reload, load", async ({
  page,
  lang,
}, testInfo) => {
  await open(page, "", lang);
  const app = page.locator("#app");

  await startWithSeed(page, 1);
  await page.screenshot({ path: testInfo.outputPath("opening.png"), fullPage: true });
  await decideWow(page, "reply");

  // Main screen: generation 1, 1977, and the status region says what the engine says.
  await expect(app).toHaveAttribute("data-generation", "1");
  const start = await state(page);
  expect(start.year).toBe(1977);
  expect(start.wow).toMatchObject({ decided: true, replied: true });
  await expect(byId(page, "status-year")).toContainText("1977");
  await expect(byId(page, "status-generation")).toContainText("1");
  await expect.poll(() => directorShown(page)).toContain(start.director.name);
  await expect(byId(page, "status-director")).not.toBeEmpty();
  await expect(byId(page, "gauge-ap")).toHaveAttribute("data-value", String(start.status.action_points));
  await expect(byId(page, "gauge-funding")).toHaveAttribute("data-value", String(start.status.funding));
  await expect(byId(page, "gauge-support")).toHaveAttribute("data-value", String(start.status.public_support));
  // The generation starts with a clean sheet.
  expect(start.generation_log).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("main.png"), fullPage: true });

  // Observe the nearest star: the engine logs it and takes an action point for it.
  const nearest = [...start.systems].sort((a, b) => a.distance - b.distance)[0]!;
  await act(page, "focus_research", { system: nearest.name });
  const observed = await state(page);
  expect(observed.generation_log.map((entry) => entry.action)).toEqual(["focus_research"]);
  expect(observed.status.action_points).toBeLessThan(start.status.action_points);
  await expect(byId(page, "gauge-ap")).toHaveAttribute("data-value", String(observed.status.action_points));
  expect(observed.systems.find((s) => s.name === nearest.name)!.knowledge).toBeGreaterThan(nearest.knowledge);

  // Undo (Ctrl+Z) is a change of mind, not a way out of spending the point: the action leaves
  // the log and the point comes back; doing it again spends it again.
  await page.keyboard.press("Control+z");
  await expect
    .poll(async () => (await state(page)).generation_log.length, { message: "Ctrl+Z undid nothing", timeout: 15_000 })
    .toBe(0);
  const undone = await state(page);
  expect(undone.status.action_points).toBe(start.status.action_points);
  expect(undone.systems.find((s) => s.name === nearest.name)!.knowledge).toBe(nearest.knowledge);
  await expect(byId(page, "gauge-ap")).toHaveAttribute("data-value", String(start.status.action_points));
  await act(page, "focus_research", { system: nearest.name });
  expect((await state(page)).status.action_points).toBe(observed.status.action_points);

  // Speak to Earth: no parameters, it runs at once.
  await act(page, "public_outreach");
  const spoken = await state(page);
  expect(spoken.generation_log.map((entry) => entry.action)).toEqual(["focus_research", "public_outreach"]);

  // Hand over asks first, and closing the question leaves the generation exactly where it was.
  await byId(page, "action-advance_generation").first().click();
  await expect(byId(page, "dialog")).toBeVisible();
  await expect(byId(page, "dialog-confirm")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("hand-over-question.png"), fullPage: true });
  await byId(page, "dialog-close").click();
  await expect(byId(page, "dialog")).toHaveCount(0);
  await expect(app).toHaveAttribute("data-generation", "1");
  expect((await state(page)).generation_log).toHaveLength(2);

  // Hand over, answering whatever dialog the engine raises.
  const handed = await handOver(page);
  expect(handed.to).toBe(2);
  await expect(app).toHaveAttribute("data-generation", "2");
  const second = await state(page);
  expect(second.year).toBe(2002);
  await expect(byId(page, "status-year")).toContainText("2002");
  // A new generation is a clean sheet: last generation's actions are gone from the log.
  // (Answering a crisis raised by the hand-over can already have written a row of its own.)
  const carried = second.generation_log.filter((e) => e.action === "focus_research" || e.action === "public_outreach");
  expect(carried).toEqual([]);

  // The hand-over wrote a save of generation 2 into the browser's storage.
  // (The save is written after the screen has moved on, so it is waited for, not just read.)
  await expect
    .poll(
      () =>
        page.evaluate((key) => {
          const text = localStorage.getItem(key);
          return text === null ? null : (JSON.parse(text) as { generation: number }).generation;
        }, AUTOSAVE_KEY),
      { message: "no autosave of generation 2 after the hand-over", timeout: 15_000 },
    )
    .toBe(2);
  const saved = await page.evaluate((key) => localStorage.getItem(key), AUTOSAVE_KEY);

  // The saves sheet opens over the game and closes again.
  await byId(page, "sheet-open-saves").first().click();
  await expect(byId(page, "sheet-saves")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("saves.png"), fullPage: true });
  await page.keyboard.press("Escape");
  await expect(byId(page, "sheet-saves")).toHaveCount(0);

  // Reload: the engine restarts on the start screen and the save is still in storage.
  await reload(page);
  await expect(app).toHaveAttribute("data-phase", "start");
  const kept = await page.evaluate((key) => localStorage.getItem(key), AUTOSAVE_KEY);
  expect(kept).toBe(saved);

  // Loaded through the start screen's own import, it is the same game at the same moment.
  const file = testInfo.outputPath("autosave.json");
  writeFileSync(file, kept!);
  await importSave(page, file);
  await expect(app).toHaveAttribute("data-generation", "2");
  const loaded = await state(page);
  expect(loaded.year).toBe(second.year);
  expect(loaded.director.name).toBe(second.director.name);
  expect(loaded.status.funding).toBe(second.status.funding);
  expect(loaded.systems.map((s) => s.name)).toEqual(second.systems.map((s) => s.name));
  await expect.poll(() => directorShown(page)).toContain(second.director.name);
});
