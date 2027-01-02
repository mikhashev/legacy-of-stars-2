# Legacy of Stars — web contract (W0)

The JSON protocol between the browser front-end and the Python engine, as implemented in
`src/web_api.py`. This is the specification the TypeScript types (`ViewState`, `GameEvent`,
`PerformResult`) are written from. Every field below is derived from the code; when the engine
changes, this document and `tests/test_web_api.py` change with it.

---

## 1. Message protocol

One `GameSession` per game, living in the Pyodide worker. Everything crossing the boundary is a
**JSON string** built from plain types only (`json.dumps` is called without a `default=` hook, so a
non-serializable value fails here rather than silently in the browser).

```python
class GameSession:
    def __init__(self, data_dir: Path | None = None, offline: bool = True)
    def new_game(self, seed: int | None = None, scenario: str | None = None) -> str   # ViewState JSON
    def load(self, save_json: str) -> str                # ViewState JSON
    def save(self) -> str                                # save-file JSON (save_manager.serialize)
    def state(self) -> str                               # ViewState JSON
    def perform(self, action_id: str, params_json: str = "{}") -> str   # PerformResult JSON
```

- `data_dir` — where `star_catalog.json`, `tech_tree.json` and `templates/` are read from. Default:
  the repository `data/`. A directory that does not exist raises `FileNotFoundError` at
  `new_game()`/`load()`.
- `scenario` — names a curated scenario (`"first_300_years"`), which brings its own seed: with
  a scenario and no `seed`, that seed is used and `state.demo` is the scenario's block (§9). A
  `seed` given together with a scenario plays the scenario's rules on that seed (the seed search
  and the tests do). An unknown scenario raises `demo_scenario.ScenarioError`.
- `offline` — defaults to `True`; the browser build has no `urllib`, so the engine uses its written
  content bank instead of an LLM.
- `state()` and `save()` raise `RuntimeError` before `new_game()`/`load()`. `load()` raises
  `save_manager.SaveError` for text that is not a save of format version 1; its text is one of
  three keyed ones (`message.save.not_a_save`, `.other_version`, `.damaged`), and the game in
  progress, its undo and its random stream stay as they were. In the browser the worker answers
  `{"refused": {key, params}, "message"}` instead and `EngineBridge.load` rejects with
  `SaveRefused`. `perform()` never raises: every failure comes back as `ok: false`.
- `new_game()` and `load()` discard any events queued during construction, so the event stream a
  front-end sees comes only from `perform()`.
- Saves are byte-compatible with the console's `saves/*.json`.

### PerformResult

```jsonc
{
  "ok": true,                 // the engine applied the action
  "message": "...",           // program.message, or facade text for actions the engine leaves silent
  "message_key": "...",       // with "message_params": the text reference of `message` (§8); absent
                              //   when the message is words alone (a protocol error, an allow-listed text)
  "events": [ /* GameEvent */ ],
  "state": { /* ViewState */ },   // null only when no game is in progress
  "needs": null,              // or a follow-up request, see §4
  "undo": {"available": true, "depth": 1},   // this session's undo stack, see §7
  "data": { }                 // present only for the actions marked "data" in §3
}
```

`ok` semantics: `ok` means *the engine applied this action*. It is decided per action from
observable state — action points spent, a flag flipped, a technology now researched, the engine's
own return value — never by parsing `message`. Engine refusals (`"Not enough Action Points!"`,
`"System X not found in database."`, a locked technology, a defence already taken) come back as
`ok: false` with that message. One deliberate exception: a swan-song scan that finds nothing is
`ok: true`, because it ran and cost an action point.

`events` are the events emitted by this action only (`program.drain_events()`), in order.

### Failure messages produced by the facade itself

| Situation | `message` |
|---|---|
| No game yet | `no game in progress: call new_game() or load() first` (with `"state": null`) |
| Unknown `action_id` | `unknown action 'x'. Known actions: ...` |
| `params_json` not a JSON object | `params is not valid JSON (...)` / `params must be a JSON object` |
| Missing/ill-typed parameter | `missing or invalid parameter 'system' (expected a non-empty string)` |
| Out-of-range index | `parameter 'threat' must be between 0 and N` |
| Action absent from `state.actions` | `action not available now` |
| Game already over | `the game is over: <game_over_reason>` |
| Demo scenario ended | `the demo has ended: the first three hundred years are played` |
| Unexpected engine exception | `internal error in action 'x': ...` |

The availability check applies to all actions except the ungated ones: `wow_reply`, `wow_silent`,
`compose_director_message`, `choose_doctrine`, `summary`, `help`, `undo`, `demo_replay`. Once
`state.game_over` is true, or `state.demo.ended`, only `summary` and `help` still work (and the
debug action `demo_replay`, which starts a game of its own).

### Differences from the console dispatcher

- `advance_generation` does **not** autosave (the browser stores saves itself).
- The "answer the philosophical crisis first" refusal names the `respond_event` action instead of a
  numeric menu key.
- The console forces the 1977 decision before the first turn; the facade does not gate other actions
  on it. Show the opening scene while `state.wow.decided` is `false`.

---

## 2. Parameter types

`system` — star system **name** (`state.systems[].name`), not an index.
`tech` — technology id (`state.technologies.available[].id`).
`threat` — **0-based** index into `state.threats` (i.e. `state.threats[i].index - 1`).
`choice` — **0-based** option index.
Integers may be sent as JSON numbers or as decimal strings.

---

## 3. Actions

| `action_id` | params | ok when | notes |
|---|---|---|---|
| `send_message` | `{system, text}` | a message was queued (`stats.messages_sent` grew) | `text` may be empty; costs 1 AP. Refused for a post-biological civilization without the matching technology. The reply, if any, is decided by the civilization as it will be when the signal *arrives* (`year + round(distance)`), so a target that is alive and talkative in every observation we have may still answer nothing; `message` never says which. |
| `focus_research` | `{system}` | 1 AP was spent | Crossing 20 % knowledge on an inhabited system adds support and RP to `message`. |
| `public_outreach` | `{pledge?: bool}` | 1 AP was spent | `pledge: true` promises discoveries for a larger gain; refused while a promise is open. |
| `research_tech` | `{tech}` | the technology is now researched | Sets `needs` when the technology carries a doctrine choice (§4). Free (costs RP, not AP). |
| `choose_doctrine` | `{tech, choice}` | a doctrine was recorded | Ungated follow-up to `research_tech`; `message` keeps the research text and appends the doctrine summary, as in the console. |
| `advance_generation` | `{}` | the generation counter grew | Refused while `state.pending_event` is set. Emits most of the game's events. |
| `defend` | `{threat, defense}` | a defensive action was recorded or the threat was removed | `defense` ∈ `"emergency"` (all AP, −50 %), `"evacuate"` (1 AP, −30 %), `"diplomacy"` (1 AP, may turn back a low-deception trap). Diplomacy is `ok: true` once the offer is sent; what came of it is an event one round trip of light later. Refused for free when the fleet lands before an answer could be seen. |
| `consult_advisor` | `{}` | the advisor ran this generation | Free, once per generation; needs the AI Strategic Advisor technology. |
| `listen_swan_song` | `{system}` | 1 AP was spent | A scan that detects nothing is still `ok: true`. The target must be studied to 20 % knowledge (see `swan_song_targets`); an unstudied system is refused for free with *"Study the system first: 20% knowledge is needed before a deep scan."*, checked **before** the extinction refusal so that message cannot leak either. |
| `genesis_seed` | `{system}` | `GenesisProject.seed_world` returned success | Costs 1 AP + 500 RP + 20 % funding; one world per generation; the target must be studied to 20 % knowledge (see `genesis.targets`). |
| `respond_event` | `{choice}` | the choice was applied | `choice` indexes `state.pending_event.choices`. |
| `wow_reply` | `{text}` | the 1977 decision was open | Opening scene. Empty/absent `text` sends the standard message; longer text is truncated at 500 characters. `data`: `{message, message_full, excerpt, arrival_gen: 73, response_gen: 145, replied: true}` — `message` and `message_full` are both the whole stored reply (at most 500 characters), `excerpt` its first 100 characters plus `...`, which is what the console prints. |
| `wow_silent` | `{}` | the 1977 decision was open | `data`: `{replied: false, attack_damage_reduction: 0.15}`. |
| `compose_director_message` | `{}` | always | Returns the director's draft in `message`; decides nothing. `data`: `{draft}`. Feed it back as `wow_reply`'s `text`. |
| `undo` | `{}` | a snapshot was on the stack | Steps one action back (§7). Ungated. `ok: false` with `"nothing to undo"` when the stack is empty. |
| `summary` | `{}` | always | `message`: `build_summary()` text. `data`: `{score, score_breakdown: {label: points}}`. Works after game over. |
| `help` | `{}` | always | `message`: the console's `HELP_TEXT`. `data`: `{ai}` (the AI provider description). |
| `demo_replay` | `{generation}` | the reference line replayed | Debug only. Starts a fresh game of the demo scenario and replays its recorded reference line of play (`data/scenarios/first_300_years.json`) to the **start** of `generation`, 1 to 13 (for 1: after the 1977 decision; for 13: the ended demo). The game in progress, if any, is replaced; it also works before `new_game()`. `events` is empty and the undo stack is cleared, so the result is a state at rest. A generation outside 1-13 is `ok: false`. Ungated, not undoable. |

`state.actions` lists the ids the engine currently offers, with `label`, `cost` and `needs` — use it
to build the action bar; the ungated actions above (including `undo`) are never in it.

---

## 4. Doctrine follow-up flow

1. `perform("research_tech", {"tech": "genetic_pacification"})`
2. Result: `ok: true`, and

```jsonc
"needs": {
  "kind": "doctrine",
  "tech_id": "genetic_pacification",
  "name": "Genetic Pacification Doctrine",
  "description": "…",
  "options": [ {"index": 0, "name": "…", "description": "…"},
               {"index": 1, "name": "…", "description": "…"} ]
}
```

3. The UI shows the options and calls
   `perform("choose_doctrine", {"tech": "genetic_pacification", "choice": 1})`.

The technology is already researched at step 2; only the doctrine's effects (integration, support,
self-destruct risk, funding) are still pending. An out-of-range `choice` is rejected with `ok: false`
— unlike the console, the facade does not silently default to option 0. `state.active_doctrines`
lists the names in force.

---

## 5. GameEvent

```jsonc
{"kind": "response_received", "text": "…", "data": {…}, "generation": 12}
```

`text` is the engine's English (sometimes multi-line with emoji). Beside it, on every kind, go
`text_key` and `text_params`, the text reference of §8: a front-end renders the event from them, or from `kind` and `data`, and never shows `text`
itself outside the allow-list. `generation` is the generation the event was emitted in. `data`
keys per kind:

| `kind` | `data` | emitted by |
|---|---|---|
| `generation_start` | `year` (int) | start of `advance_generation` |
| `crisis` | *(none)*, or `system` (str) for the last two | integration crisis, ecological collapse, a fleet that did not turn back, the mirror civilization's answer |
| `bonus` | *(none)*, or `system` (str) for a fleet | Intuitive director's +50 RP, a fleet seen to turn back |
| `response_received` | `system` (str), `text` (str, the reply), `first` (bool), `knowledge_gain` (int, the points of knowledge the reply added), and `template_id` (str), `params` when the reply is a bank text (§8) | a reply arrives |
| `system_discovered` | `system` (str), `distance` (float, LY) | telescopes catalogue a star |
| `attack_warning` | `system` (str), `arrival_gen` (int), `eta` (int), `attack_type` (str), `cause` (`message`: it left when our message reached them \| `trap`: a friendly reply masked it \| `leakage`: they found us by our own leakage \| `genesis` \| `none`) | a hostile launch is detected |
| `attack_resolved` | `system` (str), `support_loss` (int), `funding_loss` (int), `severity` (`SIGNIFICANT` \| `ADVANCED` \| `DEVASTATING`), `attack_type` (str), `actions_taken_ids` (list of `emergency` \| `evacuate` \| `diplomacy`), `damage_reduction_pct` (int), `saved_by` (`none` \| `defenses` \| `colonies` \| `evacuation`: what kept a devastating strike from ending the game) | a fleet strikes Earth |
| `info_attack` | `system` (str), `attack_type` (`corrupted_technology` \| `societal_manipulation` \| `false_hope_signal` \| `philosophical_weapon`), and what it cost: `rp_loss`, `support_loss`, `funding_loss` (ints, those that apply) | an information weapon lands |
| `sky_change` | `system` (str), `observed_year` (int), `change` (`stage_up` \| `silence` \| `extinction` \| `activity`), and for `stage_up` `observed_stage` (the `CivilizationStage` name the light shows) | new light from a system studied to 20 % knowledge shows it changed: it advanced a stage (`stage_up`), fell silent leaving an automated beacon (`silence`) or leaving nothing (`extinction`), or first appeared where the sky was quiet (`activity`). Emitted at the start of `advance_generation`, before replies are delivered; a `silence` or `extinction` also adds +1 extinction Fermi evidence. Strategy and attitude changes are never observable and never emitted |
| `philosophical_event` | `event_id` (str) | a crisis needs an answer |
| `briefing` | `idle_generations` (int) | the mission analyst volunteers a briefing after 2, 4, 6 … generations in which the player took no action; the text is the advisor's rule-based briefing under one "Mission analyst's briefing (the program has been idle for N generations):" line. Needs neither the AI Strategic Advisor technology nor the once-per-generation consultation, and changes no rule |
| `fermi_evidence` | `kind` (str), `amount` (int), `total` (int), `reason` (str) with `reason_key`, `reason_params` | evidence gained (announced ones only) |
| `achievement` | `name` (str), `id` (str: the name in lower case with `_` for everything that is not a letter or digit, `the_wow_response`) | achievement unlocked |
| `genesis` | `system` (str), and either `stage` (str) or `outcome` (`ally` \| `hostile`) | a seeded world progresses or decides |
| `victory` | `contacts` (list[str]) for the contact victory, `explanation` (str) with `explanation_key`, `explanation_params` for the philosophical one | victory reached (the game continues) |
| `wow` | *(none)* | the Generation 145 outcome |
| `game_over` | `reason` (str) with `reason_key`, `reason_params` | the program ends |

`attack_type` values: `fleet`, `laser_sail_probe`, `fusion_strike`, `wow_fleet`, `genesis_fleet`,
`mirror_fleet` (labels in `state.threats[].type_label`).

Suggested UI weight: modal for `wow`, `victory`, `game_over`, `attack_warning`,
`philosophical_event`, `attack_resolved`, `briefing`; journal line for the rest (a `sky_change`
is a journal line plus a flash on the star, never a modal).

---

## 6. ViewState

Produced by `ContactProgram.view_state()` — the single source of truth. Nothing hidden (true
strategies, deception levels) ever appears here.

| Field | Type | Meaning |
|---|---|---|
| `generation` | int | 1-based; one generation = 25 years |
| `year` | int | `start_year + (generation - 1) * 25` |
| `start_year` | int | always 1977 |
| `director.name` | str | the current director |
| `director.traits` | list[str] | trait names |
| `director.trait_ids` | list[str] | the same traits by id, in the same order (`cautious`, `bold`, `analytical`, `intuitive`, `diplomatic`, `direct`, `patient`, `efficient`, `visionary`, `traditional`) |
| `director.skills` | `{diplomacy, science, administration}` → float 0–1, 2 decimals | effective skills |
| `status.action_points` | int | AP left this generation |
| `status.max_action_points` | int | AP pool this generation |
| `status.funding` | float | 0–100; below 20 ends the game |
| `status.public_support` | float | 0–100; below 10 ends the game |
| `status.knowledge_base` | float | 0–100, general xeno-knowledge |
| `status.research_points` | int | RP in hand |
| `status.passive_rp` | float | RP income per generation after the integration efficiency modifier |
| `status.tech_level` | int | 1 + highest researched tier (1–6) |
| `status.self_destruct_risk` | float | per-generation probability (4 decimals), capped at 0.08 |
| `status.ecological_risk` | float | per-generation probability, capped at 0.30 |
| `status.broadcast_radius` | float | leakage front in LY, grows 25 LY per generation |
| `status.leakage_multiplier` | float | 1.0 = full leakage, 0.0 = silence |
| `status.integration_level` | float | 0–1; tier 5 research needs 0.40 |
| `status.integration_status` | str | human-readable integration label, with `integration_status_key`, `integration_status_params` |
| `active_doctrines` | list[str] | doctrine names in force |
| `active_doctrine_ids` | list[str] | the same doctrines as `<technology id>.<option index>` (`genetic_pacification.0`), in the same order |
| `active_effects` | list[str] | every permanent modifier currently in force, as short display lines (`ContactProgram.active_effects()`): the 1977 silence, the defensive/warning/survival technologies, leakage mitigation, propulsion and contact unlocks, the integration penalties or bonus in force, and one line per active doctrine. Derived from engine state only, empty at the start of a game; render it as a list, never parse it |
| `effect_keys` | list[`{key, params}`] | the text reference of each line of `active_effects`, in the same order |
| `systems[]` | list | known star systems, in discovery order |
| `systems[].index` | int | 1-based position (the console's menu number) |
| `systems[].name` | str | the id used in action parameters |
| `systems[].distance` | float | light-years, 1 decimal |
| `systems[].spectral_type` | str \| null | e.g. `"M5.5V"`; drives the map colour |
| `systems[].ra`, `.dec` | float \| null | J2000 degrees, for the 3D map |
| `systems[].knowledge` | int | 0–100; 0 hides the description, 20 reveals a civilization, lists an extinct one in `swan_song_targets` and enables swan song recovery |
| `systems[].description` | str | with `description_key`, `description_params` when not empty. What is known (empty while `knowledge` is 0), read in the observed frame: it describes the system as of `observed_year`, so a civilization that has already died on its own timeline is still described as alive until the light of that death arrives |
| `systems[].round_trip_generations` | int | generations for a message and its reply |
| `systems[].observed_year` | int | the year the light we are looking at left this system: `year - round(distance)`. Everything `description` says describes the system in *that* year, not now - show it as "observed as of {observed_year}". It can be at or below zero for a distant source (the WOW! source is 1,800 LY away), which the front-end writes as "{n} BC" on the astronomical convention (year 0 = 1 BC). `focus_research` states the same fact in its `message` |
| `systems[].observations[]` | `{year, observed_year, summary, summary_key, summary_params, changed}` | the dated history of what this system's light showed, oldest first (at most 30 kept). `year` is the in-game year we looked, `observed_year` the year that light left the system, `summary` one line ("digital era, cautious", "Silent for 0 years."). Written by Focus Research and by every generation whose new light changed something for a system at 20 %+ knowledge; empty for a save written before the observed frame |
| `systems[].messages_sent[]` | `{text, generation, arrival_gen, expected_reply_year, explanation_year, fate, all_clear_year}` | (`all_clear_year`: §9) our transmissions and what became of them. `generation` is when it was sent, `arrival_gen` when it reaches the target, `expected_reply_year` the in-game **year** an answer would arrive (`send year + 2 x distance`). `fate` is one of `"in_flight"` (a reply may still be coming), `"replied"` (one came), `"nobody"` (there was nobody who could answer, and we could already see that when we sent it) or `"unanswered"` (`expected_reply_year` has passed and nothing came). `explanation_year` is the year an observation explains the silence - the send year for `"nobody"`, the year the light of the target's death reaches Earth when it died before our signal landed - and is **null until that year has come**: the engine knows a target that will be gone on arrival, and the player must not, so neither `fate` nor `explanation_year` ever says so early. For a system studied below 20 % knowledge `fate` is never `"nobody"` for a new message and `explanation_year` stays null, so sending cannot reveal whether anyone lives there. A save written before this field existed loads its messages as `"in_flight"` |
| `systems[].responses` | list[str] | replies received so far |
| `systems[].response_refs` | list[`{template_id, params}`] | the bank reference of each reply, aligned with `responses`. Present only when **every** reply of the system has one: a reply kept by a save from before replies carried references is words alone, and a list with a gap would misalign the two |
| `systems[].next_reply_window_gen` | int \| null | the next generation in which an answer to one of our messages *could* arrive, counted from when each was sent and the distance. It is the same whether or not a reply is coming |
| `systems[].contacted` | bool | at least one reply received |
| `systems[].is_seeded` | bool | a Genesis ark is on its way or has landed |
| `catalog.known` | int | systems on the target list |
| `catalog.total` | int | catalogued stars (94 in `data/star_catalog.json`, out to ~160 LY) |
| `catalog.undiscovered` | int | catalogued stars not yet resolved, in reach or not |
| `catalog.discovery_chance` | float | chance per generation of resolving one |
| `catalog.reach_ly` | float \| null | how far the telescopes can resolve a new star, in light-years: the highest researched **Detection** tier decides it (tier 0 -> 20, 1 -> 35, 2 -> 60, 3 -> 100, 4+ -> the whole catalogue, reported as `null`). Stars beyond it stay in `undiscovered` and cannot be drawn until a deeper tier is researched, which is what puts the 4-6 generation one-way delays in the mid-game rather than at generation one |
| `catalog.within_reach` | int | of `undiscovered`, how many lie inside `reach_ly`; `undiscovered - within_reach` is what a new Detection tier would unlock |
| `threats[]` | list | inbound attacks whose launch light has reached Earth; one still unseen is not listed anywhere |
| `threats[].index` | int | 1-based; `defend` takes `index - 1` |
| `threats[].source` | str | system name |
| `threats[].attack_type` | str | see §5 |
| `threats[].type_label` | str | display name, e.g. `"fusion strike fleet (0.12c)"` |
| `threats[].eta` | int | generations remaining (0 = arriving) |
| `threats[].arrival_gen`, `.arrival_year` | int | when it lands |
| `threats[].source_distance` | float | LY, for the trajectory |
| `threats[].enemy_stage` | str | `CivilizationStage` name or `"UNKNOWN"` |
| `threats[].defense_pct` | int | damage reduction accumulated |
| `threats[].actions_taken` | list[str] | `"Emergency Defense Protocol"`, `"Evacuation"`, `"Diplomatic Contact"` |
| `threats[].actions_taken_ids` | list[str] | the same, as the `defend` action's `defense` values: `emergency`, `evacuate`, `diplomacy` |
| `threats[].launch_year`, `.launch_seen_year`, `.inferred_distance_ly` | int, int, float | when the fleet left, when the light of that reached us, where it must be now (§9) |
| `technologies.researched` | list[str] | technology ids (includes the five pre-1977 legacy ones) |
| `technologies.available[]` | `{id, name, tier, cost, cost_now, description, year_context, locked}` | researchable now; `cost` is the listed price, `cost_now` (int) what `research_tech` would take this turn, with the director and a swan song's discount counted; `locked` is null or the reason string. `year_context` has `year_context_key`, `year_context_params`, and `locked`, when it is a string, `locked_key`, `locked_params`; `name` and `description` are rendered from `id` |
| `fermi_evidence` | `{extinction_evidence, dark_forest_evidence, cooperation_evidence, great_filter_evidence, total, goal}` | ints; `goal` is 15 |
| `contacts` | int | living civilizations that answered |
| `contacts_goal` | int | 5 |
| `victory` | bool | contact victory reached |
| `philosophical_victory` | bool | Fermi answer reached |
| `genesis.unlocked` | bool | the ark programme is available |
| `genesis.summary` | str | multi-line status text; with `summary_key`, `summary_params` |
| `genesis.targets[]` | str[] | system names an ark may be launched at: studied to **20 % knowledge or more**, sterile, habitable, unseeded, not the WOW! source — the Genesis picker lists exactly these. The knowledge floor is what keeps the list from revealing where nobody lives before the player has looked; `genesis_seed` refuses an unstudied system with *"Study the system first: 20% knowledge is needed before launching an ark."*, checked **before** the has-civilization refusal so that message cannot leak either |
| `genesis.worlds[]` | `{system_name, seed_gen, arrival_gen, evolution_stage, is_hostile, is_destroyed, resolved, outcome}` | seeded worlds (`evolution_stage` 0 = in transit … 4 = spacefaring, as Earth knows it: one light-time behind) |
| `swan_song_targets[]` | str[] | system names a deep scan may be pointed at: studied to **20 % knowledge or more** (the level at which `systems[].description` says *EXTINCT*), known to be extinct, not already scanned to a null result, not already recovered - the swan-song picker lists exactly these. Whether a system holds an archive is what the scan is for, so a silent system stays listed until one scan empties it; the list never reveals which systems hold archives, nor how many exist |
| `pending_event` | null \| `{id, name, description, choices: [{name, description}]}`, each `name` and `description` with its `_key` and `_params` | the philosophical crisis blocking `advance_generation` |
| `public_interest` | `{news: bool, quiet_generations: int, quiet_loss: int, fade_loss: float, talks_in_a_row: int, pledge: null \| {year, found, needed}}` | what moves public support at the end of this generation. `news`: a discovery has happened (a study that crosses 20, 40, 60 or 80 % knowledge, a change in the sky, a reply, a recovered archive). `quiet_loss`: what its absence will cost. `fade_loss`: a fifth of the support above 50 wears off. Each talk with Earth in a row brings half of the one before. These rules hold in full through generation 20 and weaken evenly until generation 30, where the two losses are 0 and talks in a row bring their full gain |
| `discoveries` | `[{id, year, status, in_force, probe_report_year}]` | the register of discoveries (`data/discoveries.json`), entries published by this year only. `status`: `measured`, `proved`, `claimed` (not reviewed), `disputed` (later work finds no sign of it) or `refuted`. `in_force`: the game began with it. `probe_report_year`: when the report of a probe sent there arrives, or null. Words: `discovery.<id>.title`, `.claim`, `.limits`, `.game`, `.report` |
| `wow` | `{decided: bool, replied: bool, outcome: null \| "silence" \| "friendly" \| "hostile", source, arrival_year, expected_reply_year}` | the 1977 decision and its Generation 145 result. The last three are the system our reply is going to, the year it lands there (3777) and the year an answer could first be back (5577): arithmetic of the distance only. They are null when no reply was sent and once `outcome` is known |
| `achievements` | list[str] | unlocked achievement names |
| `achievement_ids` | list[str] | the same achievements by id, in the same order (see `achievement` in §5) |
| `stats` | dict[str, int] | `messages_sent`, `responses_received`, `attacks_scheduled`, `attacks_survived`, `attacks_landed`, `info_attacks`, `swan_songs_found`, `systems_discovered`, `events_resolved`, `techs_researched`, `worlds_seeded`, `messages_replied`, `messages_nobody`. The engine also counts `messages_died_in_flight`, `messages_silent` and `passive_detections` for the balance harness (`program.stats`); they change the moment a hidden decision is made, so they are not published |
| `generation_log[]` | `{action, summary, summary_key, summary_params, cost, cost_key, cost_params}` | what the player has done in the current generation, oldest first (`action` is the action id, `summary` the sentence to show, `cost` a short string like `"1 AP"`). Written by the engine's own action methods, emptied by `advance_generation`, and part of a save. Display only |
| `actions[]` | `{id, label, cost, needs}` | what the engine offers now; `needs` lists the parameter names the UI must collect (`system`, `text`, `tech`, `threat`, `defense`, `choice`). A non-empty `cost` has `cost_key`, `cost_params`; `label` is rendered from `id`. `public_outreach` also has `support_gain` (int): the points of public support it would add now, 0 at 100, and `pledge`: `{support_gain, loss, needed, year}`, the terms of a promise of discoveries (what it adds, what breaking it costs, how many are owed before which year), null while one is open. Empty once the demo has ended |
| `game_over` | bool | the run has ended |
| `game_over_reason` | str | why (empty while playing), with `game_over_reason_key`, `game_over_reason_params` |
| `demo` | null \| object | the demo scenario's block (§9); `null` in an ordinary game |

---

## 7. Undo

`GameSession` keeps an in-memory undo stack: before every action that can change the game it
pushes `(program.to_dict(), random.getstate())`. `perform("undo")` pops one snapshot, rebuilds
the program with `ContactProgram.from_dict(...)` and restores the RNG.

- **Not pushed:** `advance_generation` (it ends the generation and *clears* the stack instead),
  `help`, `summary`, `compose_director_message`, and `undo` itself.
- **Dropped again** when the engine refused the action (`ok: false`): an action that changed
  nothing is not a step worth stepping back over.
- **Cleared** by `advance_generation`, `new_game()` and `load()`. Depth is capped at 20.
- **The RNG is part of the snapshot.** Restoring it means redoing an undone action produces
  exactly the same outcome, so undo cannot be used to re-roll an alien's reply or the
  answer to an offer of peace.
- **Never saved.** `save()` serializes the program only; a save round trip starts with an empty
  stack. `state.generation_log` *is* saved - it is game state, not session state.

Every `perform` result carries the state of the stack alongside `needs`, so a front-end can
enable or disable its "Undo last" control without a second call:

```jsonc
"undo": {"available": true, "depth": 2}
```

An empty stack answers `ok: false` with `message: "nothing to undo"`. The console
(`game_interface.py`) has no undo: it drives a `ContactProgram` directly, and the snapshots
live on the web facade's `GameSession`. It asks for confirmation before advancing instead,
listing the same `generation_log`.

---

## 8. Text references (languages)

A player-facing text is a **key plus parameters**, and the same key renders in every language.
The engine keeps every English field of this document exactly as it is, byte for byte, and
sends the reference beside it; the front-end renders from the reference with `t(key, params)`
(`web/src/i18n/index.ts`) and shows the English only for a field on the allow-list
(`tools/i18n/allow.json`), inside `data-i18n-fallback`. The names below are final and are
declared, optional, in `web/src/types.ts`. The engine emits all of them. Every key, with its
English and its parameters, is listed by `python scripts/list_text_keys.py` (add `--examples`
for a real sentence per key).

| English field | reference |
|---|---|
| `GameEvent.text` | `text_key`, `text_params` on the event itself, for every kind; `data` also says what the sentence says (§5), for a front-end that renders from `kind` and `data` |
| `response_received.data.text`, `systems[].responses[]`, the `wow_reply` and `compose_director_message` texts | `template_id` and `params` in the same `data`; `systems[].response_refs[]` of `{template_id, params}`, aligned with `responses` |
| `systems[].description`, `systems[].observations[].summary`, `generation_log[].summary`, `PerformResult.message`, `game_over_reason`, `actions[].cost`, `status.integration_status`, a technology's `year_context` and `locked`, `game_over.data.reason`, `fermi_evidence.data.reason` | beside each, `<field>_key` and `<field>_params` (`description_key`, `description_params`, `message_key`, ...). A field this table misses gets its reference the same way; `types.ts` accepts any `*_key` / `*_params` pair on these objects |
| `active_effects[]` | `effect_keys[]` of `{key, params}`, in the same order |
| `director.traits[]`, `active_doctrines[]`, `achievements[]`, `threats[].actions_taken[]`, `achievement.data.name` | parallel id lists `director.trait_ids[]`, `active_doctrine_ids[]`, `achievement_ids[]`, `threats[].actions_taken_ids[]`, and `achievement.data.id` |
| `actions[].label`, `threats[].type_label`, `threats[].enemy_stage`, `attack_resolved.data.severity`, a technology's `name` and `description`, doctrine and option names | ids already in the contract; no new field |

**Parameter values.** A star is its `systems[].name`; a technology its id; a doctrine
`<technology id>.<option index>`; an achievement and a trait their id; a stage the
`CivilizationStage` name as `threats[].enemy_stage` has it (`PRE_RADIO`, `EARLY_RADIO`, `DIGITAL`,
`INTERPLANETARY`, `INTERSTELLAR`, `POST_BIOLOGICAL`, and `UNKNOWN`); an attack type, a severity
and a defence the values the contract already uses for them; a year and a generation plain
integers; a percentage the number alone, signed where the sentence is. An attitude is `cautious`, `hostile` or
`friendly`. A text made of other texts carries them as nested references or, when they are
simply stacked, as the reserved `text.join`.

**What has no reference** (for `tools/i18n/allow.json`): the messages of
`summary` and `help`, and `summary`'s `data.score_breakdown` labels and `help`'s `data.ai`; a reply, a swan song or the director's draft while
`src/content.py` returns it without a `template_id`; and the facade's protocol errors, which
the built game cannot raise (no game in progress, an unknown action or technology, a missing
or malformed parameter, an internal error, a reference line that no longer replays).

**The reference.** `{"key": str, "params": {name: value}}`. A value is a string (shown as
written), a number (shown in the language's format), a bool, `null`, a nested reference
(rendered first, in the same language) or a list of those. The engine passes raw values - a
star's name, a year, a technology id - and never says what a value means: the catalogue string
does, with its placeholder (`{system, star}`, `{year, year}`, `{tech, key, tech.name.}`,
`{years, plural, one {...} other {...}}`; the whole format is described at the top of
`web/src/i18n/index.ts`). A reference says only what the English beside it says and is present
only when that English is.

**In the engine** (`src/textkeys.py`): `textkeys.text("key", english, **params)` returns
`english` itself - a `str`, equal byte for byte - carrying `.key` and `.params`;
`textkeys.fields("summary", value)` gives `{"summary": ..., "summary_key": ..., "summary_params": ...}`
(the key only for a non-empty `Text`); `textkeys.join(parts, sep)` is `sep.join(parts)` with
every part's reference kept, under the reserved key `text.join` (`{"parts": [...], "sep": "\n"}`),
which both sides render without a catalogue string; `textkeys.ref(value)` and
`textkeys.restore(english, ref)` carry a reference through a save. Any other `str` operation
on a `Text` returns a plain `str` and drops the reference.

**Bank texts.** A `template_id` is an opaque catalogue key: the front-end renders it with
`t(template_id, params)` like any other. A bank function returns a `Text` whose key is the
`template_id`, and `textkeys.template_fields(value)` gives `{"template_id": ..., "params": ...}`
to merge into the `data` that carries the English. The id names nothing hidden: not the
strategy, the category or the civilization type the bank files are grouped by.

**Where the strings are**, one table per language, all in the same format, merged by the web
build and checked by `python tools/i18n/check.py` (L1):

| file | holds |
|---|---|
| `data/i18n/<lang>.json` | the keys the engine emits, technology and trait names, star names (`star.<slug>`: `star.tau_ceti`; a designation such as TRAPPIST-1 has no key and is shown as written) |
| `data/templates/<name>.<lang>.json` | bank texts: a flat map from `template_id` to text |
| `web/src/i18n/ui.<lang>.ts` | interface-only strings |
| `web/src/<layer>/strings.<lang>.ts` | strings a layer draws itself (scene captions) |
| `data/i18n/glossary.json` | terms: `[{id, forms: {en: [...], ru: [...]}, title, text}]`, `title` and `text` being catalogue keys; a string marks a term as `[[id|shown text]]` |

---

## 9. Light facts and the demo block

| field | type | meaning |
|---|---|---|
| `systems[].messages_sent[].all_clear_year` | int | the year of the generation in which a fleet launched on reading this message would land: the send year plus 25 x the `fleet` rule (`all_clear` in `spec/time_table.csv`). Never earlier than send year + 11 x distance; present whatever the fate |
| `threats[].launch_year` | int | the year the fleet left its star, recorded when the launch is scheduled and hidden until its light arrives |
| `threats[].launch_seen_year` | int | `launch_year` plus the light-time rounded up to a whole year (`launch_seen` in the table); never later than the current year for a listed threat, and inside the generation that first lists it |
| `threats[].inferred_distance_ly` | float, 1 decimal | where the fleet must be now, from Earth: `source_distance` minus speed x years since `launch_year`, never below 0 |
| `threats[].peace_answer_gen`, `.peace_answer_year` | null \| int | while an offer of peace is on its way: the generation, and its year, in which the fleet would be seen to turn, two light-times after the offer wherever the fleet is. The same whoever reads it; whether they agree is hidden until then, and the fleet stays listed |
| `demo` | null \| object | `null` outside the scenario |
| `demo.scenario` | str | `"first_300_years"` |
| `demo.last_generation` | int | 12 |
| `demo.ended` | bool | true once generation 13 is reached; then `actions` is empty and only `summary` and `help` are answered. `game_over` stays false |
| `demo.still_in_flight[]` | `{kind, system, year}` | `kind` is one of `message`, `reply_window`, `all_clear`, `fleet`, `ark`, `wow_reply`; derived from the rest of `ViewState` and nothing else |

**The launch dates.** A fleet launched on reading our message: the light of its launch comes
back with the reply, `2 x distance` years after we transmit, and `launch_seen_year` is that
instant rounded up once; `launch_year` is one light-time (rounded up) before it, so the two
dates never show light arriving early and the launch is dated within a year of the moment the
message is read. A fleet provoked by our leakage is dated the year it noticed us. A warning
from a save written before the year was recorded gets one derived from its arrival generation
and its speed, no later than its launch light allows. The speeds are `ATTACK_SPEED_C` in
`src/attack_warning.py`: 0.10 c for `fleet`, `wow_fleet`, `genesis_fleet` and `mirror_fleet`,
0.12 c for `fusion_strike`, 0.175 c for `laser_sail_probe`. `inferred_distance_ly` is computed
from the unrounded distance, in thousandths of a light-year, and rounded half up.

**What the all-clear does not include.** With the Early Warning Network researched, a fleet
that has been seen lands two generations later than the bare rule; its own `arrival_year` says
so, the message's `all_clear_year` does not move.

**`still_in_flight`**, oldest year first, then in the order of the kinds above: a `message` is
a transmission whose `arrival_gen` is still ahead (the year of that generation); a
`reply_window` a message whose `fate` is `in_flight` (`expected_reply_year`); an `all_clear` a
message whose `all_clear_year` is still ahead, unless its `fate` is `nobody` or `threats[]`
already lists a fleet from that star, whose own date stands instead; a `fleet` a listed
threat (`arrival_year`); an `ark` a Genesis ark whose `arrival_gen` is still ahead (the year of
that generation); `wow_reply` the 1977 reply while no outcome is known (the year of
generation 73, `system` being the WOW! source's name). Identical triples are listed once.

**The scenario.** `data/scenarios/first_300_years.json` holds the seed, the stars added to the
starting target list (they are ordinary catalogue stars and are not counted as discoveries),
the result of the seed search and the reference line of play. `python
scripts/find_demo_seed.py` searches and checks the seed; `python scripts/record_demo_play.py`
plays and records the line. A save carries the scenario (`program.scenario`), so a demo game
reloads as one.

---

## 10. Debug and test contract

**URL parameters**, read once by `web/src/debug.ts` (`debugParams`):

| parameter | effect |
|---|---|
| `seed=<int>` | new game with this seed, start screen skipped |
| `demo=1` | `new_game(scenario="first_300_years")`, start screen skipped |
| `gen=<n>` | with `demo=1`: `demo_replay` to the start of generation n, then the main screen |
| `select=<star name>` | that star selected whenever the main screen is entered |
| `lang=en` \| `ru` \| `xx` | the language, over the saved setting; `xx` is the pseudo-locale (English, each string wrapped in ⟦ ⟧ and about a third longer) |
| `mute=1` | no AudioContext is created |
| `ui=0` | the interface hidden, scene only (`#app[data-ui="0"]`) |
| `reduce=1` | reduced effects |
| `debug=1` | publish the hooks in a production build and change nothing else |

**`window.__los`**, in dev builds and whenever a parameter above is present: `ready` (engine
booted, no engine call open, fonts loaded, and every registered layer at rest - for the scene:
the last state drawn, no glide running), `state()`, `info()` (`drawCalls`, `triangles`,
`programs`, `textures`, `frameMs`, `gpu` from the layer registered as `"scene"`, plus
`engineReadyMs`, `build`, and every layer's whole `info()` under `providers`), `errors[]`,
`load(saveJson)` (rejects when the engine refuses the save), `register(name, provider)`,
`provider(name)`, `params`. A layer registers with `register` from `web/src/debug.ts`:
`{info?(), ready?(), ...anything a test should reach}`. `window.__losMap` is unchanged.

**`#app`** carries `data-ready`, `data-phase`, `data-generation`, `data-systems`,
`data-lang` (`en`, `ru`, `xx`) and `data-demo-ended` (`true`, `false`).

**The bus** (`web/src/bus.ts`), published by the store only: for every applied action one
`action` (`{id, params, generation}`) and then one `event` per engine event, in the engine's
order; a refused action publishes nothing; `game` (`{reason: "new" | "load" | "end", view}`)
when a session starts or ends.

**`data-testid`** names of DEMO_PLAN 5.4 present on today's interface: `region-status`,
`region-dossier` (`data-system`), `scene-canvas` (`data-scale`), `status-year`,
`status-generation`, `status-director`, `gauge-funding`, `gauge-support`, `gauge-ap`
(`data-value`), `star-label` (`data-star`, `data-mood`), `dossier-title`,
`dossier-observed-year`, `dossier-reply-window`, `action-<action_id>` (`data-disabled`),
`fleet-inferred` (`data-source`), `sheet-open-help`, `sheet-help`, `sheet-open-saves`,
`sheet-saves`, `sheet-journal`, `region-ribbon`, `ribbon-item`, `dossier-all-clear`,
`fleet-seen`, `sheet-technology`, `sheet-settings`, `setting-language`, `hint`, `end-card*`,
`home-body` (`data-body`).

Names beyond 5.4, for what a test has to press on the way: `start-seed`, `start-new`,
`start-import` (the file input); `action-wow_reply`, `action-wow_silent`, `opening-option`
(`data-option`: `custom`, `draft`, `standard`), `opening-begin`; `dialog`, `dialog-close`,
`dialog-option` (`data-value`: a system name, a technology id or an index), `dialog-text`,
`dialog-confirm`; `event-modal` (`data-kind`), `event-continue`, `event-respond`;
`doctrine-option` (`data-value`); `toast`; `map-home`, `map-focus`, `map-solar`, `map-scale`,
`map-effects`, `map-list` (`data-value` on the two toggles); `start-demo`; `sheet-stars` with
rows `[data-system]`; `sheet-close` (`dialog-close` inside `sheet-technology`); `hint-dismiss`;
`toast` (`data-tone`), `status-director` (`data-name`), `dossier-reply-window` and
`dossier-all-clear` (`data-year`); `summary`.

**`npm run shot -- --params "<query>" [--fixture <name>] --out <png> [--w 1920 --h 1080] [--no-build]`**
renders one frame once `__los.ready` holds, prints `__los.info()` as one JSON line and exits
non-zero when `errors[]` is not empty.
