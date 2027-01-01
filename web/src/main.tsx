/**
 * Entry point: creates the one `Store` (and with it the one `EngineBridge`/Pyodide worker)
 * and mounts the Preact app. `#app`'s `data-ready`/`data-phase`/`data-generation` attributes
 * are maintained here, outside the Preact tree, purely as Playwright hooks (tests/*.spec.ts).
 */
// First, so the error capture of `window.__los` is in place before anything else runs.
import { debugParams, hooksEnabled, installDebug, register } from "./debug";
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/ui.css";
import { render } from "preact";
import { App } from "./app";
// For its side effects: the sound layer subscribes to the bus when it is imported.
import "./audio/index";
import { getLang, onLangChange } from "./i18n/index";
import { Store } from "./store";
import type { GameEvent, ViewState } from "./types";

const found = document.getElementById("app");
if (!found) throw new Error("#app element is missing from index.html");
const root: HTMLElement = found;

const store = new Store();

let engineReadyMs: number | null = null;
store.bridge.ready
  .then((ready) => {
    engineReadyMs = ready.startupMs;
  })
  // The store reports a failed start itself (`bootError`); here it only means "no figure".
  .catch(() => {});

installDebug({
  idle: () => store.state.phase !== "boot" && !store.state.busy,
  state: () => store.state.view,
  load: (saveJson) => store.loadSave(saveJson),
  engineReadyMs: () => engineReadyMs,
  expects: () => (store.state.phase === "main" ? ["scene"] : []),
});

// `__los.provider("ui").preview(view)`: a frame or a test can show a state this build's
// engine cannot reach yet (the end card before the scenario exists).
if (hooksEnabled) {
  register("ui", {
    // What the interface has open: when a page does not come to rest, this says why.
    info: () => ({
      busy: store.state.busy,
      phase: store.state.phase,
      sheet: store.state.sheet,
      dialog: store.state.dialog?.kind ?? null,
      modal: store.state.modalEvent?.kind ?? null,
    }),
    preview: (view: ViewState, options?: { select?: string | null; events?: GameEvent[] }) => store.preview(view, options),
  });
}

function updateTestHooks(): void {
  const state = store.state;
  root.dataset["phase"] = state.phase;
  root.dataset["ready"] = state.phase === "boot" ? (state.bootError ? "failed" : "false") : "true";
  root.dataset["lang"] = getLang();
  root.dataset["demoEnded"] = state.view?.demo?.ended ? "true" : "false";
  // `ui=0` (debug.ts): the interface is hidden and only the scene is left.
  if (!debugParams.ui) root.dataset["ui"] = "0";
  if (state.view) {
    root.dataset["generation"] = String(state.view.generation);
    // How many stars the map must be drawing: tests/map.spec.ts compares it to the label count.
    root.dataset["systems"] = String(state.view.systems.length);
  }
}
store.subscribe(updateTestHooks);
updateTestHooks();

render(<App store={store} />, root);

// A language switch takes effect at once: every component is drawn again with the new strings.
onLangChange(() => {
  updateTestHooks();
  render(<App store={store} />, root);
});

/**
 * Offline cache (docs/plans/web_version_plan.md W5): only in a production build (dev's assets are
 * unhashed and change on every save, which the cache-first strategy would fight) and only
 * where the API exists at all. `vite.config.ts`'s `serviceWorker()` plugin writes `sw.js`
 * itself, from the finished `dist/` file list, so there is nothing to generate here.
 */
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    const swUrl = new URL("sw.js", new URL(import.meta.env.BASE_URL, location.href)).href;
    navigator.serviceWorker.register(swUrl).catch((error: unknown) => {
      console.warn("service worker registration failed:", error);
    });
  });
}
