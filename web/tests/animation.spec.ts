/**
 * The map animates off scene time and the event stream, and the physics it draws is the
 * game's: a message to the nearest star leaves Earth as a sphere of light at one generation
 * per 25 light-years, and lands in the generation the engine says it lands in.
 *
 * Everything about the scene is read through `window.__losMap`, the debug hook the scene
 * publishes; everything about the game through `window.__los.state()`.
 */
import { act, atRest, byId, clearBoard, handOver, newGame, open, state } from "../scripts/e2e/driver";
import { expect, test } from "../scripts/e2e/fixtures";

test.use({ viewport: { width: 1280, height: 800 } });
// Eight generations of hand-overs, each with its glide.
test.setTimeout(300_000);

test("scene time carries a message sphere from Earth to the nearest star", async ({ page, lang }, testInfo) => {
  await open(page, "", lang);
  await newGame(page, 1);
  await page.waitForFunction(() => window.__losMap !== undefined, undefined, { timeout: 30_000 });
  await atRest(page);

  // Scene time is seated on the current generation without an animation: opening the map is
  // not a hand-over.
  const rest = await page.evaluate(() => ({
    t: window.__losMap!.sceneTime(),
    animating: window.__losMap!.animating(),
  }));
  expect(rest.t).toBe(1);
  expect(rest.animating).toBe(false);

  // Transmit to the nearest star, from its dossier.
  const view = await state(page);
  const target = [...view.systems].sort((a, b) => a.distance - b.distance)[0]!;
  // Nearer than one generation of light, or the arithmetic below would be about another case.
  expect(target.distance).toBeLessThan(25);
  await act(page, "send_message", { system: target.name, text: "We hear you." });
  const sent = (await state(page)).systems.find((s) => s.name === target.name)!.messages_sent;
  expect(sent).toHaveLength(1);
  expect(sent[0]!.generation).toBe(1);
  expect(sent[0]!.arrival_gen).toBe(2);

  // The transmission is now a sphere in the scene, sent in generation 1 and not yet expanded.
  await page.waitForFunction(
    (name) => (window.__losMap?.spheres() ?? []).some((s) => s.system === name && s.kind === "outgoing"),
    target.name,
    { timeout: 30_000 },
  );
  const beforeAdvance = await page.evaluate(
    (name) => window.__losMap!.spheres().filter((s) => s.system === name),
    target.name,
  );
  expect(beforeAdvance.length).toBeGreaterThan(0);
  expect(beforeAdvance[0]!.launchGen).toBe(1);
  expect(beforeAdvance[0]!.radiusLy).toBe(0);

  // The message is readable at map zoom, not only as an expanding shell: a route from Earth
  // to the star with a pulse on it, and beside it the window in which an answer could come.
  await page.waitForFunction(
    (name) => (window.__losMap?.messageLines() ?? []).some((l) => l.system === name),
    target.name,
    { timeout: 30_000 },
  );
  const inFlight = await page.evaluate(
    (name) => window.__losMap!.messageLines().filter((l) => l.system === name),
    target.name,
  );
  expect(inFlight.map((l) => l.kind).sort()).toEqual(["outgoing", "reply"]);
  const outgoing = inFlight.find((l) => l.kind === "outgoing")!;
  expect(outgoing.launchGen).toBe(sent[0]!.generation);
  expect(outgoing.arrivalGen).toBe(sent[0]!.arrival_gen);
  expect(outgoing.visible).toBe(true);
  // At rest in generation 1 the pulse is still at Earth: nothing has been travelling yet.
  expect(outgoing.progress).toBe(0);
  expect(outgoing.label.length).toBeGreaterThan(0);
  // No ring yet - the light has not got there, and the ring means it has.
  expect(await page.evaluate(() => window.__losMap!.messageRings())).not.toContain(target.name);
  await page.screenshot({ path: testInfo.outputPath("message-in-flight.png"), fullPage: true });

  const effects = byId(page, "map-effects");
  const setEffects = async (wanted: "full" | "reduced"): Promise<void> => {
    if ((await effects.getAttribute("data-value")) !== wanted) await effects.click();
    await expect(effects).toHaveAttribute("data-value", wanted);
    // The control is drawn again before the scene hears of it, so wait for the map itself.
    await page.waitForFunction((reduced) => window.__losMap?.reduced() === reduced, wanted === "reduced", {
      timeout: 10_000,
    });
  };

  // With reduced effects scene time does not glide at all, and the scene reduces them by
  // itself when frames come slowly (a software rasteriser beside five other browsers). The
  // glide is what this test is about, so effects are put to full by their own control first;
  // the scene lowers them on its own account only once.
  await setEffects("full");

  // Hand over: nothing is pending at generation 1, so the confirmation is all there is.
  await byId(page, "action-advance_generation").first().click();
  await byId(page, "dialog-confirm").click();

  // Mid-flight: scene time is strictly between the two generations, and Earth is wearing the
  // expanding shell of the transmission. The frame is taken once that shell is really on
  // screen rather than at the first animated frame, when it is still a point.
  await page.waitForFunction(() => window.__losMap?.animating() === true, undefined, {
    timeout: 60_000,
    polling: "raf",
  });
  await page.waitForFunction(
    (name) => (window.__losMap?.spheres() ?? []).some((s) => s.system === name && s.radiusLy > 1 && s.opacity > 0.4),
    target.name,
    { timeout: 30_000, polling: "raf" },
  );
  const mid = await page.evaluate(() => ({
    t: window.__losMap!.sceneTime(),
    leakageLy: window.__losMap!.leakageLy(),
    animating: window.__losMap!.animating(),
  }));
  expect(mid.t).toBeGreaterThan(1);
  expect(mid.t).toBeLessThanOrEqual(2);
  expect(mid.animating).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("glide.png"), fullPage: true });

  // ... and the glide lands exactly on the new generation.
  await page.waitForFunction(() => window.__losMap?.animating() === false, undefined, {
    timeout: 30_000,
    polling: "raf",
  });
  const after = await page.evaluate(() => ({
    t: window.__losMap!.sceneTime(),
    target: window.__losMap!.targetGeneration(),
    samples: window.__losMap!.samples(),
    spheres: window.__losMap!.spheres(),
    leakageLy: window.__losMap!.leakageLy(),
    objects: window.__losMap!.objectCount(),
    frameMs: window.__losMap!.frameMs(),
  }));
  expect(after.target).toBe(2);
  expect(after.t).toBe(2);

  // The map really animated: scene time never left the generation it was crossing, never
  // went backwards, and passed through several distinct moments strictly inside it. (The
  // first frame of a glide may be drawn at elapsed time zero, exactly on the old generation;
  // that is a start, not a jump, so the bound below is inclusive.)
  for (const sample of after.samples) {
    expect(sample).toBeGreaterThanOrEqual(1);
    expect(sample).toBeLessThanOrEqual(2);
  }
  for (let i = 1; i < after.samples.length; i += 1) {
    expect(after.samples[i]!).toBeGreaterThanOrEqual(after.samples[i - 1]!);
  }
  const between = new Set(after.samples.filter((sample) => sample > 1 && sample < 2));
  expect(between.size, `only ${between.size} distinct frame(s) inside the glide`).toBeGreaterThanOrEqual(3);

  // One generation of light travel - 25 light-years - overshoots the star: the sphere is
  // pinned to the star's distance, as the engine states it, and has faded out on arrival.
  const sphere = after.spheres.find((s) => s.system === target.name && s.kind === "outgoing");
  expect(sphere, `the message sphere for ${target.name} is gone`).toBeTruthy();
  expect(sphere!.radiusLy).toBeCloseTo(target.distance, 6);
  expect(sphere!.opacity).toBe(0);

  // The transmission has landed: the route is off the map, and the star wears the standing
  // ring instead - "we have spoken to them".
  const arrived = await page.evaluate(
    (name) => ({
      lines: window.__losMap!.messageLines().filter((l) => l.system === name && l.kind === "outgoing"),
      rings: window.__losMap!.messageRings(),
    }),
    target.name,
  );
  expect(arrived.lines.filter((l) => l.visible)).toEqual([]);
  expect(arrived.rings).toContain(target.name);

  // The leakage front grew with the generation, and the animated layer stayed within budget.
  expect(after.leakageLy).toBeGreaterThan(mid.leakageLy);
  expect(after.objects).toBeLessThanOrEqual(150);
  // Reported rather than asserted tightly: a headless GPU is not a performance measurement.
  testInfo.annotations.push({ type: "frameMs", description: after.frameMs.toFixed(2) });
  expect(Number.isFinite(after.frameMs)).toBe(true);

  // Whatever the hand-over raised is answered, and the board is generation 2's.
  await clearBoard(page);
  await atRest(page);
  expect((await state(page)).generation).toBe(2);
  await page.screenshot({ path: testInfo.outputPath("generation-2.png"), fullPage: true });

  // The effects control turns the flashes and the drift off, and on again. Where it stands
  // now is not assumed: the scene may have lowered its effects during the glide.
  await setEffects("full");
  await setEffects("reduced");
  expect(await page.evaluate(() => window.__losMap!.flashes())).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("reduced.png"), fullPage: true });
  await setEffects("full");

  // Six more generations of whatever seed 1 produces - discoveries, crises, a leakage front
  // that outgrows the rim. Nothing is asserted about the outcome; the point is that every
  // one of those paths runs without an error and within budget.
  for (let i = 0; i < 6; i += 1) {
    // A programme that only waits is closed in these years; this one keeps the public with it.
    await act(page, "public_outreach", {});
    const handed = await handOver(page);
    expect(handed.ended, `the game ended in generation ${handed.to}`).toBe(false);
  }
  // Each hand-over restarts the glide from wherever scene time had got to; it settles on the
  // current generation once they stop.
  await atRest(page);
  const late = await page.evaluate(() => ({
    t: window.__losMap!.sceneTime(),
    objects: window.__losMap!.objectCount(),
    leakageLy: window.__losMap!.leakageLy(),
  }));
  expect(late.t).toBe(8);
  expect(late.objects).toBeLessThanOrEqual(150);
  // 25 light-years of leakage per generation, from generation 1: seven generations on, the
  // front is past the rim of the scene.
  expect(late.leakageLy).toBeGreaterThan(150);
  await page.screenshot({ path: testInfo.outputPath("generation-8.png"), fullPage: true });
});
