/** What the audio specs share: the provider as a test sees it, and the console as evidence. */
import type { ConsoleMessage, Page } from "@playwright/test";
import type { LiveInfo } from "../../src/audio/live";
import type { CueName } from "../../src/audio/names";
import type { RenderName, RenderOptions, RenderReport } from "../../src/audio/offline";

/** The `"audio"` provider of `window.__los` (src/audio/index.ts). */
export interface AudioProbe {
  info(): LiveInfo;
  render(name: RenderName, options?: RenderOptions): Promise<RenderReport>;
  cue(name: CueName): void;
  setVolume(volume: number): void;
  suspend(): void;
  resume(): void;
}

export function info(page: Page): Promise<LiveInfo> {
  return page.evaluate(() => (window.__los?.provider("audio") as unknown as AudioProbe).info());
}

export function render(page: Page, name: RenderName, options: RenderOptions = {}): Promise<RenderReport> {
  return page.evaluate(
    ([what, how]) => (window.__los?.provider("audio") as unknown as AudioProbe).render(what, how),
    [name, options] as const,
  );
}

/** Asks for these cues in one tick, `rounds` times over. */
export function cues(page: Page, names: readonly CueName[], rounds = 1): Promise<void> {
  return page.evaluate(
    ([asked, times]) => {
      const audio = window.__los?.provider("audio") as unknown as AudioProbe;
      for (let round = 0; round < times; round += 1) for (const name of asked) audio.cue(name);
    },
    [names, rounds] as const,
  );
}

export function setVolume(page: Page, volume: number): Promise<void> {
  return page.evaluate((value) => (window.__los?.provider("audio") as unknown as AudioProbe).setVolume(value), volume);
}

export function call(page: Page, method: "suspend" | "resume"): Promise<void> {
  return page.evaluate((name) => (window.__los?.provider("audio") as unknown as AudioProbe)[name](), method);
}

/**
 * Every console warning and error, and every uncaught exception, from now on. `ours` keeps
 * the lines that are about sound or are an exception: the scene has console warnings of its
 * own (a deprecated three.js clock, a driver's remark on readPixels) which are not this
 * layer's to answer for.
 */
export const ours = (seen: readonly string[]): string[] => seen.filter((line) => line.startsWith("pageerror") || /audio/i.test(line));


export function watchConsole(page: Page): string[] {
  const seen: string[] = [];
  page.on("console", (message: ConsoleMessage) => {
    if (message.type() === "warning" || message.type() === "error") seen.push(`${message.type()}: ${message.text()}`);
  });
  page.on("pageerror", (error) => seen.push(`pageerror: ${error.message}`));
  return seen;
}

/** What the page itself wrote down, with no call from the test (see `instrument`). */
export interface AudioLog {
  /** Every audio context constructed, live or offline, in order. */
  contexts: Array<{ kind: string; gestures: number; activated: boolean }>;
  /** Gesture events seen so far. */
  gestures: number;
  /**
   * Taken once, when a game first exists. `after` follows the three cues the page asks for
   * at that moment under `instrument(page, { cues: true })`, and equals `before` otherwise.
   */
  atGame: { activated: boolean; before: LiveInfo; after: LiveInfo } | null;
  /** `instrument(page, { early: true })`: the state of a context made, and asked to sound, as the document starts. */
  early: string | null;
}

/** The console line the page prints when `atGame` has been taken. */
export const GAME_READY = "los-audio-test: game ready";

/**
 * Installs the page's own notebook before any script of the app runs.
 *
 * It has to be the page that keeps it. Every `page.evaluate`, `waitForFunction` and locator
 * check of Playwright runs with a user gesture attached, which activates the document; a test
 * that looked at the page that way before its first real gesture would have unlocked audio
 * already, and "no warning at the first gesture" would be true of any code. So, until the
 * gesture, the test only listens to the console.
 */
export async function instrument(page: Page, options: { early?: boolean; cues?: boolean } = {}): Promise<void> {
  await page.addInitScript(
    ([ready, early, askForCues]) => {
      const log: AudioLog = { contexts: [], gestures: 0, atGame: null, early: null };
      (window as unknown as { __audioLog: AudioLog }).__audioLog = log;
      const activated = (): boolean => navigator.userActivation.hasBeenActive;

      // Registered before the app's own listeners, so a context made in a gesture counts it.
      for (const type of ["keydown", "mousedown", "pointerdown", "pointerup", "touchend"]) {
        window.addEventListener(type, () => (log.gestures += 1), true);
      }
      const scope = window as unknown as Record<string, (new (...args: unknown[]) => object) | undefined>;
      for (const kind of ["AudioContext", "OfflineAudioContext", "webkitAudioContext"]) {
        const Original = scope[kind];
        if (!Original) continue;
        scope[kind] = class extends Original {
          constructor(...args: unknown[]) {
            super(...args);
            log.contexts.push({ kind, gestures: log.gestures, activated: activated() });
          }
        };
      }

      if (early) {
        const context = new AudioContext();
        const source = context.createOscillator();
        source.connect(context.destination);
        source.start();
        log.early = context.state;
        log.contexts.length = 0;
      }

      const timer = window.setInterval(() => {
        if (window.__los?.state() == null) return;
        window.clearInterval(timer);
        const audio = window.__los.provider("audio") as unknown as AudioProbe;
        const before = audio.info();
        if (askForCues) for (const name of ["contact", "strike", "arrival"] as const) audio.cue(name);
        log.atGame = { activated: activated(), before, after: audio.info() };
        console.log(ready);
      }, 50);
    },
    [GAME_READY, options.early ?? false, options.cues ?? false] as const,
  );
}

export function audioLog(page: Page): Promise<AudioLog> {
  return page.evaluate(() => (window as unknown as { __audioLog: AudioLog }).__audioLog);
}

/** Opens the game and resolves when a game exists, without one evaluation in the page. */
export async function openUntouched(page: Page, query: string): Promise<void> {
  const ready = page.waitForEvent("console", { predicate: (message) => message.text() === GAME_READY, timeout: 150_000 });
  await page.goto(`/?${query}`);
  await ready;
}

/**
 * The policy a desktop browser applies to a page, named so that the audio specs do not rest
 * on what a headless build defaults to. The control test in live.spec.ts shows it in force.
 */
export const AUTOPLAY_POLICY = { args: ["--autoplay-policy=document-user-activation-required"] };
