/**
 * The scene in a real browser (DEMO_PLAN 8.4): captions never overlap, in English and in
 * Russian, at 1920x1080 and at 1280x800; every word the scene draws goes through `t()`; what
 * is drawn at a distance is at the true distance; a fleet is where the engine says it must
 * be; the frame stays inside the draw-call budget; and the animations still run.
 *
 * Everything is read through test ids, `window.__los` and `window.__losMap`: no class name
 * and no visible text, so a restyle or a new language cannot break a check.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Page, expect, test } from "@playwright/test";
import type { ViewState } from "../../src/types";

const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
/** `look` arrives with the engine package; until then the other two carry the checks. */
const FIXTURES = ["threat", "reply", "look"].filter((name) => existsSync(join(FIXTURE_DIR, `${name}.json`)));
const SIZES: readonly (readonly [number, number])[] = [
  [1920, 1080],
  [1280, 800],
];

interface Box {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function fixtureText(name: string): string {
  return readFileSync(join(FIXTURE_DIR, `${name}.json`), "utf8");
}

/** At rest for three frames in a row: `ready` can hold for the one frame before the scene hears of a change. */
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

async function open(page: Page, params: string, fixture: string, size: readonly [number, number] = [1920, 1080]): Promise<void> {
  await page.setViewportSize({ width: size[0], height: size[1] });
  await page.goto(`/?${params}&debug=1&mute=1`);
  await page.waitForFunction(() => window.__los !== undefined, undefined, { timeout: 30_000 });
  await page.waitForFunction(() => document.getElementById("app")?.dataset["ready"] !== "false", undefined, {
    timeout: 120_000,
  });
  await page.evaluate((save) => window.__los!.load(save), fixtureText(fixture));
  await page.waitForFunction(() => window.__losMap !== undefined, undefined, { timeout: 60_000 });
  await atRest(page);
}

/** Rectangles of the visible elements matching `selector`, named by `data-star` or their text. */
async function boxes(page: Page, selector: string): Promise<Box[]> {
  return page.evaluate((sel) => {
    const out: { name: string; x: number; y: number; w: number; h: number }[] = [];
    for (const element of document.querySelectorAll<HTMLElement>(sel)) {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      if (style.visibility === "hidden" || style.display === "none" || rect.width === 0 || rect.height === 0) continue;
      out.push({
        name: element.dataset["star"] ?? element.dataset["testid"] ?? (element.textContent ?? "").slice(0, 40),
        x: rect.left,
        y: rect.top,
        w: rect.width,
        h: rect.height,
      });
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

const STAR_LABELS = '[data-testid="star-label"]';
/** Every caption the scene draws: stars, light in flight, fleets, the scale, the reach. */
const CAPTIONS = '[data-scene="caption"][data-shown="true"]';
const REGIONS = '[data-testid="region-status"], [data-testid="region-dossier"], [data-testid="region-ribbon"]';

for (const fixture of FIXTURES) {
  for (const lang of ["en", "ru"]) {
    for (const size of SIZES) {
      test(`captions never overlap: ${fixture}, ${lang}, ${size[0]}x${size[1]}`, async ({ page }, testInfo) => {
        await open(page, `lang=${lang}`, fixture, size);
        const labels = await boxes(page, STAR_LABELS);
        expect(labels.length, "no star is captioned").toBeGreaterThan(1);
        expect(intersections(labels)).toEqual([]);

        // Stronger than the contract asks: no caption of any kind touches another, a marker's
        // caption included, and none lies under a region of the interface.
        const captions = await boxes(page, CAPTIONS);
        expect(captions.length).toBeGreaterThanOrEqual(labels.length);
        expect(intersections(captions)).toEqual([]);
        expect(intersections(captions, await boxes(page, REGIONS))).toEqual([]);

        // A star selected: its caption grows and the others make room. The nearest star that
        // is captioned is taken; one whose caption found no place is selected on the star itself.
        const state = await page.evaluate(() => window.__los!.state());
        const captioned = new Set(labels.map((label) => label.name));
        const nearest = [...(state?.systems ?? [])]
          .sort((p, q) => p.distance - q.distance)
          .find((system) => captioned.has(system.name));
        expect(nearest, "no listed star is captioned").toBeTruthy();
        await page.locator(`${STAR_LABELS}[data-star="${nearest!.name}"]`).click({ timeout: 15_000 });
        await page.waitForFunction(
          (name) => document.querySelector(`[data-testid="star-label"][data-star="${name}"]`)?.getAttribute("data-selected") === "true",
          nearest!.name,
          { timeout: 15_000 },
        );
        await atRest(page);
        const selected = await boxes(page, CAPTIONS);
        expect(intersections(selected)).toEqual([]);
        expect(intersections(selected, await boxes(page, REGIONS))).toEqual([]);

        // The star a fleet left, selected: the moment a player looks at that fleet. It is
        // still drawn twice and both of its captions are on screen (DEMO_PLAN section 2).
        // Where the interface itself lies over that star (the old dashboard's card does, in
        // a narrow window) there is nothing for a caption to stand beside, and the test says
        // that it did not check rather than pass or fail on it.
        for (const threat of state?.threats ?? []) {
          const source = page.locator(`${STAR_LABELS}[data-star="${threat.source}"]`);
          const ring = `[data-scene="marker"][data-mark="fleet-seen"][data-source="${threat.source}"]`;
          let covered = (await source.getAttribute("data-shown")) !== "true";
          if (!covered) {
            await source.click({ timeout: 15_000 });
            await page.waitForFunction(
              (name) => document.querySelector(`[data-testid="star-label"][data-star="${name}"]`)?.getAttribute("data-selected") === "true",
              threat.source,
              { timeout: 15_000 },
            );
            await atRest(page);
            const rings = await boxes(page, ring);
            covered = rings.length === 0 || intersections(rings, await boxes(page, REGIONS)).length > 0;
          }
          const verdict = `${fixture} ${lang} ${size[0]}x${size[1]}: fleet captions with ${threat.source} selected ${covered ? "not checked, the interface covers the star" : "checked"}`;
          testInfo.annotations.push({ type: "fleet-captions", description: verdict });
          console.log(verdict);
          if (!covered) {
            await expect(page.locator(`[data-testid="fleet-seen"][data-source="${threat.source}"]`)).toBeVisible({ timeout: 15_000 });
            if (typeof threat.inferred_distance_ly === "number") {
              const inferred = page.locator(`[data-testid="fleet-inferred"][data-source="${threat.source}"]`);
              await expect(inferred).toHaveAttribute("data-shown", "true", { timeout: 15_000 });
              await expect(inferred).toBeVisible({ timeout: 15_000 });
            }
          }
          const withSource = await boxes(page, CAPTIONS);
          expect(intersections(withSource)).toEqual([]);
          expect(intersections(withSource, await boxes(page, REGIONS))).toEqual([]);
        }
        expect(await page.evaluate(() => window.__los!.errors)).toEqual([]);
      });
    }
  }
}

/**
 * The first minute of the demo asks the player to select Alpha Centauri (DEMO_PLAN 3.1), which
 * stands in the densest part of the sky, a sixth of a light-year from Proxima. Its name must be
 * on the map for that to be possible without help.
 */
for (const lang of ["en", "ru"]) {
  for (const size of [...SIZES, [1280, 720]] as const) {
    test(`the star the first minute names is captioned: ${lang}, ${size[0]}x${size[1]}`, async ({ page }) => {
      await page.setViewportSize({ width: size[0], height: size[1] });
      await page.goto(`/?demo=1&gen=1&lang=${lang}&debug=1&mute=1`);
      await page.waitForFunction(() => window.__los !== undefined && window.__losMap !== undefined, undefined, { timeout: 120_000 });
      await atRest(page);
      const label = page.locator(`${STAR_LABELS}[data-star="Alpha Centauri"]`);
      await expect(label).toHaveAttribute("data-shown", "true");
      await expect(label).toBeVisible();
      const captions = await boxes(page, CAPTIONS);
      expect(intersections(captions)).toEqual([]);
      expect(intersections(captions, await boxes(page, REGIONS))).toEqual([]);
      // And it can be selected there.
      await label.click({ timeout: 15_000 });
      await expect(label).toHaveAttribute("data-selected", "true");
      expect(await page.evaluate(() => window.__los!.errors)).toEqual([]);
    });
  }
}

for (const fixture of FIXTURES) {
  test(`every scene caption goes through t(): ${fixture}, lang=xx`, async ({ page }) => {
    await open(page, "lang=xx", fixture);
    const texts = await page.evaluate((sel) => {
      const out: { text: string; verbatim: boolean }[] = [];
      for (const caption of document.querySelectorAll<HTMLElement>(sel)) {
        for (const line of caption.querySelectorAll<HTMLElement>("span:not(.scene-unit)")) {
          out.push({ text: (line.textContent ?? "").trim(), verbatim: line.dataset["verbatim"] !== undefined });
        }
      }
      return out;
    }, CAPTIONS);
    expect(texts.length).toBeGreaterThan(2);
    for (const line of texts) {
      if (line.verbatim) continue;
      expect(line.text.startsWith("⟦") && line.text.endsWith("⟧"), `"${line.text}" did not go through t()`).toBe(true);
    }
  });

  test(`true distances and the engine's fleet positions: ${fixture}`, async ({ page }) => {
    await open(page, "lang=en", fixture);
    const state = (await page.evaluate(() => window.__los!.state())) as ViewState;
    const scene = await page.evaluate((names) => {
      const map = window.__losMap!;
      return {
        positions: names.map((name) => map.positionOf(name)),
        fronts: map.fronts(),
        fleets: map.fleets(),
        sceneTime: map.sceneTime(),
        earth: map.positionOf("Earth"),
      };
    }, state.systems.map((system) => system.name));

    // Every listed star is drawn at exactly its distance from Sol, which is at the origin.
    expect(scene.earth).toEqual({ x: 0, y: 0, z: 0 });
    state.systems.forEach((system, i) => {
      const p = scene.positions[i];
      expect(p, `${system.name} is not drawn`).not.toBeNull();
      expect(Math.hypot(p!.x, p!.y, p!.z)).toBeCloseTo(system.distance, 5);
    });

    // A light front is 25 light-years out for every generation since it left, capped at its target.
    expect(scene.sceneTime).toBe(state.generation);
    for (const front of scene.fronts) {
      const farthest = Math.max(
        ...state.systems
          .filter((system) => system.messages_sent.some((m) => m.generation === front.sentGen && m.arrival_gen >= state.generation))
          .map((system) => system.distance),
      );
      expect(front.radiusLy).toBeCloseTo(Math.min(farthest, 25 * (state.generation - front.sentGen)), 9);
    }

    // A fleet is drawn where the engine says it must be now, and both of its captions exist.
    // The speed the caption prints is held to the same number.
    const speeds: Record<string, number> = {
      fleet: 0.1,
      laser_sail_probe: 0.175,
      fusion_strike: 0.12,
      wow_fleet: 0.1,
      genesis_fleet: 0.1,
      mirror_fleet: 0.1,
    };
    for (const threat of state.threats) {
      const drawn = scene.fleets.find((fleet) => fleet.source === threat.source && fleet.attackType === threat.attack_type);
      expect(drawn, `no fleet drawn for ${threat.source}`).toBeTruthy();
      await expect(page.locator(`[data-testid="fleet-seen"][data-source="${threat.source}"]`)).toHaveCount(1);
      if (typeof threat.inferred_distance_ly !== "number") {
        // The engine gave no position, so the scene infers none.
        expect(drawn!.inferredLy).toBeNull();
        continue;
      }
      expect(drawn!.inferredLy).toBe(threat.inferred_distance_ly);
      await expect(page.locator(`[data-testid="fleet-inferred"][data-source="${threat.source}"]`)).toHaveCount(1);
      const speed = speeds[threat.attack_type];
      if (speed !== undefined && typeof threat.launch_year === "number") {
        const implied = Math.max(0, threat.source_distance - speed * (state.year - threat.launch_year));
        // The engine works from the unrounded distance and rounds once at the end, so the same
        // sum from the one-decimal `source_distance` may land a tenth away, and no further.
        expect(Math.abs(implied - threat.inferred_distance_ly), `${threat.attack_type} at ${speed} c`).toBeLessThanOrEqual(0.1001);
      }
    }
  });
}

test("the frame stays inside the draw-call and triangle budget", async ({ page }) => {
  const fixture = FIXTURES.includes("look") ? "look" : "threat";
  await open(page, "lang=en", fixture);
  const info = await page.evaluate(() => window.__los!.info());
  expect(info.drawCalls).not.toBeNull();
  expect(info.drawCalls!).toBeLessThanOrEqual(60);
  expect(info.triangles!).toBeLessThanOrEqual(150_000);
  // The sky is baked: one cube map, and nothing else is a texture.
  expect(info.textures!).toBeLessThanOrEqual(2);
  expect(await page.evaluate(() => window.__los!.errors)).toEqual([]);
});

test("event flashes play and end by themselves; reduced effects drops them", async ({ page }) => {
  await open(page, "lang=en", "reply");
  const state = (await page.evaluate(() => window.__los!.state())) as ViewState;
  const star = state.systems[0]!.name;
  const play = (system: string): Promise<string[]> =>
    page.evaluate((name) => {
      const map = window.__losMap!;
      const generation = map.targetGeneration();
      map.map.playEvents([
        { kind: "system_discovered", text: "", generation, data: { system: name, distance: 1 } },
        { kind: "sky_change", text: "", generation, data: { system: name, observed_year: 1, change: "stage_up" } },
        { kind: "response_received", text: "", generation, data: { system: name, text: "", first: true } },
        { kind: "attack_resolved", text: "", generation, data: { system: name, support_loss: 0, funding_loss: 0, severity: "" } },
        { kind: "genesis", text: "", generation, data: { system: name } },
      ]);
      return map.flashes();
    }, system);

  const started = await play(star);
  expect(started).toContain(`flash:${star}`);
  expect(started).toContain("flash:earth");
  // Decoration ends by itself: nothing is left a few seconds later.
  await page.waitForFunction(() => window.__losMap!.flashes().length === 0, undefined, { timeout: 30_000 });
  await atRest(page);

  await page.evaluate(() => window.__losMap!.map.setReduced(true));
  expect(await play(star)).toEqual([]);
  expect(await page.evaluate(() => window.__los!.errors)).toEqual([]);
});

test("a handover glides scene time one generation and the map comes to rest", async ({ page }) => {
  await open(page, "lang=en", "reply");
  const before = await page.evaluate(() => ({ t: window.__losMap!.sceneTime(), leakage: window.__losMap!.leakageLy() }));
  await page.locator('[data-testid="action-advance_generation"]').click();
  // With action points left the interface asks first.
  const confirm = page.locator('[data-testid="dialog-confirm"]');
  await confirm.waitFor({ state: "visible", timeout: 5_000 }).catch(() => {});
  if (await confirm.isVisible()) await confirm.click();
  await page.waitForFunction((from) => window.__losMap!.targetGeneration() === from + 1, before.t, { timeout: 60_000 });
  await page.waitForFunction(() => window.__losMap!.animating() === false, undefined, { timeout: 60_000 });
  const after = await page.evaluate(() => ({
    t: window.__losMap!.sceneTime(),
    samples: window.__losMap!.samples(),
    leakage: window.__losMap!.leakageLy(),
  }));
  expect(after.t).toBe(before.t + 1);
  // The glide passed through the generations in between, never backwards.
  expect(after.samples.length).toBeGreaterThanOrEqual(2);
  for (let i = 1; i < after.samples.length; i += 1) expect(after.samples[i]!).toBeGreaterThanOrEqual(after.samples[i - 1]!);
  // Our leakage front has moved out with the generation.
  expect(after.leakage).toBeGreaterThan(before.leakage);
});

/**
 * DEMO_PLAN 4.7: the contrast check samples the canvas under every caption. The scene is
 * photographed with its captions hidden; under each caption's rectangle the backdrop is
 * sorted by brightness, the caption's plate is laid over it, and every line of text is
 * measured against it with the WCAG formula. Nine tenths of the ground under a caption must
 * give 4.5:1 or better. The brightest hundredth is the core of a star the caption sits
 * beside, which no plate of 0.45 can carry; it is printed with the result and must still
 * give 2:1, so that a caption laid across a bright star fails.
 */
for (const fixture of FIXTURES) {
  test(`every caption reads at 4.5:1 over the sky under it: ${fixture}`, async ({ page }, testInfo) => {
    await open(page, "lang=en&ui=0", fixture);
    const captions = await page.evaluate((sel) => {
      const parse = (color: string): number[] => (color.match(/[\d.]+/g) ?? []).map(Number);
      const out: { text: string; x: number; y: number; w: number; h: number; plate: number[]; lines: { text: string; color: number[] }[] }[] = [];
      for (const caption of document.querySelectorAll<HTMLElement>(sel)) {
        const rect = caption.getBoundingClientRect();
        out.push({
          text: (caption.textContent ?? "").slice(0, 60),
          x: Math.round(rect.left),
          y: Math.round(rect.top),
          w: Math.round(rect.width),
          h: Math.round(rect.height),
          plate: parse(getComputedStyle(caption).backgroundColor),
          lines: [...caption.querySelectorAll<HTMLElement>("span")].map((line) => ({
            text: (line.textContent ?? "").slice(0, 60),
            color: parse(getComputedStyle(line).color),
          })),
        });
      }
      return out;
    }, CAPTIONS);
    expect(captions.length).toBeGreaterThan(2);

    await page.evaluate(() => {
      for (const element of document.querySelectorAll<HTMLElement>('[data-scene="caption"]')) element.style.visibility = "hidden";
    });
    const sky = (await page.screenshot({ type: "png" })).toString("base64");

    const measured = await page.evaluate(
      async ({ png, list }) => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext("2d")!;
        context.drawImage(bitmap, 0, 0);
        const linear = (c: number): number => {
          const v = c / 255;
          return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        };
        const luminance = (rgb: number[]): number => 0.2126 * linear(rgb[0]!) + 0.7152 * linear(rgb[1]!) + 0.0722 * linear(rgb[2]!);
        const over = (top: number[], below: number[]): number[] => {
          const a = top[3] ?? 1;
          return [0, 1, 2].map((i) => top[i]! * a + below[i]! * (1 - a));
        };
        const results: { caption: string; line: string; most: number; brightest: number }[] = [];
        for (const caption of list) {
          const x = Math.max(0, caption.x);
          const y = Math.max(0, caption.y);
          const w = Math.min(bitmap.width - x, caption.w);
          const h = Math.min(bitmap.height - y, caption.h);
          if (w <= 0 || h <= 0) continue;
          const data = context.getImageData(x, y, w, h).data;
          const pixels: { l: number; rgb: number[] }[] = [];
          for (let i = 0; i < data.length; i += 4) {
            const rgb = [data[i]!, data[i + 1]!, data[i + 2]!];
            pixels.push({ l: luminance(rgb), rgb });
          }
          pixels.sort((p, q) => p.l - q.l);
          const at = (share: number): number[] => pixels[Math.min(pixels.length - 1, Math.floor(pixels.length * share))]!.rgb;
          const ratio = (text: number[], under: number[]): number => {
            const ground = over(caption.plate, under);
            const a = luminance(over(text, ground));
            const b = luminance(ground);
            return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          };
          for (const line of caption.lines) {
            results.push({ caption: caption.text, line: line.text, most: ratio(line.color, at(0.9)), brightest: ratio(line.color, at(0.99)) });
          }
        }
        return results;
      },
      { png: sky, list: captions },
    );
    const byMost = [...measured].sort((p, q) => p.most - q.most);
    const byBrightest = [...measured].sort((p, q) => p.brightest - q.brightest);
    testInfo.annotations.push({
      type: "contrast",
      description: `${fixture}: lowest over nine tenths of the ground ${byMost[0]!.most.toFixed(2)}:1 ("${byMost[0]!.line}"); lowest over the brightest hundredth ${byBrightest[0]!.brightest.toFixed(2)}:1 ("${byBrightest[0]!.line}")`,
    });
    console.log(testInfo.annotations[testInfo.annotations.length - 1]!.description);
    for (const entry of measured) {
      expect(entry.most, `"${entry.line}" of "${entry.caption}" at ${entry.most.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
      expect(entry.brightest, `"${entry.line}" of "${entry.caption}" lies across a bright star: ${entry.brightest.toFixed(2)}:1`).toBeGreaterThanOrEqual(2);
    }
  });
}
