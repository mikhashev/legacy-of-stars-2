/**
 * DEMO_PLAN 8.6, the live half: what the layer does in a real page of a production build.
 *
 * No test here can say that anything is audible to a person. What they can say: when the
 * AudioContext is made and in which state it is, what reaches the end of the graph (an
 * analyser on the output, present only when the debug hooks are), how many voices are alive,
 * and what the console said.
 *
 * Focus is lost and regained here by dispatching `blur` and `focus` on the window; Playwright
 * keeps every page focused, so a real switch to another window is not exercised.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { MAX_VOICES } from "../../src/audio/schedule";
import { AUTOPLAY_POLICY, audioLog, call, cues, info, instrument, openUntouched, ours, setVolume, watchConsole } from "./support";

test.use({ launchOptions: AUTOPLAY_POLICY });

/** A handover first, as the bus delivers it, then everything it could bring. */
const ALL_AT_ONCE = ["handover", "arrival", "contact", "arrival", "launch_light", "strike", "transmit"] as const;

/** A game on screen, so the room tone has a reason to play, and no gesture made yet. */
async function openGame(page: Page, query = "seed=1&debug=1"): Promise<void> {
  await page.goto(`/?${query}`);
  await page.waitForFunction(() => window.__los?.state() != null, undefined, { timeout: 150_000 });
}

/** A click on the page's top left pixel: a gesture as the browser counts them. */
const gesture = (page: Page): Promise<void> => page.mouse.click(1, 1);

// Recording a trace looks into the page after every step, and looking activates the page
// (support.ts, `instrument`). The tests in this file that depend on a page nobody has touched
// say so with `atGame.activated`.
test.use({ trace: "off" });

test("this browser does hold audio back before a gesture, and warns (the control for the test below)", async ({ page }) => {
  const seen = watchConsole(page);
  // mute=1, so the layer makes nothing; the page itself does what a careless layer would:
  // a context and a sounding source as the document starts.
  await instrument(page, { early: true });
  await page.goto("/?mute=1");
  await expect.poll(() => seen.filter((line) => line.includes("AudioContext")), { timeout: 10_000 }).toHaveLength(1);
  expect(seen[0]).toContain("was not allowed to start");
  expect((await audioLog(page)).early).toBe("suspended");
});

test("nothing is created before the first gesture; the gesture starts the room tone with no warning; an earlier cue does not burst out", async ({ page }) => {
  const seen = watchConsole(page);
  await instrument(page, { cues: true });
  await openUntouched(page, "seed=1&debug=1");
  // A second for anything late to happen while the page still has no activation.
  await page.waitForTimeout(1000);
  expect(ours(seen), "no console warning or error before the gesture").toEqual([]);

  await gesture(page);
  await expect.poll(async () => (await info(page)).context).toBe("running");

  const log = await audioLog(page);
  expect(log.atGame?.activated, "the test had not activated the page itself").toBe(false);
  expect(log.atGame?.before.context, "no context while a game is on screen and no gesture made").toBe("none");
  expect(log.atGame?.before.room, "the game is known, the tone waits").toBe(true);
  expect(log.atGame?.after.dropped, "three cues asked for too early are dropped").toBe(3);
  expect(log.contexts, "one context, made in the first gesture").toEqual([{ kind: "AudioContext", gestures: 1, activated: true }]);

  // The room tone fades in and reaches the end of the graph.
  await expect.poll(async () => (await info(page)).output?.rms ?? 0, { timeout: 8_000 }).toBeGreaterThan(0.001);
  const after = await info(page);
  expect(after.voices, "none of the earlier cues was kept").toBe(0);
  expect(Object.values(after.started).reduce((sum, count) => sum + count, 0)).toBe(0);
  expect(after.output?.peak ?? 1, "the tone alone is quiet").toBeLessThan(0.1);

  // More gestures make no more contexts.
  await gesture(page);
  await page.keyboard.press("Shift");
  expect((await audioLog(page)).contexts).toHaveLength(1);

  expect(ours(seen), "no console warning or error").toEqual([]);
  expect(await page.evaluate(() => window.__los?.errors ?? [])).toEqual([]);
});

test("a key that is no gesture opens nothing; the first key that is one opens the context, with no warning", async ({ page }) => {
  const seen = watchConsole(page);
  await instrument(page);
  await openUntouched(page, "seed=1&debug=1");

  // Shift alone activates nothing in a browser; the layer must not take it for a gesture.
  await page.keyboard.press("Shift");
  await page.waitForTimeout(500);
  await page.keyboard.press("Tab");
  await expect.poll(async () => (await info(page)).context).toBe("running");

  const log = await audioLog(page);
  expect(log.atGame?.activated, "the test had not activated the page itself").toBe(false);
  // Made at the second key press the page saw, not the first.
  expect(log.contexts).toEqual([{ kind: "AudioContext", gestures: 2, activated: true }]);
  await expect.poll(async () => (await info(page)).output?.rms ?? 0, { timeout: 8_000 }).toBeGreaterThan(0.001);
  expect(ours(seen)).toEqual([]);
});

test("a cue plays once, frees its nodes when it ends, and the volume reaches exact silence", async ({ page }) => {
  const seen = watchConsole(page);
  await openGame(page);
  await gesture(page);
  await expect.poll(async () => (await info(page)).context).toBe("running");

  // The chord, because it holds its level for a second: a test on a busy machine can still catch it.
  await cues(page, ["contact"]);
  await expect.poll(async () => (await info(page)).started.contact).toBe(1);
  expect((await info(page)).voices).toBe(1);
  // Well above the room tone alone, which peaks near 0.03 at the default volume.
  await expect.poll(async () => (await info(page)).output?.peak ?? 0, { intervals: [50], timeout: 3_000 }).toBeGreaterThan(0.08);
  // The cue is 3.6 s long; its nodes are let go when its last source ends.
  await expect.poll(async () => (await info(page)).voices, { timeout: 8_000 }).toBe(0);
  expect((await info(page)).started.contact, "once").toBe(1);

  await setVolume(page, 0);
  await expect.poll(async () => (await info(page)).output?.peak ?? 1, { timeout: 3_000 }).toBe(0);
  await cues(page, ["contact"]);
  await page.waitForTimeout(600);
  expect((await info(page)).output?.peak, "a chord at volume 0 is still exact silence").toBe(0);

  await setVolume(page, 1);
  await expect.poll(async () => (await info(page)).output?.rms ?? 0, { timeout: 3_000 }).toBeGreaterThan(0.001);
  expect(ours(seen)).toEqual([]);
});

test("losing focus suspends, returning resumes, and a cue asked for in between is not played later", async ({ page }) => {
  const seen = watchConsole(page);
  await instrument(page);
  await openGame(page);
  await gesture(page);
  await expect.poll(async () => (await info(page)).context).toBe("running");
  await expect.poll(async () => (await info(page)).output?.rms ?? 0, { timeout: 8_000 }).toBeGreaterThan(0.001);

  // A handover is sounding and the chord that came with it is still a second ahead when the window goes.
  await cues(page, ["handover", "contact"]);
  await expect.poll(async () => (await info(page)).voices).toBe(2);

  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect.poll(async () => (await info(page)).context, { timeout: 3_000 }).toBe("suspended");
  const away = await info(page);
  expect(away.held).toEqual(["focus"]);
  expect(away.voices, "both were released before the context stopped: none frozen in it, none still to come").toBe(0);
  // The analyser still holds the last 2048 samples the context rendered before it stopped:
  // all of them zero means the fade was through, and the stop cut nothing.
  expect(away.output?.peak, "the last 43 ms before the suspension were silence").toBe(0);

  const droppedBefore = away.dropped;
  await cues(page, ["strike", "launch_light"]);
  expect((await info(page)).dropped).toBe(droppedBefore + 2);
  // Losing focus twice is the same as once.
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));

  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(async () => (await info(page)).context, { timeout: 3_000 }).toBe("running");
  await expect.poll(async () => (await info(page)).output?.rms ?? 0, { timeout: 5_000 }).toBeGreaterThan(0.001);
  const back = await info(page);
  expect(back.held).toEqual([]);
  expect(back.started, "nothing asked for while away is played on return").toEqual({ ...away.started });
  expect(back.voices).toBe(0);
  expect(back.output?.peak ?? 1, "only the room tone came back").toBeLessThan(0.1);

  // The caller's own suspend and resume are a second, independent hold.
  await call(page, "suspend");
  await expect.poll(async () => (await info(page)).context, { timeout: 3_000 }).toBe("suspended");
  await page.evaluate(() => {
    window.dispatchEvent(new Event("blur"));
    window.dispatchEvent(new Event("focus"));
  });
  await page.waitForTimeout(300);
  expect((await info(page)).context, "focus coming back does not undo the caller's suspend").toBe("suspended");
  await call(page, "resume");
  await expect.poll(async () => (await info(page)).context, { timeout: 3_000 }).toBe("running");

  expect((await audioLog(page)).contexts.map((made) => made.kind), "one context for the whole session").toEqual(["AudioContext"]);
  expect(ours(seen)).toEqual([]);
});

test("a flood of requests stays within the voice limit and leaves no node behind", async ({ page }) => {
  const seen = watchConsole(page);
  await openGame(page);
  await gesture(page);
  await expect.poll(async () => (await info(page)).context).toBe("running");

  // Every cue asked for in one tick, forty times over: a handover that delivered everything at once.
  await cues(page, ALL_AT_ONCE, 40);
  await expect.poll(async () => (await info(page)).started.handover).toBe(1);
  const first = await info(page);
  expect(first.started).toEqual({ transmit: 0, handover: 1, arrival: 0, contact: 1, launch_light: 1, strike: 1 });
  // Arrivals merged into the contact, the transmit too far down the queue, and 39 repeats of each.
  expect(first.dropped).toBe(40 * ALL_AT_ONCE.length - 4);
  expect(first.voices).toBeLessThanOrEqual(MAX_VOICES);

  // And the same again every 100 ms for three seconds, as no game could.
  let most = first.voices;
  for (let tick = 0; tick < 30; tick += 1) {
    await cues(page, ALL_AT_ONCE);
    most = Math.max(most, (await info(page)).voices);
    await page.waitForTimeout(100);
  }
  expect(most).toBeLessThanOrEqual(MAX_VOICES);
  expect((await info(page)).output?.peak ?? 1, "under the ceiling throughout").toBeLessThan(0.891);

  // The longest cue is 3.6 s and the furthest start 4 s ahead; after that nothing is left.
  await expect.poll(async () => (await info(page)).voices, { timeout: 12_000 }).toBe(0);
  expect(ours(seen)).toEqual([]);
});

test("after a session of cues the graph holds exactly the nodes it began with", async ({ page }) => {
  // Chromium's own account of the audio graph (the WebAudio domain of the DevTools protocol):
  // every node made and every node destroyed, whoever holds or forgets a reference.
  const cdp = await page.context().newCDPSession(page);
  const alive = new Set<string>();
  let made = 0;
  cdp.on("WebAudio.audioNodeCreated", ({ node }) => {
    alive.add(node.nodeId);
    made += 1;
  });
  cdp.on("WebAudio.audioNodeWillBeDestroyed", ({ nodeId }) => alive.delete(nodeId));
  await cdp.send("WebAudio.enable");
  const settled = async (): Promise<number> => {
    // Nodes go when their wrappers are collected; ask for that, then let the audio thread catch up.
    for (let round = 0; round < 3; round += 1) {
      await cdp.send("HeapProfiler.collectGarbage");
      await page.waitForTimeout(300);
    }
    return alive.size;
  };

  await openGame(page);
  await gesture(page);
  await expect.poll(async () => (await info(page)).context).toBe("running");
  // One cue first, so that whatever is made once per session (envelopes are not nodes, but
  // the room tone and the mix are) is in the baseline.
  await cues(page, ["arrival"]);
  await expect.poll(async () => (await info(page)).voices, { timeout: 5_000 }).toBe(0);
  const baseline = await settled();
  const madeAtBaseline = made;
  expect(baseline, "the mix and the room tone exist").toBeGreaterThan(10);

  // Twelve handovers that bring everything, a transmission between each, focus lost twice.
  for (let round = 0; round < 12; round += 1) {
    await cues(page, ["handover", "arrival", "contact", "launch_light", "strike"]);
    await page.waitForTimeout(700);
    await cues(page, ["transmit"]);
    if (round % 5 === 4) {
      await page.evaluate(() => window.dispatchEvent(new Event("blur")));
      await expect.poll(async () => (await info(page)).context, { timeout: 3_000 }).toBe("suspended");
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect.poll(async () => (await info(page)).context, { timeout: 3_000 }).toBe("running");
    }
    await page.waitForTimeout(700);
  }
  const played = Object.values((await info(page)).started).reduce((sum, count) => sum + count, 0);
  expect(played, "cues really were played").toBeGreaterThan(20);
  expect(made - madeAtBaseline, "and each made nodes").toBeGreaterThan(played * 5);

  await expect.poll(async () => (await info(page)).voices, { timeout: 12_000 }).toBe(0);
  const atEnd = await settled();
  console.log(`audio graph: ${baseline} nodes at rest, ${made - madeAtBaseline} more made by ${played} cues, ${atEnd} at the end`);
  expect(atEnd, "every node a cue made is gone again").toBe(baseline);
});

test("a handover pressed in the game is heard, and so is the first reply it brings: store, bus and layer end to end", async ({ page }) => {
  const seen = watchConsole(page);
  // The `reply` fixture: generation 1, and Proxima Centauri's first reply due in generation 2.
  const save = readFileSync(join(import.meta.dirname, "..", "fixtures", "reply.json"), "utf8");
  await page.goto("/?debug=1");
  await expect(page.locator("#app")).toHaveAttribute("data-ready", "true", { timeout: 150_000 });
  await page.evaluate((json) => window.__los?.load(json), save);
  await expect(page.locator("#app")).toHaveAttribute("data-phase", "main");
  const generation = Number(await page.locator("#app").getAttribute("data-generation"));
  expect((await info(page)).room, "loading a game is a game").toBe(true);

  // The first click of the session is the one on the button: it is the gesture too.
  await page.getByTestId("action-advance_generation").click();
  await page.getByTestId("dialog-confirm").click();
  await expect(page.locator("#app")).toHaveAttribute("data-generation", String(generation + 1));

  await expect.poll(async () => (await info(page)).started.handover).toBe(1);
  const heard = await info(page);
  expect(heard.context).toBe("running");
  expect(heard.started, "the handover, then the chord for a first reply; no plain arrival beside it").toEqual({
    transmit: 0,
    handover: 1,
    arrival: 0,
    contact: 1,
    launch_light: 0,
    strike: 0,
  });
  expect(ours(seen)).toEqual([]);
  expect(await page.evaluate(() => window.__los?.errors ?? [])).toEqual([]);
});

test("mute=1 creates no audio object of any kind", async ({ page }) => {
  const seen = watchConsole(page);
  await instrument(page);
  await openUntouched(page, "seed=1&mute=1");
  await gesture(page);
  await page.keyboard.press("Shift");
  await page.evaluate(() => {
    window.dispatchEvent(new Event("blur"));
    window.dispatchEvent(new Event("focus"));
  });
  await page.waitForTimeout(500);

  const log = await audioLog(page);
  expect(log.gestures, "the gestures did arrive").toBeGreaterThan(0);
  expect(log.contexts).toEqual([]);
  const muted = await page.evaluate(() => {
    const provider = window.__los?.provider("audio");
    return { info: provider?.info?.(), canRender: typeof provider?.["render"] === "function" };
  });
  expect(muted).toEqual({ info: { muted: true, context: "none" }, canRender: false });
  expect(ours(seen)).toEqual([]);
});
