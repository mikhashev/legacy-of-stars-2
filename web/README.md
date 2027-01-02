# Legacy of Stars 2: web front end

The game in a browser. The rules run in a worker, the main thread talks JSON to it through `src/bridge.ts`,
by the contract in `docs/reference/web_contract.md`. The interface is
Preact and plain CSS, the star map is three.js. Everything is self-hosted and works offline
after the first visit.

There are two engines with the same answers: the TypeScript core (`src/core/`, run by
`src/coreWorker.ts`), and the Python engine it was copied from (`src/` in the folder above, run
unchanged in [Pyodide](https://pyodide.org) by `src/worker.ts`). `defaultCore.ts` names the one a build plays on; `LOS_CORE=ts` or
`LOS_CORE=python` builds and tests the other into a folder of its own, and `core=ts` or
`core=python` in the address takes either one in any build.

Comments that cite `DEMO_PLAN` or `GDD` mean the author's working notes, which are not published.

Under 1000 pixels of width (a phone, a tablet held upright) the interface is four tabs instead
of three regions over the sky: `src/ui/compact.ts`, `src/ui/Tabs.tsx`, `tests/ui/phone.spec.ts`.

## Run

```bash
cd web
npm ci
npx playwright install chromium      # once, for the tests and the frames
npm run build                        # engine.zip, typecheck, dist/
npm run preview                      # http://localhost:4173
```

Python 3.12 must be on `PATH` as `python` (or set `PYTHON`): the build takes a newer one too,
`npm run parity` only 3.12. A `file://` page will not do: a worker needs a server.

| Command | What it does |
|---|---|
| `npm run dev` | engine.zip, then Vite with live reload on port 5173 |
| `npm run typecheck` | `tsc --noEmit`, strict |
| `npm run unit` | Vitest: `tests/unit/**`, pure modules, no browser |
| `npm run parity` | The TypeScript core (`src/core/`) against games the Python engine plays and records; about a minute on eight free cores and up to ten on one, needs Python 3.12. Fails on any way through the engine no game takes, unless `scripts/parity_gaps.txt` says why |
| `npm run parity:many` | The big comparison: 2,500 games from seeds used nowhere else, a hundred of them 200 generations long; about four minutes. Fails on any difference, and when a thing the game can do was met too seldom |
| `npm test` | Playwright: builds, serves on port 4173, runs `tests/**/*.spec.ts` |
| `npm run shot -- --params "demo=1&gen=3&lang=ru" --out a.png` | one frame of the game |
| `npm run shot:store` | the store frames in every language, into `store-frames/` |

`public/engine.zip` (built by `scripts/build_web_engine.py`) and `public/pyodide/` (copied from
`node_modules` by `vite.config.ts`) are generated and git-ignored.

## URL parameters

`demo=1` starts the demo slice; `gen=<n>` plays its reference line up to generation n;
`select=<star>` opens a dossier; `lang=en|ru`; `mute=1`; `debug=1` publishes `window.__los` and
`window.__losMap`, the hooks the tests read. The full list is in `src/debug.ts` and in
`docs/reference/web_contract.md`.

## Where things are

| Path | What is there |
|---|---|
| `src/store.ts` | the one application state; only the store calls the engine |
| `src/core/` | the rules of the game in TypeScript, moved from `src/` of the folder above; the game does not use them yet |
| `src/types.ts` | the contract with the engine, typed by hand |
| `src/bus.ts` | engine events for the scene and the sound |
| `src/saves.ts` | saves in `localStorage`, export and import |
| `src/ui/` | the three regions over the sky (`StatusRegion`, `Dossier`, `Ribbon`), the sheets, the dialogs, the 1977 opening, the end card; keys in `keys.ts` |
| `src/scene/` | the star map: `StarMap.ts` owns the renderer and the camera, `effects.ts` what is in flight, `overlay.ts` and `labels.ts` the captions |
| `src/scene/home/` | the map of the Solar System; each distance carries its source |
| `src/audio/` | six cues and the room tone, synthesised; there are no audio files |
| `src/i18n/` | `t()`, and the interface strings in English and Russian |
| `src/styles/` | `tokens.css` holds the look's numbers, `ui.css` uses them |

Three rules hold the front end together:

1. **Nothing here is a rule of the game.** A year, a distance or a date on screen is read from
   the engine's state. The scene only interpolates between two states it was given.
2. **No text is written in code.** Every word goes through `t()`. Strings live in
   `src/i18n/ui.*.ts`, `src/scene/strings.*.ts` and, for the engine, `data/i18n/`.
   `tools/i18n/check.py` compares the languages and `tools/i18n/scan_ui.py` looks for literals.
3. **Colour is never the only sign.** A fleet, a reply and our own light also differ in shape
   and in words, and "Effects: fewer" removes movement without removing a fact.

## Offline

After a build, `vite.config.ts` writes `dist/sw.js`, which caches exactly the files of that
build. The cache's name is a hash of the files' contents, so a new engine never shares a cache
with an old one. Saves are in `localStorage` and the worker does not touch them.
