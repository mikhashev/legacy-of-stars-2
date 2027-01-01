/**
 * The sound layer's interface (DEMO_PLAN 8.6). Everything that wants a sound calls these four
 * functions and nothing else; the signatures are fixed.
 *
 * Behind them is the live layer (live.ts) wherever there is a browser with Web Audio and the
 * URL does not say `mute=1`; everywhere else, and in every unit test, a silent one. The
 * layer hears the engine through the bus (bus.ts); nobody calls `cue` for an engine event by
 * hand.
 *
 * The entry point imports this module once for its side effects: subscribing to the bus and
 * registering with `__los`. Importing it creates no AudioContext; the first gesture does.
 *
 * The volume is not remembered here. Whoever owns the settings stores the control's value
 * and calls `setVolume` with it at start-up; until then the layer plays at `DEFAULT_VOLUME`.
 */
import { subscribe } from "../bus";
import { debugParams, hooksEnabled, register } from "../debug";
import { cueForAction, cueForEvent } from "./events";
import { LiveAudio } from "./live";
import type { CueName } from "./names";
import { render } from "./offline";

export { CUE_NAMES, type CueName } from "./names";

/** What `setVolume` has been given before anyone calls it: the control's starting position. */
export const DEFAULT_VOLUME = 0.8;

export interface AudioLayer {
  /** Plays one cue now. Unknown to the caller whether anything is audible. */
  cue(name: CueName): void;
  /** Master volume, 0 (silent) to 1; values outside are clamped by the implementation. */
  setVolume(volume: number): void;
  /** Stops sound output (the window lost focus). Safe to call twice. */
  suspend(): void;
  /** Resumes after `suspend`, or after the browser's first-gesture rule held it back. */
  resume(): void;
}

const silent: AudioLayer = {
  cue() {},
  setVolume() {},
  suspend() {},
  resume() {},
};

let active: AudioLayer = silent;

/** Installs the real layer; `null` puts the silent one back. */
export function setAudio(layer: AudioLayer | null): void {
  active = layer ?? silent;
}

export function cue(name: CueName): void {
  active.cue(name);
}

export function setVolume(volume: number): void {
  active.setVolume(volume);
}

export function suspend(): void {
  active.suspend();
}

export function resume(): void {
  active.resume();
}

/* ---------------------------------------------------------------- wiring */

// Through `cue`, so whichever layer is installed hears the engine, a test's stand-in included.
subscribe("action", (action) => {
  const name = cueForAction(action);
  if (name) cue(name);
});
subscribe("event", (event) => {
  const name = cueForEvent(event);
  if (name) cue(name);
});

function boot(): void {
  // Vitest and any other place without a window: the silent layer stays.
  if (typeof window === "undefined") return;
  if (debugParams.mute) {
    // `mute=1` means no audio object of any kind, the offline renderer included.
    register("audio", { info: () => ({ muted: true, context: "none" }) });
    return;
  }
  if (typeof window.AudioContext !== "function" || typeof window.OfflineAudioContext !== "function") {
    register("audio", { info: () => ({ muted: false, context: "none", supported: false }) });
    return;
  }
  const live = new LiveAudio(window.AudioContext, DEFAULT_VOLUME, hooksEnabled);
  live.install();
  setAudio(live);
  subscribe("game", (change) => live.setGame(change.reason !== "end"));
  // Beside the counters: the offline renderer, and the four calls, so a test needs no button.
  register("audio", { info: () => live.info(), render, cue, setVolume, suspend, resume });
}

boot();
