/**
 * The one way a machine plays the game: through the page, by the names of DEMO_PLAN 5.4.
 *
 * The specs (`tests/*.spec.ts`) and the store frames (`scripts/shot-store.mjs`) both import
 * this file, so a frame is reached by the same presses a test makes. It is plain enough for
 * Node to run as it stands (types are stripped, nothing else is transformed): no enums, no
 * parameter properties, and no import of anything but types.
 *
 * Three rules hold everywhere below:
 * - An element is found by `data-testid` and data attributes, never by a class or by its
 *   words, so a language, the pseudo-locale and a restyle cannot break a caller.
 * - Nothing waits a fixed time. Every wait is for a condition: an attribute of `#app`,
 *   `window.__los.ready`, or the screen having changed since it was last looked at.
 * - A failure says where the game stood: generation, year, what was on screen, what the
 *   engine was asking.
 */
import type { Locator, Page } from "@playwright/test";
import type { ViewState } from "../../src/types";

export type Lang = "en" | "ru" | "xx";

/**
 * Pyodide's cold start on a machine that is also running five other suites. Shorter than a
 * test's own timeout, so a page that never starts fails with its reason, not with "timeout".
 */
export const BOOT_MS = 90_000;
/** One engine call and the screen catching up with it. */
export const STEP_MS = 60_000;
/** How long one look at the screen may stay unchanged before it is looked at again. */
const LOOK_MS = 5_000;

/* ------------------------------------------------------------------ addresses */

/**
 * `query` with the language and `debug=1` added. Every page a machine opens publishes
 * `window.__los`, or its errors could not be read back.
 */
export function address(query: string, lang: Lang | null): string {
  const params = new URLSearchParams(query.replace(/^\?/, ""));
  if (lang !== null && !params.has("lang")) params.set("lang", lang);
  if (!params.has("debug")) params.set("debug", "1");
  return `?${params.toString()}`;
}

/* ------------------------------------------------------------------ errors */

const collected = new WeakMap<Page, string[]>();

/**
 * Starts listening for what the browser itself reports: console errors and uncaught
 * exceptions, including those of a document that is gone by the time anyone asks.
 */
export function watch(page: Page): void {
  if (collected.has(page)) return;
  const seen: string[] = [];
  collected.set(page, seen);
  page.on("console", (message) => {
    if (message.type() === "error") seen.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => seen.push(`pageerror: ${error.message}`));
  page.on("requestfailed", (request) => {
    const reason = request.failure()?.errorText ?? "unknown";
    // A navigation cancels what the old document was still fetching; that is not a failure.
    if (reason !== "net::ERR_ABORTED") seen.push(`request failed: ${request.url()} (${reason})`);
  });
  page.on("response", (response) => {
    const request = response.request();
    if (response.status() >= 400) {
      seen.push(`response ${response.status()}: ${response.url()}`);
      return;
    }
    // `vite preview` answers an unknown path with the page itself and 200, so a missing font
    // or data file is not a 404 here; it is a file that came back as HTML.
    const type = response.headers()["content-type"] ?? "";
    if (request.resourceType() !== "document" && response.status() === 200 && type.startsWith("text/html")) {
      seen.push(`missing file: ${response.url()} was answered with the page itself`);
    }
  });
}

async function losErrors(page: Page): Promise<string[]> {
  if (page.isClosed()) return [];
  try {
    return await page.evaluate(() => (window.__los ? [...window.__los.errors] : []));
  } catch {
    // Mid-navigation there is no document to ask; its errors were kept before it left.
    return [];
  }
}

/** Keeps the current document's `__los.errors` before a navigation throws them away. */
async function keepErrors(page: Page): Promise<void> {
  const seen = collected.get(page);
  if (seen) seen.push(...(await losErrors(page)).map((line) => `__los: ${line}`));
}

/** Everything that went wrong on this page so far, in every document it has shown. */
export async function errorsSoFar(page: Page): Promise<string[]> {
  const seen = collected.get(page) ?? [];
  return [...seen, ...(await losErrors(page)).map((line) => `__los: ${line}`)];
}

/* ------------------------------------------------------------------ opening a page */

/**
 * Waits until the engine is up; throws with the loader's own text when it failed to start.
 * `since` is how many errors were already known before the navigation began.
 */
export async function booted(page: Page, since: number = (collected.get(page) ?? []).length): Promise<void> {
  const started = page.waitForFunction(
    () => {
      const value = document.getElementById("app")?.dataset["ready"];
      return value === "true" || value === "failed" ? value : false;
    },
    undefined,
    { timeout: BOOT_MS },
  );
  // A page whose own script or engine could not be fetched will never start: say so at once
  // instead of waiting out the whole budget.
  let watching = true;
  const starved = (async (): Promise<never | void> => {
    while (watching) {
      const lost = (collected.get(page) ?? []).slice(since).filter((line) => line.startsWith("request failed: "));
      if (lost.length > 0) throw new Error(lost.join(" | "));
      await new Promise((tick) => setTimeout(tick, 250));
    }
  })();
  const ready = await Promise.race([started, starved.then(() => started)])
    .catch(async (error: unknown) => {
      const reported = await errorsSoFar(page);
      throw new Error(
        `the game never started at ${page.url()}. Reported: ${reported.length > 0 ? reported.join(" | ") : "nothing"}`,
        { cause: error },
      );
    })
    .finally(() => {
      watching = false;
      // The loser of the race is settled here, so neither is left as an unhandled rejection.
      started.catch(() => {});
      starved.catch(() => {});
    });
  if ((await ready.jsonValue()) === "failed") {
    const shown = await page.locator("#app").innerText();
    throw new Error(`the engine failed to start: ${shown.trim().slice(0, 400)}`);
  }
  await page.waitForFunction(() => window.__los !== undefined, undefined, { timeout: STEP_MS });
}

/** Opens the game at `query` in `lang` and waits for the engine. */
export async function open(page: Page, query: string, lang: Lang | null): Promise<void> {
  watch(page);
  await keepErrors(page);
  const since = (collected.get(page) ?? []).length;
  await page.goto(`/${address(query, lang)}`);
  await booted(page, since);
}

/** Reloads the page as it is addressed now and waits for the engine. */
export async function reload(page: Page): Promise<void> {
  await keepErrors(page);
  const since = (collected.get(page) ?? []).length;
  await page.reload();
  await booted(page, since);
}

/**
 * At rest for three frames in a row: engine idle, fonts loaded, the scene's last state drawn
 * and no glide running. `ready` can be true for the one frame between a state change and the
 * scene hearing of it, hence three.
 */
export async function atRest(page: Page, timeout: number = STEP_MS): Promise<void> {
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
    { timeout },
  );
}

/* ------------------------------------------------------------------ reading */

export function byId(page: Page, testid: string): Locator {
  return page.locator(`[data-testid="${testid}"]`);
}

/** The engine's own account of the game, as the page holds it. */
export async function state(page: Page): Promise<ViewState> {
  const view = await page.evaluate(() => window.__los?.state() ?? null);
  if (view === null) throw new Error("no game is running: window.__los.state() is null");
  return view;
}

/**
 * The director the status region names. The name may be drawn in the language's own spelling
 * ("Dr." is «д-р»), so the engine's name is carried in `data-name`; an interface that draws
 * it as written has only the text.
 */
export async function directorShown(page: Page): Promise<string> {
  const region = byId(page, "status-director").first();
  // `textContent`, not `innerText`: the status block is set in capitals by CSS.
  return (await region.getAttribute("data-name")) ?? (await region.textContent()) ?? "";
}

async function appAttribute(page: Page, name: string, value: string, timeout: number = STEP_MS): Promise<void> {
  try {
    await page.waitForFunction(
      ([attribute, wanted]) => document.getElementById("app")?.getAttribute(attribute as string) === wanted,
      [name, value],
      { timeout },
    );
  } catch (error) {
    throw new Error(`#app[${name}] never became "${value}". ${await where(page)}`, { cause: error });
  }
}

export async function phase(page: Page, wanted: "start" | "opening" | "main", timeout?: number): Promise<void> {
  await appAttribute(page, "data-phase", wanted, timeout);
}

/** The first element with this testid that is on screen, or null. */
async function firstShown(page: Page, testid: string, within?: Locator): Promise<Locator | null> {
  const found = within ? within.locator(`[data-testid="${testid}"]`) : byId(page, testid);
  const count = await found.count();
  for (let i = 0; i < count; i += 1) {
    const one = found.nth(i);
    if (await one.isVisible()) return one;
  }
  return null;
}

/* ------------------------------------------------------------------ looking at the screen */

/** What a player would have to answer before the board is theirs again. */
export interface Blocker {
  testid: string;
  /** Its place among all elements of that testid, for `locator.nth`. */
  nth: number;
  /** `data-kind` of the modal or `data-value` of the option, when it has one. */
  detail: string;
}

export interface Look {
  phase: string | null;
  generation: number | null;
  demoEnded: boolean;
  endCard: boolean;
  /** The sheet that is open over the board (`technology`, `journal`, ...), or null. */
  sheet: string | null;
  blocker: Blocker | null;
  /** The hand-over button: pressable, shown but refusing, or not on screen. */
  handOver: "ready" | "refusing" | "absent";
  /** Changes whenever anything above does, or the text of what blocks does. */
  signature: string;
}

/**
 * Runs in the page. The order is the order a player is made to answer in: a doctrine blocks
 * everything; an engine question is answered before its modal is dismissed; a dialog's
 * options before its confirmation.
 */
function lookInPage(): Look {
  const shown = (el: Element): boolean => {
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return false;
    const style = getComputedStyle(el);
    return style.visibility !== "hidden" && style.display !== "none";
  };
  const every = (testid: string): Element[] => [...document.querySelectorAll(`[data-testid="${testid}"]`)];
  // A sheet is something the player opened to read or choose from; a list inside it is not
  // a question the engine is waiting on.
  const SHEET = '[data-testid^="sheet-"]:not([data-testid^="sheet-open-"]):not([data-testid="sheet-close"])';
  const find = (testid: string): Blocker | null => {
    const list = every(testid);
    for (let nth = 0; nth < list.length; nth += 1) {
      const el = list[nth] as HTMLElement;
      if (!shown(el) || el.closest(SHEET)) continue;
      // The modal or dialog it belongs to: its kind names the event, its length tells two
      // modals of one kind apart when the second replaces the first in the same element.
      const frame = (el.closest('[data-testid="event-modal"], [data-testid="dialog"]') ?? el.parentElement) as HTMLElement | null;
      const kind = frame?.dataset["kind"] ?? "";
      const size = frame?.textContent?.length ?? 0;
      return { testid, nth, detail: `${kind}${el.dataset["value"] ?? ""}#${size}` };
    }
    return null;
  };

  const app = document.getElementById("app");
  const endCard = every("end-card").some(shown);
  const blocker = endCard
    ? null
    : (find("doctrine-option") ??
      find("event-respond") ??
      find("event-continue") ??
      find("dialog-option") ??
      find("dialog-confirm"));
  const button = every("action-advance_generation").find(shown) as HTMLElement | undefined;
  const handOver = !button
    ? "absent"
    : button.dataset["disabled"] === "true" || (button as HTMLButtonElement).disabled
      ? "refusing"
      : "ready";
  const generation = app?.dataset["generation"];
  // Open, and closable: a fixed panel that only carries a sheet's name is not one.
  const CLOSE = '[data-testid="sheet-close"], [data-testid="dialog-close"]';
  const openSheet = [...document.querySelectorAll(SHEET)].find(
    (el) => shown(el) && [...el.querySelectorAll(CLOSE)].some(shown),
  ) as HTMLElement | undefined;
  const look: Look = {
    phase: app?.dataset["phase"] ?? null,
    generation: generation === undefined ? null : Number(generation),
    demoEnded: app?.dataset["demoEnded"] === "true",
    endCard,
    sheet: openSheet ? openSheet.dataset["testid"]!.slice("sheet-".length) : null,
    blocker,
    handOver,
    signature: "",
  };
  look.signature = [
    look.phase,
    look.generation,
    look.demoEnded,
    look.endCard,
    look.sheet,
    blocker ? `${blocker.testid}:${blocker.nth}:${blocker.detail}` : "-",
    handOver,
  ].join("|");
  return look;
}

const LOOK_SOURCE = lookInPage.toString();

export async function look(page: Page): Promise<Look> {
  return (await page.evaluate(`(${LOOK_SOURCE})()`)) as Look;
}

/** Returns once the screen differs from `seen`, or after `LOOK_MS` to look again anyway. */
async function changedSince(page: Page, seen: Look): Promise<void> {
  await page
    .waitForFunction(`(${LOOK_SOURCE})().signature !== ${JSON.stringify(seen.signature)}`, undefined, {
      timeout: LOOK_MS,
    })
    // Unchanged is an answer too: the caller looks again and decides.
    .catch(() => {});
}

function blockerName(blocker: Blocker): string {
  return `${blocker.testid}[${blocker.detail}]`;
}

/**
 * Where the game stands, for an error message: what `#app` says, what the engine is asking,
 * what is on screen.
 */
export async function where(page: Page): Promise<string> {
  if (page.isClosed()) return "(the page is closed)";
  try {
    const seen = await look(page);
    const more = await page.evaluate(() => {
      const view = window.__los?.state() ?? null;
      const modal = document.querySelector('[data-testid="event-modal"]') as HTMLElement | null;
      const toast = document.querySelector('[data-testid="toast"]');
      return {
        year: view?.year ?? null,
        director: view?.director?.name ?? null,
        gameOver: view?.game_over ?? null,
        reason: view?.game_over_reason ?? "",
        pendingEvent: view?.pending_event ? (view.pending_event.id ?? view.pending_event.name) : null,
        actionPoints: view?.status?.action_points ?? null,
        offered: (view?.actions ?? []).map((action) => action.id),
        modalKind: modal?.dataset["kind"] ?? null,
        toast: toast?.textContent?.trim().slice(0, 200) ?? null,
        errors: window.__los ? window.__los.errors.slice(-3) : [],
      };
    });
    return (
      `Stopped at generation ${seen.generation ?? "?"} (year ${more.year ?? "?"}, director ${more.director ?? "?"}), ` +
      `phase ${seen.phase}, demo ended ${seen.demoEnded}, game over ${more.gameOver}` +
      `${more.reason ? ` (${more.reason})` : ""}. ` +
      `On screen: ${seen.blocker ? blockerName(seen.blocker) : "nothing blocking"}, sheet ${seen.sheet ?? "none"}, ` +
      `event modal ${more.modalKind ?? "none"}, hand-over button ${seen.handOver}, ` +
      `toast ${more.toast ? JSON.stringify(more.toast) : "none"}. ` +
      `Engine: pending event ${more.pendingEvent ?? "none"}, action points ${more.actionPoints}, ` +
      `offers [${more.offered.join(", ")}]. ` +
      `Last errors: ${more.errors.length > 0 ? more.errors.join(" | ") : "none"}.`
    );
  } catch (error) {
    return `(the page could not be read: ${error instanceof Error ? error.message : String(error)})`;
  }
}

/* ------------------------------------------------------------------ the first minute */

/** The start screen: this seed, Start, and the 1977 opening is up. */
export async function startWithSeed(page: Page, seed: number): Promise<void> {
  await phase(page, "start");
  await byId(page, "start-seed").fill(String(seed));
  await byId(page, "start-new").click();
  await phase(page, "opening");
}

/** The 1977 decision, then into the main screen. A reply uses the standard message. */
export async function decideWow(page: Page, answer: "reply" | "silent"): Promise<void> {
  await phase(page, "opening");
  if (answer === "reply") {
    await byId(page, "action-wow_reply").click();
    await page.locator('[data-testid="opening-option"][data-option="standard"]').click();
    await byId(page, "opening-send").click();
  } else {
    await byId(page, "action-wow_silent").click();
  }
  const begin = byId(page, "opening-begin");
  try {
    await begin.waitFor({ state: "visible", timeout: STEP_MS });
  } catch (error) {
    throw new Error(`the 1977 decision was not answered. ${await where(page)}`, { cause: error });
  }
  await begin.click();
  await phase(page, "main");
}

/** Start screen to main screen: a seeded game with the WOW signal answered. */
export async function newGame(page: Page, seed: number, answer: "reply" | "silent" = "reply"): Promise<void> {
  await startWithSeed(page, seed);
  await decideWow(page, answer);
}

/** The title's own way into the demo: "Begin", and the 1977 opening is up. */
export async function startDemo(page: Page): Promise<void> {
  await phase(page, "start");
  await byId(page, "start-demo").click();
  await phase(page, "opening");
}

/** A save file through the start screen's own import, as a player would load it. */
export async function importSave(page: Page, path: string): Promise<void> {
  await phase(page, "start");
  await byId(page, "start-import").setInputFiles(path);
  await phase(page, "main");
}

/* ------------------------------------------------------------------ the board */

/**
 * Answers whatever the engine has put in front of the board, until nothing is: a doctrine
 * choice and an event's question get their first option, an event modal is continued.
 * Returns what it answered, in order.
 */
export async function clearBoard(page: Page): Promise<string[]> {
  const answered: string[] = [];
  const deadline = Date.now() + STEP_MS;
  while (Date.now() < deadline) {
    const seen = await look(page);
    if (seen.endCard) return answered;
    // A confirmation on its own is a question the caller asked, not one the engine raised.
    if (!seen.blocker || seen.blocker.testid === "dialog-confirm") return answered;
    await press(page, seen.blocker);
    answered.push(blockerName(seen.blocker));
    await changedSince(page, seen);
  }
  throw new Error(`the board never cleared after answering [${answered.join(", ")}]. ${await where(page)}`);
}

/** Dismisses the notice on screen, as a player does who has read it: by pressing it. */
export async function dismissToast(page: Page): Promise<void> {
  const toast = await firstShown(page, "toast");
  if (!toast) return;
  await toast.click({ timeout: LOOK_MS }).catch(() => {});
  await toast.waitFor({ state: "hidden", timeout: LOOK_MS }).catch(() => {});
}

/** Reads the hints away, one press each, as a player who has seen them does. */
export async function dismissHints(page: Page): Promise<string[]> {
  const read: string[] = [];
  for (let presses = 0; presses < 8; presses += 1) {
    const hint = await firstShown(page, "hint");
    if (!hint) break;
    read.push((await hint.getAttribute("data-hint")) ?? "");
    const dismiss = await firstShown(page, "hint-dismiss", hint);
    if (!dismiss) break;
    await dismiss.click({ timeout: LOOK_MS }).catch(() => {});
    await page
      .waitForFunction(
        (id) => document.querySelector(`[data-testid="hint"][data-hint="${id}"]`) === null,
        read[read.length - 1],
        { timeout: LOOK_MS },
      )
      .catch(() => {});
  }
  return read;
}

/** Closes the sheet that is open over the board, if one is. */
export async function closeSheet(page: Page): Promise<void> {
  const seen = await look(page);
  if (seen.sheet === null) return;
  // A notice can lie over the sheet's own close control.
  await dismissToast(page);
  // The research sheet keeps the old picker's name for its close control.
  const sheet = byId(page, `sheet-${seen.sheet}`);
  const close = (await firstShown(page, "sheet-close", sheet)) ?? (await firstShown(page, "dialog-close", sheet));
  if (close) await close.click({ timeout: LOOK_MS }).catch(() => {});
  await changedSince(page, seen);
}

async function press(page: Page, blocker: Blocker): Promise<void> {
  try {
    await byId(page, blocker.testid).nth(blocker.nth).click({ timeout: LOOK_MS });
  } catch {
    // It went away or moved between the look and the press: the next look decides.
  }
}

export interface HandOver {
  /** Generation before and after. Equal only when the game ended instead. */
  from: number;
  to: number;
  /** Everything answered on the way, in order: `event-continue[attack_warning#412]`, ... */
  answered: string[];
  /** The demo's end card came up, or the engine declared the game over. */
  ended: boolean;
}

/**
 * Hands the programme to the next director: presses Hand over, confirms, and answers every
 * dialog the engine raises until the next generation's board is clear (or the game is over).
 */
export async function handOver(page: Page): Promise<HandOver> {
  const first = await look(page);
  const from = first.generation;
  if (from === null) throw new Error(`no generation to hand over. ${await where(page)}`);
  const answered: string[] = [];
  const deadline = Date.now() + 2 * STEP_MS;
  let pressed = 0;

  while (Date.now() < deadline) {
    const seen = await look(page);
    const moved = seen.generation !== from;
    if (seen.endCard) return { from, to: seen.generation ?? from, answered, ended: true };
    if (seen.sheet !== null && !seen.blocker) {
      // A sheet left open lies over the board and its hand-over button.
      await closeSheet(page);
      continue;
    }
    if (seen.blocker) {
      await press(page, seen.blocker);
      answered.push(blockerName(seen.blocker));
      await changedSince(page, seen);
      continue;
    }
    if (moved && seen.handOver !== "refusing") {
      const view = await state(page);
      return { from, to: view.generation, answered, ended: view.game_over || view.demo?.ended === true };
    }
    if (!moved && seen.handOver === "absent" && pressed > 0) {
      // Hand over was pressed and is no longer offered: the engine ended the game instead.
      const view = await state(page);
      if (view.game_over || view.demo?.ended) return { from, to: view.generation, answered, ended: true };
    }
    if (!moved && seen.handOver === "ready") {
      await byId(page, "action-advance_generation").first().click({ timeout: LOOK_MS }).catch(() => {});
      pressed += 1;
    }
    await changedSince(page, seen);
  }
  throw new Error(
    `the hand-over from generation ${from} did not finish (pressed ${pressed} time(s), ` +
      `answered [${answered.join(", ")}]). ${await where(page)}`,
  );
}

/** The stars whose captions are on screen now: what a player could click on the map. */
export async function captioned(page: Page): Promise<string[]> {
  return byId(page, "star-label").evaluateAll((els) =>
    els
      .filter((el) => {
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.display !== "none";
      })
      .map((el) => (el as HTMLElement).dataset["star"] ?? ""),
  );
}

/**
 * Selects a star and waits for its dossier: by its caption on the map when the caption is
 * drawn, and otherwise from the list of stars, the way a player finds a star whose caption
 * had no room (Alpha Centauri beside Proxima).
 */
export async function selectStar(page: Page, name: string): Promise<void> {
  const dossier = page.locator(`[data-testid="region-dossier"][data-system=${JSON.stringify(name)}]`);
  if (await dossier.isVisible()) return;
  try {
    const caption = page.locator(`[data-testid="star-label"][data-star=${JSON.stringify(name)}]`);
    if (await caption.isVisible()) {
      await caption.click({ timeout: LOOK_MS });
    } else {
      await byId(page, "map-list").click({ timeout: LOOK_MS });
      const list = byId(page, "sheet-stars");
      await list.locator(`[data-system=${JSON.stringify(name)}]`).click({ timeout: STEP_MS });
      await closeSheet(page);
    }
    await dossier.waitFor({ state: "visible", timeout: STEP_MS });
  } catch (error) {
    throw new Error(`could not select ${name}. ${await where(page)}`, { cause: error });
  }
}

export interface ActOptions {
  /** The star the action is aimed at: selected first, and picked if a list still asks. */
  system?: string;
  /** What to type when the action asks for words. */
  text?: string;
  /** `data-value` of the option to take in each list the action shows, in order. */
  picks?: string[];
}

/** The engine said no: not a broken interface, a refused action (no points left, no such target). */
export class Refused extends Error {}

async function logLength(page: Page): Promise<number> {
  return (await state(page)).generation_log.length;
}

/**
 * One action through the interface, whatever dialogs it takes: a text box is filled, a list
 * gets the named option (or the star, or else its first row), a confirmation is confirmed, a
 * doctrine the action raises gets its first option. Resolves when the engine has logged the
 * action; throws `Refused` with the engine's words when it answered with a refusal instead.
 */
export async function act(page: Page, action: string, options: ActOptions = {}): Promise<void> {
  const before = await logLength(page);
  if (options.system !== undefined) await selectStar(page, options.system);
  // A notice left from earlier would read as this action's refusal.
  await dismissToast(page);

  const dossier = byId(page, "region-dossier");
  const button = (await firstShown(page, `action-${action}`, dossier)) ?? (await firstShown(page, `action-${action}`));
  if (!button) throw new Error(`action-${action} is not on screen. ${await where(page)}`);
  await button.click();

  const picks = [...(options.picks ?? [])];
  const deadline = Date.now() + STEP_MS;
  while (Date.now() < deadline) {
    if ((await logLength(page)) > before) {
      // Research is chosen from a sheet, which stays open for the next choice; a player who
      // has made theirs closes it.
      await closeSheet(page);
      return;
    }
    const dialog = byId(page, "dialog");
    const text = await firstShown(page, "dialog-text", dialog);
    const doctrine = await firstShown(page, "doctrine-option");
    const toast = await firstShown(page, "toast");
    if (doctrine) {
      await doctrine.click({ timeout: LOOK_MS }).catch(() => {});
    } else if (text) {
      await text.fill(options.text ?? "");
      await dialog.locator('[data-testid="dialog-confirm"]').click();
    } else if ((await firstShown(page, "dialog-option", dialog)) !== null) {
      const wanted = picks.shift() ?? options.system;
      const option =
        wanted === undefined
          ? dialog.locator('[data-testid="dialog-option"]').first()
          : dialog.locator(`[data-testid="dialog-option"][data-value=${JSON.stringify(wanted)}]`);
      await option.click({ timeout: LOOK_MS });
    } else if (toast && (await toast.getAttribute("data-tone").catch(() => null)) !== "note") {
      // (A notice of success is marked `data-tone="note"`; it is not a refusal, and the log follows.)
      const words = ((await toast.textContent().catch(() => "")) ?? "").trim();
      // The state is patched before the notice is shown, so a log that has not grown by now
      // will not: the notice is the engine's refusal.
      if ((await logLength(page)) > before) return;
      throw new Refused(`${action} was refused: ${words}`);
    } else {
      const confirm = await firstShown(page, "dialog-confirm", dialog);
      if (confirm) await confirm.click({ timeout: LOOK_MS }).catch(() => {});
    }
    await page
      .waitForFunction(
        (count) =>
          (window.__los?.state()?.generation_log.length ?? 0) > count ||
          document.querySelector('[data-testid="toast"]') !== null,
        before,
        { timeout: 1_000 },
      )
      .catch(() => {});
  }
  throw new Error(`${action} was pressed and the engine never logged it. ${await where(page)}`);
}

/** `act`, for a player who may be told no: false when the engine refused, true when it acted. */
export async function tryAct(page: Page, action: string, options: ActOptions = {}): Promise<boolean> {
  try {
    await act(page, action, options);
    return true;
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    // Whatever the refused action left open is closed, so the next press starts clean.
    const close = await firstShown(page, "dialog-close");
    if (close) await close.click({ timeout: LOOK_MS }).catch(() => {});
    await closeSheet(page);
    return false;
  }
}

/** Opens a sheet unless it is already on screen (the journal used to be a fixed panel). */
export async function openSheet(page: Page, name: string): Promise<Locator> {
  const sheet = byId(page, `sheet-${name}`);
  if (!(await sheet.first().isVisible())) {
    await byId(page, `sheet-open-${name}`).first().click();
    await sheet.first().waitFor({ state: "visible", timeout: STEP_MS });
  }
  return sheet.first();
}

/* ------------------------------------------------------------------ what must never be seen */

/**
 * From now on, in every document this page shows, remembers each element that carried
 * `data-i18n-fallback` (an engine sentence shown in English because it has no key), however
 * briefly it was on screen. Call before the first `open`.
 */
export async function watchFallbacks(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __losFallbacks: string[] }).__losFallbacks = seen;
    const note = (el: Element): void => {
      const words = (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 160);
      const entry = `${el.getAttribute("data-i18n-fallback") ?? ""}: ${words}`;
      if (!seen.includes(entry)) seen.push(entry);
    };
    const scan = (node: Node): void => {
      if (!(node instanceof Element)) return;
      if (node.hasAttribute("data-i18n-fallback")) note(node);
      for (const el of node.querySelectorAll("[data-i18n-fallback]")) note(el);
    };
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "attributes") scan(record.target);
        else for (const added of record.addedNodes) scan(added);
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-i18n-fallback"] });
  });
}

/** What `watchFallbacks` has seen in the current document: `<field>: <the English shown>`. */
export async function fallbacksSeen(page: Page): Promise<string[]> {
  return page.evaluate(() => [...((window as unknown as { __losFallbacks?: string[] }).__losFallbacks ?? [])]);
}

/* ------------------------------------------------------------------ offline */

/** Resolves once this page is controlled by an activated service worker, and returns its cache's name. */
export async function serviceWorkerActive(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const worker = registration.active;
    if (!worker) throw new Error("navigator.serviceWorker.ready resolved without an active worker");
    if (worker.state !== "activated") {
      await new Promise<void>((done) => {
        worker.addEventListener("statechange", () => {
          if (worker.state === "activated") done();
        });
      });
    }
    return caches.keys();
  });
}
