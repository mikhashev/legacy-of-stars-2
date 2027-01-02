# Legacy of Stars

![Legacy of Stars Banner](media/legacy_of_stars_v2_variant_1_1280x640_small.jpg)

**[▶ Play in the browser](https://mikhashev.github.io/legacy-of-stars-2/)** - free, nothing to
install, on a computer or a phone, in English or Russian.

## Overview

Legacy of Stars is a turn-based strategy game about humanity's multi-generational effort to make
contact with alien civilizations. As the overseer of Earth's interstellar communication program you
make decisions that span centuries: each turn is one generation (~25 years) with a new director,
messages take years or decades to arrive, and the answers you receive may be friendship, silence,
or a fleet.

Inspired by the "Dark Forest" theory and by the real history of SETI, the game starts on
August 15, 1977 - the night of the WOW! signal - and asks whether Earth should reply.

## Play in the browser

**<https://mikhashev.github.io/legacy-of-stars-2/>**

[![The browser version: the sky around the Sun, a star's dossier and the actions of this generation](media/browser_version_1280x720.jpg)](https://mikhashev.github.io/legacy-of-stars-2/)

- **The First Three Hundred Years** is a guided start: twelve generations, 1977 to 2277. The whole
  game, without that limit, starts from the same page with any sky you name.
- **A map of real stars.** Signals, replies and fleets are drawn where they are this year. The Sun
  opens the Solar System, and a star opens its known planets: each appears in the year it was found
  (NASA Exoplanet Archive).
- **Science you can check.** Every technology says what is known today, what the game assumes, and
  which papers that comes from. New discoveries have a register of their own, with what each means
  for the game.
- After the first visit the game also works offline.

The web version is the same game as the console's. Its rules are a TypeScript copy (`web/src/core/`)
of the Python engine (`src/`) that answers the same to every action; the older way, Python itself
through [Pyodide](https://pyodide.org), is still there with `?core=python` in the address. The
interface is Preact, and the star map is a real 3D scene (Three.js): messages, fleets, Genesis arks
and the front of Earth's own radio leakage move on it as the engine reports them. Saves live in the
browser and can be exported to a file that the console version opens, and the other way round. See
[web/README.md](web/README.md) for the full architecture.

Build and run it locally:

```bash
cd web
npm ci
npm run build      # scripts/build_web_engine.py packs src/ + data/ into public/engine.zip first
npm run preview    # http://localhost:4173 - a file:// page will not do
```

```bash
npm run unit        # Vitest: modules without a browser (the TypeScript core, map, texts, research)
npm test            # Playwright: full playthroughs, the 3D map, animations, desktop and phone layouts
```

## Playing (console)

Requirements: Python 3.9 or newer. No packages to install; the game uses only the standard library.

```bash
git clone https://github.com/mikhashev/legacy-of-stars-2.git
cd legacy-of-stars-2
python run_game.py
```

The start menu offers **New Game**, **Load Game** and **Quit**. The game autosaves after every
generation into `saves/` and you can save manually at any time.

| Key | Action |
|-----|--------|
| 1 | Send a message to a star system (1 AP) |
| 2 | Focus research on a star system (1 AP) |
| 3 | Public outreach campaign (1 AP) |
| 4 | Research technology (free) |
| 5 | Advance to the next generation |
| 6 | Quit |
| 7+ | Situational actions: defensive actions, AI advisor, swan songs, Genesis Project, philosophical crises |
| v | Dossier of a star system (full message history) |
| s | Save game |
| h / ? | The rules, in game |

Action Points renew every generation (2 base, more with high support, funding and a capable
director). Research Points accumulate from funding and from the instruments you build.

## What the game is about

- **Light-speed contact.** Replies travel at light speed; a system 12 light-years away answers a
  generation later. Hostile fleets are far slower, which is the only reason Earth gets time to prepare.
  News obeys the same limit: a launch, a death or an answer to your peace offer is seen only when its
  light arrives. The travel-time rules are [proved in Lean](spec/README.md), and the engine is tested
  against them.
- **Hidden strategies.** Every civilization secretly listens only, broadcasts and befriends,
  answers cautiously, attacks in silence, or baits you with warmth before the fleet. Silence and
  questions about your position are the tells.
- **Three worlds.** A full game starts with your choice of neighbours: many young ones (as in the
  demo), as many but millions of years old, or almost none, which is closest to the published
  estimates. In the quiet worlds most letters are never answered.
- **Discovery.** Real nearby stars (Proxima Centauri, Tau Ceti, TRAPPIST-1 ...) are catalogued
  over the game; detection technologies decide how quickly. Most of them are empty. Some hold the
  final transmissions of extinct civilizations.
- **The Great Filter.** Humanity's biology and technology drift apart. Integration technologies
  (bio-engineering, neural interfaces, consciousness upload) decide whether the self-destruct risk
  grows or recedes after the first thirty generations.
- **Legacy.** Reply to the WOW! signal in 1977 and the answer - if any - arrives in Generation 145, 3,600 years later.
- **Genesis.** Send arks to sterile worlds and, forty generations after landing, meet what grew.

**Winning:** replies from five living civilizations, or from one in the world with almost no
neighbours (contact victory), and/or 15 pieces of Fermi
Paradox evidence (philosophical victory). Both let the game continue.
**Losing:** defunding, self-destruction, or annihilation by a fleet you could not stop.

## Optional AI text

The game is complete without any language model: alien replies, swan songs, the strategic
advisor and the WOW! response all have written versions, and the game contacts nothing on the
network. To have the same texts generated in the console version, set `LOS_ONLINE=1` and run
Ollama or LM Studio locally, or set an Anthropic/OpenAI API key. See
[docs/plans/ai_content_roadmap.md](docs/plans/ai_content_roadmap.md) and `.env.example`.

## Development

```bash
python -m unittest discover -s tests -t . -v          # unit and end-to-end tests (offline)
lean --run spec/TimeSpec.lean | diff --strip-trailing-cr - spec/time_table.csv   # the travel-time proofs
lean --run spec/SignalSpec.lean | diff --strip-trailing-cr - spec/signal_table.csv   # how far a signal is heard
LOS_SLOW=1 python -m unittest tests.test_balance -v   # statistical balance checks over whole games
python scripts/auto_playtest.py --runs 5 --seed 1     # headless playtest report
cd web && npm run parity                              # the TypeScript core against the Python engine
```

Every push to `main` runs the engine's tests, the Lean proofs, the comparison of the two engines and
the front end's unit tests ([web.yml](.github/workflows/web.yml)); the site is updated only if all of
them pass. The browser tests are run by hand before a release.

**The rules are written twice for now.** The browser plays on the TypeScript core (`web/src/core/`), so
it does not have to download Python. The core repeats exactly what the Python engine does: the same
random numbers, texts and saves, compared after every action of thousands of games (`npm run parity`,
`npm run parity:many`). Python stays for one more release and is then archived; until then a change of
a rule is made in both.

```
legacy-of-stars-2/
├── run_game.py                  # launcher: start menu, logging, console setup
├── src/
│   ├── legacy_of_stars_v3.py    # game engine (no I/O): state, actions, generation processing,
│   │                            #   available_actions(), view_state(), events, to_dict()/from_dict()
│   ├── game_interface.py        # console UI: menu, dossier, help, opening scenario, final report
│   ├── save_manager.py          # serialize/deserialize + save files
│   ├── summary.py               # final report and score
│   ├── content.py               # offline text bank (data/templates/*.json)
│   ├── ai_manager.py            # optional LLM client (Ollama / OpenAI-compatible / Anthropic)
│   ├── ai_strategic_advisor.py  # rule-based (or LLM) strategic briefing
│   ├── wow_signal_event.py      # WOW! signal decision and the Generation 145 outcome
│   ├── attack_warning.py        # incoming fleets and defensive actions
│   ├── passive_leakage.py       # Earth's electromagnetic leakage
│   ├── swan_song_messages.py    # final transmissions of extinct civilizations
│   ├── integration_progress.py  # the biological-technological transition
│   ├── philosophical_events.py  # mid-game crises with lasting choices
│   ├── genesis_project.py       # seeding sterile worlds
│   ├── discoveries.py           # new science: what each discovery means for the game
│   ├── civ_timeline.py          # how alien civilizations change over the centuries
│   ├── demo_scenario.py         # the twelve-generation demo
│   ├── textkeys.py, text_provider.py  # texts by key, for translation
│   ├── console.py, ui_text.py   # terminal helpers, help text
│   └── web_api.py               # GameSession: the JSON facade the browser build calls (docs/reference/web_contract.md)
├── data/
│   ├── tech_tree.json           # 45 technologies in 6 tiers, 1977 onward
│   ├── tech_sources.json        # the papers and pages behind each technology's text
│   ├── star_catalog.json        # 94 stars, mostly nearby, with distances and coordinates
│   ├── discoveries.json         # the register of discoveries, with sources
│   ├── exoplanets.json          # their known planets (NASA Exoplanet Archive)
│   ├── i18n/                    # the engine's texts in English and Russian
│   ├── scenarios/               # the twelve-generation demo
│   ├── templates/               # alien replies, swan songs, WOW! texts, special messages
│   └── llm_providers.json       # optional LLM providers
├── scripts/
│   ├── auto_playtest.py         # headless harness used by the tests
│   ├── build_web_engine.py      # packs src/ + data/ into web/public/engine.zip
│   ├── make_web_fixtures.py     # builds web/tests/fixtures/*.json (fleet/reply/Genesis showcase saves)
│   └── record_parity.py, record_many.py  # the Python games the TypeScript core is compared with
├── spec/                        # travel-time and signal rules proved in Lean, and the tables they print
├── tools/                       # text checks (i18n), the exoplanet download
├── tests/                       # unittest suites
├── web/                         # browser front-end: TypeScript, Three.js, Preact (web/README.md);
│                                #   src/core/ is the TypeScript core, the rules the browser plays by
├── docs/                        # design notes, plans, reference and history (docs/README.md)
```

The engine is deliberately free of console I/O: it exposes the list of currently available
actions, a structured event stream and a player-visible state snapshot, so a graphical or web
front-end can be built on it without touching the rules. `src/web_api.py` and `web/` are exactly that.

## Status

**Complete and playable.** Every mechanic described above is implemented, reachable and covered by
tests, both victories are achievable, and a game can be saved and resumed. The browser version is the
one being developed; the console version plays by the same rules. Earlier history and design notes
live in
[docs/plans/development_roadmap.md](docs/plans/development_roadmap.md) and
[docs/design/design_notes.md](docs/design/design_notes.md).

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Credits

- Developed by [Mike Shevchenko](https://github.com/mikhashev)
- Concept inspired by:
  - Scientific principles of interstellar communication
  - [SETI Institute](https://www.seti.org) research
  - [WOW! Signal](https://en.wikipedia.org/wiki/Wow!_signal)
  - Liu Cixin's "Dark Forest" theory
  - David Brin, "The Great Silence" (1983)
- Implementation created using [Personal Context Technology](https://github.com/mikhashev/personal-context-manager/blob/main/use-cases/game-development/README.md)
