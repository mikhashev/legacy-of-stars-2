"""
The demo scenario "The First Three Hundred Years" (DEMO_PLAN 3 and 5.3).

1977 to 2277, generations 1 to 12, on one curated seed. The scenario changes no rule. It adds
three things to an ordinary game:

- a few bright far stars on the starting target list, so that a transmission can be seen in
  flight across several handovers (discovery alone resolves the nearest stars first and would
  not reach 25 light-years in twelve generations);
- an end: once generation 13 is reached the game offers nothing more, and `view_state()["demo"]`
  says so;
- `demo.still_in_flight`, the end card's list of everything that outlives the demo. It is
  worked out from the rest of `view_state()` and from nothing else, so it can show only what
  the screen already shows.

`data/scenarios/first_300_years.json` holds the seed, the starting stars and the reference line
of play that `replay()` runs for the debug action `demo_replay`.

Nothing here draws a random number of its own or reads the clock: a scenario game is still a
seed plus an ordered list of actions.
"""
import json
from pathlib import Path
from typing import Any, Dict, List, Optional

from .wow_signal_event import WOW_ARRIVAL_GENERATION, WOW_SOURCE_NAME

SCENARIO_ID = "first_300_years"
SCENARIOS = (SCENARIO_ID,)
GENERATION_YEARS = 25

#: `demo.still_in_flight[].kind`, in the order items of one year are listed.
KINDS = ("message", "reply_window", "all_clear", "fleet", "ark", "wow_reply")


class ScenarioError(ValueError):
    """An unknown scenario, or a scenario file that cannot be used."""


def load(scenario: str, data_dir: Path) -> Dict[str, Any]:
    """The scenario's definition from `data/scenarios/<scenario>.json`."""
    if scenario not in SCENARIOS:
        raise ScenarioError(f"unknown scenario {scenario!r}; known: {', '.join(SCENARIOS)}")
    path = Path(data_dir) / "scenarios" / f"{scenario}.json"
    try:
        with open(path, "r", encoding="utf-8") as handle:
            spec = json.load(handle)
    except (OSError, json.JSONDecodeError) as exc:
        raise ScenarioError(f"scenario file unavailable: {path} ({exc})") from exc
    if spec.get("scenario") != scenario:
        raise ScenarioError(f"{path} does not define the scenario {scenario!r}")
    return spec


def default_data_dir() -> Path:
    """The repository's `data/`, where the scenario file lives unless a session says otherwise."""
    from .legacy_of_stars_v3 import DATA_DIR  # the engine imports this module

    return DATA_DIR


def new_program(scenario: str = SCENARIO_ID, seed: Optional[int] = None, offline: bool = True,
                data_dir: Optional[Path] = None):
    """A fresh game of the scenario; `seed` overrides the scenario's own (the seed search)."""
    from .legacy_of_stars_v3 import DATA_DIR, ContactProgram  # the engine imports this module

    spec = load(scenario, Path(data_dir) if data_dir is not None else DATA_DIR)
    program = ContactProgram(seed=int(spec["seed"]) if seed is None else seed, offline=offline,
                             data_dir=data_dir)
    begin(program, spec)
    return program


def begin(program, spec: Dict[str, Any]) -> None:
    """Turn a freshly generated game into the scenario's first day.

    The starting stars join the target list after the five the engine drew, in the order the
    file gives. Each is an ordinary catalogue star and is rolled like any other, from the
    game's own stream; they are not counted as discoveries.
    """
    for name in spec.get("starting_stars", []):
        entry = program._catalog_entry(name)
        if entry is None or name in program.star_systems:
            continue
        system = program._make_system(entry)
        program.star_systems[name] = system
        program._observe_system(system)
        program._log_system_profile(system)
        if name in program.undiscovered:
            program.undiscovered.remove(name)
    program.scenario = spec["scenario"]
    program.scenario_last_generation = int(spec["last_generation"])


def _year(view: Dict[str, Any], generation: int) -> int:
    return int(view["start_year"]) + (int(generation) - 1) * GENERATION_YEARS


def still_in_flight(view: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Everything in `view` whose date is still ahead, oldest date first.

    A pure function of a `ViewState` (without its `demo` block):

    - `message`: a transmission that has not reached its star, with the year of its arrival
      generation;
    - `reply_window`: a message a reply may still come to, with `expected_reply_year`;
    - `all_clear`: a message whose `all_clear_year` is still ahead, unless we already knew
      nobody was there to read it, or a fleet from that star is already listed: its own date
      says more, and an all-clear beside it would contradict it;
    - `fleet`: a listed threat, with its arrival year;
    - `ark`: a Genesis ark in transit, with the year of its arrival generation;
    - `wow_reply`: the 1977 reply, with the year it reaches the source, while the answer is open.

    Two transmissions to one star in one generation share their dates and are listed once.
    """
    now = int(view["year"])
    generation = int(view["generation"])
    found = set()
    fleets_from = {threat["source"] for threat in view["threats"]}
    wow_open = bool(view["wow"]["replied"]) and view["wow"]["outcome"] is None
    for system in view["systems"]:
        for sent in system["messages_sent"]:
            if int(sent["arrival_gen"]) > generation:
                found.add(("message", system["name"], _year(view, sent["arrival_gen"])))
            if sent["fate"] == "in_flight":
                found.add(("reply_window", system["name"], int(sent["expected_reply_year"])))
            if (sent["fate"] != "nobody" and system["name"] not in fleets_from
                    and int(sent["all_clear_year"]) > now):
                found.add(("all_clear", system["name"], int(sent["all_clear_year"])))
    for threat in view["threats"]:
        found.add(("fleet", threat["source"], int(threat["arrival_year"])))
    for world in view["genesis"]["worlds"]:
        if int(world["arrival_gen"]) > generation and not world["is_destroyed"]:
            found.add(("ark", world["system_name"], _year(view, world["arrival_gen"])))
    # The source is on the target list, under this name, from the moment we answer.
    if (wow_open and WOW_ARRIVAL_GENERATION > generation
            and any(system["name"] == WOW_SOURCE_NAME for system in view["systems"])):
        found.add(("wow_reply", WOW_SOURCE_NAME, _year(view, WOW_ARRIVAL_GENERATION)))
    ordered = sorted(found, key=lambda item: (item[2], KINDS.index(item[0]), item[1]))
    return [{"kind": kind, "system": system, "year": year} for kind, system, year in ordered]


def block(program, view: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """`view_state()["demo"]`: `None` outside the scenario."""
    if program.scenario is None:
        return None
    return {
        "scenario": program.scenario,
        "last_generation": int(program.scenario_last_generation),
        "ended": bool(program.demo_ended),
        "still_in_flight": still_in_flight(view),
    }


def reference_actions(spec: Dict[str, Any], generation: int) -> List[Dict[str, Any]]:
    """The reference line of play up to the start of `generation`, as `{action, params}` rows.

    The file keeps the opening and then one list per generation; the handover that ends a
    generation is not written down, it is added here.
    """
    play = spec["reference_play"]
    last = int(spec["last_generation"])
    if not 1 <= generation <= last + 1:
        raise ScenarioError(f"generation must be between 1 and {last + 1}")
    if len(play["generations"]) < generation - 1:
        raise ScenarioError(f"the reference line of play stops before generation {generation}")
    rows = [dict(row) for row in play["opening"]]
    for turn in play["generations"][:generation - 1]:
        rows.extend(dict(row) for row in turn)
        rows.append({"action": "advance_generation", "params": {}})
    return rows
