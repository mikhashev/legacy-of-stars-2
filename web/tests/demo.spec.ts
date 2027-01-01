/**
 * The demo, "The First Three Hundred Years", from the 1977 title to the end card, through
 * the interface and nothing else: every action is a press on a named control, every dialog
 * the engine raises is answered, and what the screen shows is checked against what the engine
 * says (`window.__los.state()`).
 *
 * It is the acceptance of the whole slice (DEMO_PLAN 8.7), so it asks for everything at once:
 * the engine's scenario (`demo`), the Light Ribbon, the fleet drawn twice, the end card, and
 * not one engine sentence shown in English for want of a key (`data-i18n-fallback`).
 *
 * When it stops, the error says at which generation and in front of what; the diary attached
 * to the report says what was done in every generation before that.
 */
import type { Page } from "@playwright/test";
import {
  act,
  atRest,
  byId,
  captioned,
  clearBoard,
  decideWow,
  directorShown,
  fallbacksSeen,
  handOver,
  open,
  phase,
  startDemo,
  state,
  tryAct,
  watchFallbacks,
  where,
} from "../scripts/e2e/driver";
import { expect, test } from "../scripts/e2e/fixtures";

const SCENARIO = "first_300_years";
const LAST_GENERATION = 12;
const FIRST_STAR = "Alpha Centauri";

// Twelve hand-overs, each with its glide, and up to four actions in each generation.
test.setTimeout(600_000);

function star(testid: string, attribute: string, name: string): string {
  return `[data-testid="${testid}"][${attribute}=${JSON.stringify(name)}]`;
}

/** Where the player turns to the public: the handover has been pricing quiet years since the start. */
const LOW_SUPPORT = 40;

/**
 * One generation of an ordinary player: talk to Earth when support is low, research what the points cover, prepare against a
 * fleet nobody has prepared for, write to the nearest star not yet written to, and spend
 * what is left on observing. A refusal by the engine is noted, not a failure: a player is
 * told no as well.
 */
async function playGeneration(page: Page, diary: string[]): Promise<void> {
  const note = (line: string): void => void diary.push(`    ${line}`);
  const onScreen = async (action: string): Promise<boolean> => (await byId(page, `action-${action}`).count()) > 0;
  let view = await state(page);
  const offered = (action: string): boolean => view.actions.some((spec) => spec.id === action);

  if (view.status.public_support < LOW_SUPPORT && offered("public_outreach") && (await onScreen("public_outreach"))) {
    const done = await tryAct(page, "public_outreach", { picks: ["careful"] });
    note(`talk to Earth at support ${view.status.public_support}: ${done ? "done" : "refused"}`);
    view = await state(page);
  }

  if (offered("research_tech") && (await onScreen("research_tech"))) {
    const tech = view.technologies.available
      .filter((t) => !t.locked && t.cost <= view.status.research_points)
      .sort((a, b) => a.cost - b.cost)[0];
    if (tech) {
      const done = await tryAct(page, "research_tech", { picks: [tech.id] });
      note(`research ${tech.id}: ${done ? "done" : "refused"}`);
      const answered = await clearBoard(page);
      if (answered.length > 0) note(`answered [${answered.join(", ")}]`);
    }
  }

  view = await state(page);
  const unprepared = view.threats.find((threat) => threat.actions_taken.length === 0);
  if (unprepared && view.status.action_points >= 2 && offered("defend") && (await onScreen("defend"))) {
    const done = await tryAct(page, "defend", { picks: [String(unprepared.index - 1), "evacuate"] });
    note(`prepare against the fleet from ${unprepared.source}: ${done ? "done" : "refused"}`);
  }

  view = await state(page);
  const reachable = new Set(await captioned(page));
  const near = [...view.systems].filter((s) => reachable.has(s.name)).sort((a, b) => a.distance - b.distance);
  const unwritten = near.find((s) => s.messages_sent.length === 0);
  if (unwritten && view.status.action_points >= 1 && offered("send_message")) {
    const done = await tryAct(page, "send_message", { system: unwritten.name, text: "" });
    note(`transmit to ${unwritten.name} (${unwritten.distance} ly): ${done ? "done" : "refused"}`);
  }

  for (let spent = 0; spent < 3; spent += 1) {
    view = await state(page);
    const unknown = near.find((s) => (view.systems.find((now) => now.name === s.name)?.knowledge ?? 100) < 100);
    if (!unknown || view.status.action_points < 1 || !offered("focus_research")) break;
    const done = await tryAct(page, "focus_research", { system: unknown.name });
    note(`observe ${unknown.name}: ${done ? "done" : "refused"}`);
    if (!done) break;
  }
}

test("the demo: from the 1977 title to the end card, through the interface", async ({ page, lang }, testInfo) => {
  const app = page.locator("#app");
  const diary: string[] = [];
  await watchFallbacks(page);
  await open(page, "", lang);

  try {
    // 0:00 - the title, with the printout, and its own way into the demo.
    await phase(page, "start");
    await expect(app).toHaveAttribute("data-lang", lang);
    await expect(byId(page, "start-demo")).toBeEnabled();
    await atRest(page);
    await page.screenshot({ path: testInfo.outputPath("00-title.png") });
    await startDemo(page);

    // 15 August 1977: the scenario's own game, the decision still open.
    const title = await state(page);
    expect(title.demo, "the engine did not start the demo scenario: `demo` is null").toMatchObject({
      scenario: SCENARIO,
      last_generation: LAST_GENERATION,
      ended: false,
    });
    expect(title.generation).toBe(1);
    expect(title.year).toBe(1977);
    expect(title.wow.decided).toBe(false);
    await expect(app).toHaveAttribute("data-demo-ended", "false");
    await expect(byId(page, "action-wow_reply")).toBeVisible();
    await expect(byId(page, "action-wow_silent")).toBeVisible();
    await atRest(page);
    await page.screenshot({ path: testInfo.outputPath("01-opening.png") });
    await decideWow(page, "reply");
    diary.push("opening: answered the WOW signal with the standard message");

    // 2:00 - generation 1, the guided minute: select Alpha Centauri, read when its light
    // left, observe, transmit, and see the reply window on the Light Ribbon.
    await atRest(page);
    await expect(app).toHaveAttribute("data-generation", "1");
    const first = await state(page);
    expect(first.systems.map((s) => s.name), "Alpha Centauri is not on the starting list").toContain(FIRST_STAR);
    await expect(byId(page, "region-status")).toBeVisible();
    await expect(byId(page, "region-ribbon")).toBeVisible();
    // The first screen names the star the first minute is about: its caption is on the map,
    // to be read and to be clicked, although Proxima is a fraction of a light-year from it.
    const firstCaption = page.locator(star("star-label", "data-star", FIRST_STAR));
    await expect(firstCaption, `${FIRST_STAR} has no caption on the first screen`).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("02-first-screen.png") });
    await firstCaption.click();
    await expect(page.locator(star("region-dossier", "data-system", FIRST_STAR))).toBeVisible();

    await act(page, "focus_research", { system: FIRST_STAR });
    const alpha = first.systems.find((s) => s.name === FIRST_STAR)!;
    await expect(page.locator(star("region-dossier", "data-system", FIRST_STAR))).toBeVisible();
    await expect(byId(page, "dossier-observed-year")).toContainText(String(alpha.observed_year));

    await act(page, "send_message", { system: FIRST_STAR, text: "" });
    const sent = (await state(page)).systems.find((s) => s.name === FIRST_STAR)!.messages_sent.at(-1)!;
    expect(sent.fate).toBe("in_flight");
    expect(sent.expected_reply_year, "the engine gave the message no reply year").toBeGreaterThan(1977);
    expect(sent.all_clear_year, "the engine gave the message no all-clear year").toBeGreaterThan(1977);
    // The Light Ribbon carries the dates of this one letter: when it lands, from when an
    // answer is possible, and the all-clear. (A caption may fold down to its mark when two
    // dates are close, so the items are looked for on the ribbon, not for being legible.)
    const onRibbon = (kind: string): string =>
      `[data-testid="ribbon-item"][data-kind="${kind}"][data-system=${JSON.stringify(FIRST_STAR)}]`;
    const yearsOf = (kind: string): Promise<number[]> =>
      page.locator(onRibbon(kind)).evaluateAll((els) => els.map((el) => Number((el as HTMLElement).dataset["year"])));
    await expect(page.locator(onRibbon("message"))).toHaveCount(1);
    const lands = (await yearsOf("message"))[0]!;
    expect(lands).toBeGreaterThan(1977);
    expect(lands).toBeLessThan(sent.expected_reply_year!);
    await expect(page.locator(onRibbon("reply-window"))).toHaveCount(1);
    expect(await yearsOf("reply-window")).toEqual([sent.expected_reply_year]);
    // The all-clear may lie beyond the ribbon's right end; when it is on it, it is the engine's year.
    for (const year of await yearsOf("all-clear")) expect(year).toBe(sent.all_clear_year);
    // The dossier says the same two dates in words (one row per letter, found by its year).
    for (const [row, year] of [
      ["dossier-reply-window", sent.expected_reply_year],
      ["dossier-all-clear", sent.all_clear_year],
    ] as const) {
      const line = page.locator(`[data-testid="${row}"][data-year="${year}"]`);
      await expect(line, `no ${row} for ${year} in the dossier`).toHaveCount(1);
      await expect(line).toContainText(String(year));
    }
    diary.push(`generation 1 (1977): observed ${FIRST_STAR}, transmitted, reply possible from ${sent.expected_reply_year}`);

    // Twelve generations, each handed over through the interface.
    for (let generation = 1; generation <= LAST_GENERATION; generation += 1) {
      await expect(app).toHaveAttribute("data-generation", String(generation));
      const view = await state(page);
      expect(view.year).toBe(1977 + 25 * (generation - 1));
      expect(view.demo?.ended).toBe(false);
      await expect(byId(page, "status-year")).toContainText(String(view.year));
      await expect.poll(() => directorShown(page)).toContain(view.director.name);

      if (generation > 1) {
        diary.push(`generation ${generation} (${view.year}), director ${view.director.name}:`);
        await playGeneration(page, diary);
      }

      // A fleet whose launch light has arrived is drawn twice - where it was seen, where it
      // must be now - and its landing is a date on the ribbon.
      for (const threat of (await state(page)).threats) {
        await expect(page.locator(star("fleet-seen", "data-source", threat.source))).toHaveCount(1);
        await expect(page.locator(star("fleet-inferred", "data-source", threat.source))).toHaveCount(1);
        await expect(
          page.locator(`${star("ribbon-item", "data-system", threat.source)}[data-kind="fleet"]`),
          `no fleet from ${threat.source} on the ribbon`,
        ).not.toHaveCount(0);
      }

      if (generation === 1 || generation === 6 || generation === 12) {
        await atRest(page);
        await page.screenshot({ path: testInfo.outputPath(`generation-${String(generation).padStart(2, "0")}.png`) });
      }

      const handed = await handOver(page);
      diary.push(`  handed over ${handed.from} -> ${handed.to}; answered [${handed.answered.join(", ")}]`);
      if (generation < LAST_GENERATION) {
        expect(handed.ended, `the game ended early, in generation ${handed.to}`).toBe(false);
        expect(handed.to).toBe(generation + 1);
      } else {
        expect(handed.ended, "handing over generation 12 did not end the demo").toBe(true);
      }
    }

    // 2277 - "Still in flight": everything the twelve directors left on its way, oldest first.
    await expect(app).toHaveAttribute("data-demo-ended", "true");
    const card = byId(page, "end-card");
    await expect(card).toBeVisible();
    const last = await state(page);
    expect(last.game_over, `the programme failed before the end: ${last.game_over_reason}`).toBe(false);
    expect(last.demo?.ended).toBe(true);
    expect(last.generation).toBe(LAST_GENERATION + 1);
    expect(last.year).toBe(2277);
    const left = last.demo!.still_in_flight;
    expect(left.length, "the end card would be empty").toBeGreaterThan(0);

    // The ribbon says "reply-window", the engine "reply_window" and "wow_reply": one spelling.
    const kind = (name: string): string => name.replace(/_/g, "-").replace(/^wow-reply$/, "wow");
    const shown = await byId(page, "end-card-item").evaluateAll((els) =>
      els.map((el) => ({
        kind: (el as HTMLElement).dataset["kind"] ?? "",
        year: Number((el as HTMLElement).dataset["year"]),
      })),
    );
    const order = (a: { kind: string; year: number }, b: { kind: string; year: number }): number =>
      a.year - b.year || a.kind.localeCompare(b.kind);
    expect(shown.map((item) => ({ kind: kind(item.kind), year: item.year })).sort(order)).toEqual(
      left.map((item) => ({ kind: kind(item.kind), year: item.year })).sort(order),
    );
    expect(
      shown.map((item) => item.year),
      "the end card is not in order of date",
    ).toEqual([...shown.map((item) => item.year)].sort((a, b) => a - b));
    await expect(byId(page, "end-card-follow")).toBeVisible();
    // Nothing more can be handed over.
    await expect(byId(page, "action-advance_generation")).toHaveCount(0);
    await atRest(page);
    await page.screenshot({ path: testInfo.outputPath("13-end-card.png") });
    diary.push(`end card (2277): ${left.length} thing(s) still in flight`);

    // Not one engine sentence was shown in English for want of a key, on the whole way.
    expect(await fallbacksSeen(page), "engine text was shown without a translation").toEqual([]);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    diary.push(`STOPPED: ${reason.split("\n")[0]}`);
    throw new Error(`${reason}\n\n${await where(page)}\n\nDiary:\n${diary.join("\n")}`, { cause: error });
  } finally {
    await testInfo.attach("diary", { body: diary.join("\n"), contentType: "text/plain" });
  }
});
