/**
 * Civilization timelines on the front-end: a sky change is a flash and a dated observation,
 * never a modal, and the silence after a message is explained only by the light that
 * explains it.
 *
 * `scripts/make_web_fixtures.py` builds `skychange.json`: a studied nearby system whose
 * civilization dies on its own timeline, dated so the light of that death - and the answer
 * to a message already sent there - both arrive on the very next generation. This test loads
 * it through the start screen, hands over once, and checks what the sky and the engine say.
 */
import { join } from "node:path";
import { atRest, byId, handOver, importSave, open, selectStar, state } from "../scripts/e2e/driver";
import { expect, test } from "../scripts/e2e/fixtures";

const FIXTURES_DIR = join(import.meta.dirname, "fixtures");
const SYSTEM = "Proxima Centauri";

test.use({ viewport: { width: 1280, height: 800 } });

test("skychange.json: the star changes, no modal announces it, and the silence is explained", async ({
  page,
  lang,
}, testInfo) => {
  await open(page, "", lang);
  await importSave(page, join(FIXTURES_DIR, "skychange.json"));
  await atRest(page);
  const label = page.locator(`[data-testid="star-label"][data-star=${JSON.stringify(SYSTEM)}]`);

  // Before the light of the death has arrived: the system still reads as inhabited, and the
  // message is plainly in flight - neither the death nor the silence's explanation may show
  // early (docs/reference/web_contract.md 6).
  const before = await state(page);
  const starBefore = before.systems.find((s) => s.name === SYSTEM)!;
  expect(starBefore.observations).toEqual([]);
  expect(starBefore.messages_sent.length).toBeGreaterThan(0);
  expect(starBefore.messages_sent[starBefore.messages_sent.length - 1]!.fate).toBe("in_flight");
  await expect(label).toHaveAttribute("data-mood", "inhabited");

  const handed = await handOver(page);
  expect(handed.to).toBe(before.generation + 1);
  await atRest(page);

  // 1. The sky change itself: an observation dated this year, and no modal raised for it.
  const after = await state(page);
  const star = after.systems.find((s) => s.name === SYSTEM)!;
  expect(star.observations).toHaveLength(1);
  const seen = star.observations[0]!;
  expect(seen.year).toBe(after.year);
  expect(handed.answered.filter((answer) => answer.includes("sky_change"))).toEqual([]);
  await expect(page.locator('[data-testid="event-modal"][data-kind="sky_change"]')).toHaveCount(0);

  // The star now reads as extinct on the map: its standing colour, not just the flash.
  await expect(label).toHaveAttribute("data-mood", "extinct");

  // The map's brief "no reply" tag: the message just turned up unanswered.
  const tags = await page.evaluate(() => window.__losMap?.unansweredTags() ?? []);
  expect(tags, "no 'no reply' tag on the map for the newly unanswered message").toContain(SYSTEM);
  await page.screenshot({ path: testInfo.outputPath("skychange.png"), fullPage: true });

  // 2. The three classes of silence: this message is now unanswered, and explained by the
  // same light that just reported the death - never before that light arrived.
  const message = star.messages_sent[star.messages_sent.length - 1]!;
  expect(message.fate).toBe("unanswered");
  expect(message.explanation_year).toBe(after.year);

  // 3. The dossier of that star is dated by the same light.
  await selectStar(page, SYSTEM);
  const dossier = page.locator(`[data-testid="region-dossier"][data-system=${JSON.stringify(SYSTEM)}]`);
  await expect(dossier).toBeVisible();
  await expect(byId(page, "dossier-observed-year")).toContainText(String(star.observed_year));
  await expect(dossier).toContainText(String(seen.year));
  await page.screenshot({ path: testInfo.outputPath("skychange-dossier.png"), fullPage: true });
});
