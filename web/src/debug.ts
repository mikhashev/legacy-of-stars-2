/**
 * The debug and test contract (DEMO_PLAN 5.4): the URL parameters, read once here, and
 * `window.__los`, the one hook tests and `npm run shot` look through.
 *
 * This module imports nothing of the app but the name of the default engine. The entry point
 * hands it what it needs
 * (`installDebug`), the scene and the audio layer add their own counters (`register`), and
 * everything else only reads `debugParams`. With no parameter in the URL a production build
 * publishes nothing and wraps nothing.
 */
import { DEFAULT_CORE } from "../defaultCore";
import type { CoreName, ViewState } from "./types";

/* ---------------------------------------------------------------- URL parameters */

export type DebugLang = "en" | "ru" | "xx";

export interface DebugParams {
  /** `seed=<int>`: a new game with this seed, the start screen skipped. */
  seed: number | null;
  /** `demo=1`: the demo scenario, the start screen skipped. */
  demo: boolean;
  /** `gen=<n>`, with `demo=1`: replay the reference line of play to the start of generation n. */
  gen: number | null;
  /** `select=<star name>`: that star selected, its dossier open. */
  select: string | null;
  /** `lang=en|ru|xx`: the language, overriding the saved setting; `xx` is the pseudo-locale. */
  lang: DebugLang | null;
  /** `mute=1`: no AudioContext is ever created. */
  mute: boolean;
  /** `ui=0` gives false: the three regions hidden, the scene only. */
  ui: boolean;
  /** `reduce=1`: reduced effects. */
  reduce: boolean;
  /** `debug=1`: publish the hooks in a production build and change nothing else. */
  debug: boolean;
  /** True when at least one of the parameters above is present. */
  any: boolean;
  /** `core=python|ts`: the engine that plays, in place of the one this build starts by itself. */
  core: CoreName;
}

/** The scenario `demo=1` asks the engine for. */
export const DEMO_SCENARIO = "first_300_years";

/** The engine a build starts when the address names none: `LOS_CORE` at build time (vite.config.ts). */
const BUILT_FOR: CoreName = typeof __LOS_CORE__ === "undefined" ? DEFAULT_CORE : __LOS_CORE__;

const LANGS: readonly DebugLang[] = ["en", "ru", "xx"];

function wholeNumber(text: string | null): number | null {
  if (text === null || !/^-?\d+$/.test(text.trim())) return null;
  // Past 2^53 a number in JavaScript is no longer the one that was written.
  const number = Number(text.trim());
  return Number.isSafeInteger(number) ? number : null;
}

/** Pure: the same query string always gives the same parameters. */
export function parseDebugParams(search: string): DebugParams {
  const query = new URLSearchParams(search);
  const lang = query.get("lang");
  const select = query.get("select");
  const core = query.get("core");
  const params: DebugParams = {
    seed: wholeNumber(query.get("seed")),
    demo: query.get("demo") === "1",
    gen: wholeNumber(query.get("gen")),
    select: select !== null && select.trim() !== "" ? select : null,
    lang: LANGS.includes(lang as DebugLang) ? (lang as DebugLang) : null,
    mute: query.get("mute") === "1",
    ui: query.get("ui") !== "0",
    reduce: query.get("reduce") === "1",
    debug: query.get("debug") === "1",
    any: false,
    core: core === "ts" || core === "python" ? core : BUILT_FOR,
  };
  params.any =
    params.seed !== null || params.demo || params.gen !== null || params.select !== null ||
    params.lang !== null || params.mute || !params.ui || params.reduce || params.debug;
  return params;
}

function currentSearch(): string {
  try {
    return typeof location === "undefined" ? "" : location.search;
  } catch {
    return "";
  }
}

/** Read once, when this module is first imported. */
export const debugParams: DebugParams = parseDebugParams(currentSearch());

/** `window.__los` exists in dev builds and whenever a parameter above is in the URL. */
export const hooksEnabled: boolean =
  typeof window !== "undefined" && (import.meta.env.MODE !== "production" || debugParams.any);

/* ---------------------------------------------------------------- window.__los */

/**
 * What a layer adds with `register`. `info()` is merged into `__los.info()` under the layer's
 * name; `ready()` holds `__los.ready` back while the layer is not at rest. Anything else the
 * layer wants a test to reach (the audio layer's offline renderer) goes on the same object
 * and is found again with `__los.provider(name)`.
 */
export interface LosProvider {
  info?(): Record<string, unknown>;
  ready?(): boolean;
  [extra: string]: unknown;
}

/**
 * The six render counters come from the provider registered as `"scene"` (it returns them
 * from `info()` under these names) and are `null` until it has. Every provider's whole
 * `info()` is also present under `providers[name]`.
 */
export interface LosInfo {
  drawCalls: number | null;
  triangles: number | null;
  programs: number | null;
  textures: number | null;
  /** Rolling mean frame time in milliseconds. Headless Chromium may be a software rasteriser. */
  frameMs: number | null;
  gpu: string | null;
  /** Engine cold start as the worker measured it; `null` until the engine is up. */
  engineReadyMs: number | null;
  build: string;
  /** The engine that plays. */
  core: CoreName;
  providers: Record<string, Record<string, unknown>>;
}

export interface LosDebug {
  /** Engine booted, fonts loaded, first frame drawn, no glide running, no engine call open. */
  readonly ready: boolean;
  /** The current `ViewState`, or null before a game. */
  state(): ViewState | null;
  info(): LosInfo;
  /** Console errors, uncaught exceptions, unhandled rejections, shader errors, failed requests. */
  readonly errors: string[];
  /** Loads a save or fixture (the JSON text of a save file) and resolves on the main screen. */
  load(saveJson: string): Promise<void>;
  /** Adds a layer's counters; the returned function removes them again. */
  register(name: string, provider: LosProvider): () => void;
  provider(name: string): LosProvider | undefined;
  readonly params: DebugParams;
}

/** What the entry point supplies; nothing in here may change the game. */
export interface AppHooks {
  /** True once the engine has booted and no engine call is in flight. */
  idle(): boolean;
  state(): ViewState | null;
  load(saveJson: string): Promise<void>;
  /** Cold start in milliseconds, or null while booting. */
  engineReadyMs(): number | null;
  /** Providers the current screen cannot be at rest without (`["scene"]` on the main screen). */
  expects(): string[];
}

declare global {
  interface Window {
    __los?: LosDebug;
  }
  /** Set by vite.config.ts; absent under Vitest. */
  const __LOS_BUILD__: string | undefined;
  const __LOS_CORE__: CoreName | undefined;
}

const SCENE_COUNTERS = ["drawCalls", "triangles", "programs", "textures", "frameMs"] as const;

const errors: string[] = [];
const providers = new Map<string, LosProvider>();
let app: AppHooks | null = null;
let captureInstalled = false;

function describe(value: unknown): string {
  if (value instanceof Error) return value.stack ? `${value.message}\n${value.stack}` : value.message;
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/**
 * Adds one line to `__los.errors`. For a layer that detects a failure nothing would log
 * (a lost WebGL context, a shader that compiled to nothing). A no-op when the hooks are off.
 */
export function reportError(message: string): void {
  if (hooksEnabled) errors.push(message);
}

/**
 * Registers a layer with `__los`. Safe to call when the hooks are off: nothing is kept, and
 * the returned function still does nothing harmful.
 */
export function register(name: string, provider: LosProvider): () => void {
  if (!hooksEnabled) return () => {};
  providers.set(name, provider);
  return () => {
    if (providers.get(name) === provider) providers.delete(name);
  };
}

function fontsLoaded(): boolean {
  return typeof document === "undefined" || !document.fonts || document.fonts.status === "loaded";
}

function isReady(): boolean {
  if (!app || !app.idle() || !fontsLoaded()) return false;
  for (const name of app.expects()) if (!providers.has(name)) return false;
  for (const provider of providers.values()) if (provider.ready && !provider.ready()) return false;
  return true;
}

function buildId(): string {
  return typeof __LOS_BUILD__ === "string" ? __LOS_BUILD__ : import.meta.env.MODE;
}

function collectInfo(): LosInfo {
  const collected: Record<string, Record<string, unknown>> = {};
  for (const [name, provider] of providers) {
    if (!provider.info) continue;
    try {
      collected[name] = provider.info();
    } catch (error) {
      collected[name] = { error: describe(error) };
    }
  }
  const scene = collected["scene"] ?? {};
  const info: LosInfo = {
    drawCalls: null,
    triangles: null,
    programs: null,
    textures: null,
    frameMs: null,
    gpu: typeof scene["gpu"] === "string" ? scene["gpu"] : null,
    engineReadyMs: app ? app.engineReadyMs() : null,
    build: buildId(),
    core: debugParams.core,
    providers: collected,
  };
  for (const counter of SCENE_COUNTERS) {
    const value = scene[counter];
    if (typeof value === "number") info[counter] = value;
  }
  return info;
}

/** Everything that can go wrong without anyone looking, collected where a test can read it. */
function installCapture(): void {
  if (captureInstalled) return;
  captureInstalled = true;

  const originalError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    errors.push(`console.error: ${args.map(describe).join(" ")}`);
    originalError(...args);
  };

  // Capture phase: a failed <script>, <link> or <img> fires `error` on the element and does
  // not bubble, so only a capturing listener on the window sees it.
  window.addEventListener(
    "error",
    (event: Event) => {
      if (event instanceof ErrorEvent) {
        errors.push(`uncaught: ${event.message} (${event.filename}:${event.lineno})`);
        return;
      }
      const target = event.target as { src?: string; href?: string; tagName?: string } | null;
      errors.push(`failed request: ${target?.src ?? target?.href ?? target?.tagName ?? "unknown resource"}`);
    },
    true,
  );
  window.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
    errors.push(`unhandled rejection: ${describe(event.reason)}`);
  });

  const originalFetch = window.fetch.bind(window);
  window.fetch = async (...args: Parameters<typeof fetch>): Promise<Response> => {
    const input = args[0];
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    try {
      const response = await originalFetch(...args);
      if (!response.ok) errors.push(`failed request: ${response.status} ${url}`);
      return response;
    } catch (error) {
      errors.push(`failed request: ${url} (${describe(error)})`);
      throw error;
    }
  };
}

function publish(): void {
  const los: LosDebug = {
    get ready() {
      return isReady();
    },
    state: () => (app ? app.state() : null),
    info: collectInfo,
    errors,
    load: (saveJson: string) => {
      if (!app) return Promise.reject(new Error("the app has not started"));
      return app.load(saveJson);
    },
    register,
    provider: (name: string) => providers.get(name),
    params: debugParams,
  };
  window.__los = los;
}

// At import, before anything else of the app runs, so an error during start-up is caught too.
if (hooksEnabled) {
  installCapture();
  publish();
}

/** Called once by the entry point with what `__los` needs from the app. */
export function installDebug(hooks: AppHooks): void {
  app = hooks;
}
