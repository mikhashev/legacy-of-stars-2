/**
 * Offline (DEMO_PLAN section 6, item 7): after one visit the service worker holds everything
 * the game needs, so with the network gone a reload still boots the engine and a new demo
 * game can be played into generation 2.
 */
import { byId, decideWow, handOver, open, phase, reload, serviceWorkerActive, state } from "../scripts/e2e/driver";
import { expect, test } from "../scripts/e2e/fixtures";

test("offline: after one visit a new demo game reaches generation 2 with the network gone", async ({
  page,
  context,
  lang,
}, testInfo) => {
  // The first visit, online: the worker installs, takes the page, and has filled its cache.
  await open(page, "demo=1", lang);
  const caches = await serviceWorkerActive(page);
  expect(caches.filter((name) => name.startsWith("los-cache-")), "the service worker made no cache").toHaveLength(1);

  await context.setOffline(true);
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);

  // Reload with no network: the document, the bundle, Pyodide and the engine come from the cache.
  await reload(page);
  expect(
    await page.evaluate(() => navigator.serviceWorker.controller !== null),
    "the reloaded page is not served by the service worker",
  ).toBe(true);
  await expect(page.locator("#app")).toHaveAttribute("data-lang", lang);

  // A new game, played by hand into the next generation, with nothing fetched.
  await phase(page, "opening");
  await decideWow(page, "reply");
  await expect(page.locator("#app")).toHaveAttribute("data-generation", "1");
  await expect(byId(page, "scene-canvas")).toBeVisible();
  const handed = await handOver(page);
  expect(handed.to).toBe(2);
  await expect(page.locator("#app")).toHaveAttribute("data-generation", "2");
  await page.screenshot({ path: testInfo.outputPath("offline-generation-2.png") });

  // ... and it is the demo that was started, not an ordinary game.
  const view = await state(page);
  expect(view.demo, "the offline game is not the demo scenario: `demo` is null").toMatchObject({
    scenario: "first_300_years",
    ended: false,
  });
});
