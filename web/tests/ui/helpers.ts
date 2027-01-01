/**
 * What the interface's own specs share. They select by `data-testid`, data attributes and
 * `#app` attributes only, never by a class or by visible text, so a language, the
 * pseudo-locale and a restyle cannot break them (DEMO_PLAN 8.7).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import type { ViewState } from "../../src/types";

export const LANGS = ["en", "ru"] as const;
export type Lang = (typeof LANGS)[number] | "xx";

/** The sizes L4 names (DEMO_PLAN section 6). */
export const SIZES = [
  { width: 1920, height: 1080 },
  { width: 1280, height: 800 },
  { width: 1280, height: 720 },
] as const;

const FIXTURES = join(import.meta.dirname, "..", "fixtures");
/** How long a page may take to come to rest; the engine's cold start is waited for before it. */
const REST_MS = 45_000;

export function byId(page: Page, testid: string): Locator {
  return page.locator(`[data-testid="${testid}"]`);
}

/** Opens the game with the debug hooks on and waits for the engine. */
export async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/?${[query, "debug=1", "mute=1"].filter(Boolean).join("&")}`);
  await expect(page.locator("#app")).toHaveAttribute("data-ready", "true", { timeout: 150_000 });
}

/** `__los.ready` for three frames in a row: fonts in, scene drawn, no engine call open. */
export async function atRest(page: Page): Promise<void> {
  try {
    await page.waitForFunction(
      () =>
        new Promise((done) => {
          let calm = 0;
          const frame = (): void => {
            calm = window.__los?.ready ? calm + 1 : 0;
            if (calm >= 3) done(true);
            else requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        }),
      undefined,
      { timeout: REST_MS },
    );
  } catch (error) {
    // Which of the things `ready` waits for is still open: that is the whole diagnosis.
    const open = await page.evaluate(() => ({
      ready: window.__los?.ready,
      ui: window.__los?.info().providers["ui"],
      fonts: document.fonts.status,
      facesLoading: [...document.fonts].filter((face) => face.status === "loading").map((face) => `${face.family} ${face.weight} ${face.style}`),
      scene: window.__los?.provider("scene")?.ready?.() ?? "no scene provider",
      info: window.__los?.info().providers["scene"],
      errors: window.__los?.errors,
    }));
    throw new Error(`the page never came to rest: ${JSON.stringify(open)}`, { cause: error });
  }
}

/** A seeded game, the 1977 decision answered with silence, the main screen at rest. */
export async function newGame(page: Page, lang: Lang, seed = 1): Promise<void> {
  await open(page, `seed=${seed}&lang=${lang}`);
  await expect(page.locator("#app")).toHaveAttribute("data-phase", "opening");
  await byId(page, "action-wow_silent").click();
  await byId(page, "opening-begin").click();
  await expect(page.locator("#app")).toHaveAttribute("data-phase", "main");
  await atRest(page);
}

/** Loads one of the engine's fixtures through `__los.load`. */
export async function loadFixture(page: Page, name: string): Promise<void> {
  const save = readFileSync(join(FIXTURES, `${name}.json`), "utf-8");
  await page.evaluate((text) => window.__los!.load(text), save);
  await expect(page.locator("#app")).toHaveAttribute("data-phase", "main");
  await atRest(page);
}

export async function state(page: Page): Promise<ViewState> {
  const view = await page.evaluate(() => window.__los!.state());
  if (!view) throw new Error("no game in progress");
  return view;
}

/** Draws a state the engine of this build did not produce (the interface's debug door). */
export async function preview(page: Page, view: ViewState, options: { select?: string | null } = {}): Promise<void> {
  // As text: a ViewState is too deep a type for the serializer's own.
  await page.evaluate(
    ([shown, opts]) => {
      const ui = window.__los!.provider("ui") as unknown as { preview(view: unknown, options: unknown): void };
      ui.preview(JSON.parse(shown ?? "null"), JSON.parse(opts ?? "{}"));
    },
    [JSON.stringify(view), JSON.stringify(options)],
  );
  await atRest(page);
}

/** The demo's last state, built from the present one: generation 13, three things in flight. */
export function ended(view: ViewState): ViewState {
  const star = view.systems[0]?.name ?? "";
  return {
    ...view,
    generation: 13,
    year: 2277,
    actions: [],
    demo: {
      scenario: "first_300_years",
      last_generation: 12,
      ended: true,
      still_in_flight: [
        { kind: "message", system: star, year: 2302 },
        { kind: "reply_window", system: star, year: 2320 },
        { kind: "all_clear", system: star, year: 2402 },
        { kind: "fleet", system: star, year: 2302 },
        { kind: "wow_reply", system: star, year: 3777 },
      ],
    },
  };
}

/**
 * Presses Tab until the element with this test id has keyboard focus, and checks on the way
 * that whatever is focused shows it. Glossary terms are focusable too, so the number of
 * presses is not fixed.
 */
export async function tabTo(page: Page, testid: string, most = 20): Promise<void> {
  for (let presses = 0; presses < most; presses += 1) {
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const style = getComputedStyle(el);
      return { testid: el.dataset["testid"] ?? "", ring: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0, tag: el.tagName };
    });
    expect(focused, "Tab moved focus nowhere").not.toBeNull();
    expect(focused!.ring, `<${focused!.tag.toLowerCase()} ${focused!.testid}> has keyboard focus and shows no ring`).toBe(true);
    if (focused!.testid === testid) return;
  }
  throw new Error(`${most} presses of Tab did not reach ${testid}`);
}

export async function pageErrors(page: Page): Promise<string[]> {
  return page.evaluate(() => [...window.__los!.errors]);
}

/** The nearest star of the game: what `]` selects first. */
export async function nearestStar(page: Page): Promise<string> {
  const view = await state(page);
  return [...view.systems].sort((a, b) => a.distance - b.distance)[0]!.name;
}
