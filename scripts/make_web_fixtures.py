"""
Build showcase save fixtures for the web front-end's W4 animations.

Seed-1 games rarely reach the events the star map is built to animate (a hostile fleet, an
alien reply in flight, a landed Genesis colony) within the handful of generations a Playwright
test can afford to play through. This script uses the Python engine directly - the same
`ContactProgram` the console and `src/web_api.py` use - to construct three saves that start
already in those situations, and writes them to `web/tests/fixtures/` for
`web/tests/showcase.spec.ts` to load through the Load screen's "Import JSON file" button.

Nothing here is a new rule: every fixture only sets fields the engine itself would set (a
system's rolled civilization profile, `true_strategy`, `pending_responses`) or calls existing
methods (`send_message`, `genesis.seed_world`, `advance_generation`). The fixtures:

    threat.json   a hostile fleet is inbound, ETA >= 3 generations
    reply.json    a system has a reply in flight (`pending_responses` populated)
    genesis.json  a Genesis ark has landed (`evolution_stage` >= 1)
    gameover.json the run has ended (`game_over`), so loading it opens the final report
    skychange.json a studied civilization whose death is one generation of light away
    look.json     the demo scenario at rest in generation 11 of its reference line of play: a
                  transmission in flight to a star beyond 25 light-years and a fleet whose
                  launch light arrived in the last generation (DEMO_PLAN 8.3)

Usage: python scripts/make_web_fixtures.py            # all of them
       python scripts/make_web_fixtures.py look       # only the ones named
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src import save_manager
from src.civ_timeline import CivEvent, CivState, CivTimeline
from src.legacy_of_stars_v3 import CivilizationStage, ContactProgram, habitability_weight
from src.web_api import GameSession

FIXTURES_DIR = ROOT / "web" / "tests" / "fixtures"
MAX_SEED_ATTEMPTS = 200


def _new_program(seed: int) -> ContactProgram:
    """A fresh offline program, past the 1977 decision (the fixtures load straight to the map)."""
    program = ContactProgram(seed=seed, offline=True, data_dir=ROOT / "data")
    program.drain_events()
    program.wow_signal.reply("")  # standard reply: puts wow.decided = True, matches new_game() + wow_reply
    program.drain_events()
    return program


def _write(program: ContactProgram, name: str) -> None:
    FIXTURES_DIR.mkdir(parents=True, exist_ok=True)
    text = save_manager.serialize(program)
    out = FIXTURES_DIR / name
    out.write_text(text, encoding="utf-8")
    print(f"web/tests/fixtures/{name}: {len(text):,} bytes, generation {program.generation}")


def _force_living_civilization(system, stage: CivilizationStage, strategy: str) -> None:
    """Overwrite one system's rolled profile with a known one - the same fields `_roll_civilization`
    sets, just to fixed values instead of random ones, so the fixture is reproducible."""
    system.has_civilization = True
    system.is_extinct = False
    system.has_swan_song = False
    system.civilization_stage = stage
    system.civilization_age = 100.0
    system.civilization_type = "biological_pure"
    system.civilization_attitude = 0.5
    system.true_strategy = strategy
    system.deception_level = 0.1
    system.has_detected_earth = False
    system.knowledge = 30


# --------------------------------------------------------------------------- threat.json
def make_threat() -> None:
    """A hostile (LA) fleet launched in response to our own message, ETA >= 3 generations."""
    for seed in range(1, MAX_SEED_ATTEMPTS):
        program = _new_program(seed)
        system = next(iter(program.star_systems.values()))
        _force_living_civilization(system, CivilizationStage.DIGITAL, "LA")
        # A farther system gives the (slower-than-light) fleet a longer trip, comfortably past
        # the "ETA >= 3 generations" the plan asks for, whatever this seed's catalog looks like.
        system.distance = 30.0

        program.action_points = max(program.action_points, program.max_action_points, 1)
        program.send_message(system.name, "hello")
        program.drain_events()
        # The fleet is unknown until the light of its launch is back (the round trip, three
        # generations at 30 light-years): play up to the generation that shows it.
        for _ in range(system.get_round_trip_time()):
            if program.pending_attack_warnings or program.game_over:
                break
            if program.pending_philosophical_event is not None:
                program.handle_philosophical_event_choice(0)
            program.advance_generation()
            program.drain_events()

        if program.pending_attack_warnings and not program.game_over:
            warning = program.pending_attack_warnings[0]
            eta = warning.get_etas_remaining(program.generation)
            if eta >= 3:
                _write(program, "threat.json")
                return
    raise SystemExit("make_threat: could not build a fixture with ETA >= 3 within the seed budget")


# --------------------------------------------------------------------------- reply.json
def make_reply() -> None:
    """A system forced to LB with a reply already in flight (`pending_responses`)."""
    for seed in range(1, MAX_SEED_ATTEMPTS):
        program = _new_program(seed)
        system = next(iter(program.star_systems.values()))
        _force_living_civilization(system, CivilizationStage.DIGITAL, "LB")

        # LB's response is a 0.7-0.95 chance per message (game_interface parity, not a fixed
        # certainty), so retry with fresh Action Points until one lands rather than assume the
        # first call succeeds.
        for _ in range(30):
            if system.pending_responses:
                break
            program.action_points = max(program.action_points, 1)
            program.send_message(system.name, "hello")
            program.drain_events()

        if system.pending_responses:
            _write(program, "reply.json")
            return
    raise SystemExit("make_reply: no reply was queued within the seed/attempt budget")


# --------------------------------------------------------------------------- genesis.json
def make_genesis() -> None:
    """A Genesis ark launched and landed (`evolution_stage` >= 1: "Colony founded")."""
    for seed in range(1, MAX_SEED_ATTEMPTS):
        program = _new_program(seed)
        program.genesis.unlocked = True
        program.research_points = 10_000
        program.funding = 100.0
        program.action_points = max(program.action_points, program.max_action_points, 5)

        candidates = sorted(program.star_systems.values(), key=lambda s: s.distance)
        target = next(
            (s for s in candidates
             if not s.has_civilization and not getattr(s, "is_wow_source", False)
             and not s.is_seeded and habitability_weight(s.spectral_type) > 0),
            None,
        )
        if target is None:
            continue  # this seed's five starting systems left no sterile habitable world; try another
        # An ark only launches at a system the program has studied to 20% - the same thing
        # `focus_research` would have raised over a few generations, set directly here.
        target.knowledge = max(target.knowledge, 20)

        ok, message = program.genesis.seed_world(program, target)
        if not ok:
            continue
        program.drain_events()

        world = program.genesis.seeded_worlds[target.name]
        # Advance until the ark lands (evolution_stage 0 -> 1); answer any philosophical crisis
        # generically (choice 0) so it never blocks the loop - the fixture only cares about Genesis.
        for _ in range(50):
            if world.evolution_stage >= 1:
                break
            if program.pending_philosophical_event is not None:
                program.handle_philosophical_event_choice(0)
            program.advance_generation()
            program.drain_events()

        if world.evolution_stage >= 1:
            _write(program, "genesis.json")
            return
    raise SystemExit("make_genesis: no sterile habitable world was found/landed within the seed budget")


# --------------------------------------------------------------------------- gameover.json
def make_gameover() -> None:
    """A finished run: support collapsed and the program was defunded (`game_over`).

    Nothing is forced but the support figure the engine itself checks - drop it under the 10%
    floor `advance_generation` tests and let the engine end the run and write its own
    `game_over_reason`, exactly as a losing playthrough would.
    """
    for seed in range(1, MAX_SEED_ATTEMPTS):
        program = _new_program(seed)
        program.public_support = 5
        for _ in range(10):
            if program.game_over:
                break
            if program.pending_philosophical_event is not None:
                program.handle_philosophical_event_choice(0)
            program.public_support = min(program.public_support, 5)
            program.advance_generation()
            program.drain_events()

        if program.game_over:
            _write(program, "gameover.json")
            return
    raise SystemExit("make_gameover: the program never ended within the seed budget")


# --------------------------------------------------------------------------- skychange.json
def make_skychange() -> None:
    """T6: a studied civilization dies on its own timeline, and one message already sent to it
    is dead on arrival - both explained by the same wave of light, which lands on the very
    next `advance_generation()`.

    Built directly from `CivTimeline`/`CivEvent` (docs/plans/civilization_timelines_plan.md §2,
    §8) rather than rolled, so the fixture is exact: the system's death is dated so that
    `died_year + distance` - the year its light reaches Earth - equals the year one generation
    from now, and a message sent earlier is given a matching `expected_reply_year` and
    `explanation_year` so both the sky-change event and the message's "explained by the light
    of ..." text land on that same generation. All other systems are cleared of civilizations so
    only this one system's history makes news.
    """
    program = _new_program(1)  # generation 1, year 1977 (see _new_program)
    for other in program.star_systems.values():
        other.has_civilization = False
        other.is_extinct = False
        other.has_swan_song = False
        other.timeline = None
        other.knowledge = 0

    system = next(iter(program.star_systems.values()))
    system.distance = 13.0  # round(distance) = 13, chosen so every year below lines up exactly
    system.has_civilization = True
    system.is_extinct = False
    system.has_swan_song = False
    system.civilization_stage = CivilizationStage.DIGITAL
    system.civilization_age = 300.0
    system.civilization_type = "biological_pure"
    system.civilization_attitude = 0.5
    system.true_strategy = "LB"
    system.deception_level = 0.1
    system.has_detected_earth = False
    system.knowledge = 30  # studied (>= 20%, the sky-change observation floor)

    died_year = 2014  # observed_year at generation 3 (year 2027) is 2027 - 13 = 2014
    initial = CivState(alive=True, stage=CivilizationStage.DIGITAL, strategy="LB", attitude=0.5,
                       civ_type="biological_pure", deception=0.1, died_year=None)
    system.timeline = CivTimeline(1900, initial,
                                  [CivEvent(died_year, "extinct", {"has_swan_song": False})])
    # Bring the "as observed now" fields up to date at year 1977 (light from 1964: still alive).
    system.refresh_observation(program.current_year)

    # Advance once so the fixture's "current" generation is 2 (year 2002, light from 1989):
    # still alive as far as Earth can tell - the death's light is exactly one generation away.
    if program.pending_philosophical_event is not None:
        program.handle_philosophical_event_choice(0)
    program.advance_generation()
    program.drain_events()
    if program.generation != 2 or program.current_year != 2002:
        raise SystemExit(f"make_skychange: expected generation 2 / year 2002, got "
                         f"generation {program.generation} / year {program.current_year}")

    # A message sent in Generation 1, dead on arrival (receipt year 2014 == died_year) and
    # never revealed as such until the light of that death reaches Earth - which, by
    # construction, is also 2027: expected_reply_year = send_year + 2*13 = 2027,
    # explanation_year = died_year + 13 = 2027.
    system.messages_sent.append({
        "text": "First contact attempt",
        "generation": 1,
        "arrival_gen": 2,
        "expected_reply_year": 2027,
        "explanation_year": 2027,
        "fate": "died_in_flight",
    })
    program.stats["messages_sent"] = program.stats.get("messages_sent", 0) + 1
    program.stats["messages_died_in_flight"] = program.stats.get("messages_died_in_flight", 0) + 1

    _write(program, "skychange.json")


# --------------------------------------------------------------------------- look.json
LOOK_GENERATION = 11
LOOK_TARGET = "Arcturus"


def make_look() -> None:
    """The look frame's moment, taken from the demo itself rather than built by hand.

    `demo_replay` runs the scenario's recorded reference line of play (DEMO_PLAN 5.3) to the
    start of generation 11 (2227): the letter sent to Arcturus a generation ago is 25
    light-years out of 36.7, and the light of a launch at Luyten 726-8 has just arrived, its
    fleet due after the demo ends. Nothing is set here; the three things the frame needs are
    checked, so a change to the scenario that loses one of them fails this script instead of
    quietly changing the picture. (Generation 4 of the same line is the other such moment:
    a letter to Pollux and a launch at Proxima Centauri.)
    """
    session = GameSession(data_dir=ROOT / "data")
    result = json.loads(session.perform("demo_replay", json.dumps({"generation": LOOK_GENERATION})))
    if not result["ok"]:
        raise SystemExit(f"make_look: the reference line did not replay: {result['message']}")
    view = result["state"]
    target = next((s for s in view["systems"] if s["name"] == LOOK_TARGET), None)
    in_flight = target is not None and target["distance"] > 25 and any(
        sent["arrival_gen"] > view["generation"] and sent["fate"] == "in_flight"
        for sent in target["messages_sent"])
    fresh = [t for t in view["threats"] if view["year"] - 25 < t["launch_seen_year"] <= view["year"]]
    if view["generation"] != LOOK_GENERATION or not in_flight or len(view["threats"]) != 1 or len(fresh) != 1:
        raise SystemExit(f"make_look: generation {LOOK_GENERATION} of the reference line no longer holds a "
                         f"transmission in flight to {LOOK_TARGET} and one threat whose launch light is a "
                         "generation old")
    _write(session.program, "look.json")
    threat = fresh[0]
    print(f"  select={LOOK_TARGET}; threat from {threat['source']}: launched {threat['launch_year']}, "
          f"seen {threat['launch_seen_year']}, now {threat['inferred_distance_ly']} ly out, "
          f"lands {threat['arrival_year']}")


FIXTURES = {"threat": make_threat, "reply": make_reply, "genesis": make_genesis,
            "gameover": make_gameover, "skychange": make_skychange, "look": make_look}


def main(argv=None) -> None:
    names = list(sys.argv[1:] if argv is None else argv) or list(FIXTURES)
    unknown = [name for name in names if name not in FIXTURES]
    if unknown:
        raise SystemExit(f"unknown fixture(s): {', '.join(unknown)}; known: {', '.join(FIXTURES)}")
    for name in names:
        FIXTURES[name]()


if __name__ == "__main__":
    main()
