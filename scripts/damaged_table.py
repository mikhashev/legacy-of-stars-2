"""
What the Python engine makes of a damaged save, for the TypeScript core to agree with.

A star with something in every field of a save is damaged in one place at a time: each value there
is, at any depth, is left out and then replaced by each of `JUNK`. Python is asked to read the star,
to look at it in every year its light changes, to show it and to write it. A row is the place, the
junk and what came of it: null when Python stopped anywhere on the way. Last messages and fleets
likewise, and a whole game around them: it is read, shown and written.

`record_parity.py` writes the table; the comparison is in `web/tests/parity/damaged.test.ts`.
"""
import copy
import json
import random
import sys
from pathlib import Path
from typing import Any, Callable, Dict, Iterator, List, Tuple

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src import legacy_of_stars_v3 as engine  # noqa: E402
from src import textkeys  # noqa: E402
from src import web_api  # noqa: E402
from src.attack_warning import AttackWarning  # noqa: E402
from src.swan_song_messages import SwanSongManager  # noqa: E402
from src.wow_signal_event import WOW_SOURCE_NAME  # noqa: E402

MISSING = "(missing)"
JUNK = (MISSING, None, "", "x", "7", " +7 ", "7.5", 7, -7.9, True, False, [], [1], {}, {"x": 1}, "GOLDEN", 1e-3)
REFERENCE = {"key": "bank.1caba0", "params": {"system": "Tau Ceti", "earth_excerpt": "Hello"}}
STAR: Dict[str, Any] = {
    "name": "Tau Ceti", "distance": 11.91, "spectral_type": "G8.5V", "ra": 26.02, "dec": -15.94, "has_civilization": True,
    "civilization_age": 400, "civilization_stage": "DIGITAL", "is_extinct": False, "extinct_years_ago": None, "has_swan_song": False,
    "true_strategy": "LR", "deception_level": 0.25, "civilization_type": "biological_pure", "civilization_attitude": 0.5,
    "timeline": {
        "origin_year": 1577,
        "initial": {"alive": True, "stage": "DIGITAL", "strategy": "LR", "attitude": 0.5, "civ_type": "biological_pure", "deception": 0.25, "died_year": None},
        "events": [{"year": 2050, "kind": "stage", "value": "INTERPLANETARY"}, {"year": 2100, "kind": "strategy", "value": "LB"},
                   {"year": 2100, "kind": "attitude", "value": 0.7}, {"year": 2200, "kind": "extinct", "value": {"has_swan_song": True}}]},
    "knowledge": 65.5,
    "observations": [{"year": 1977, "observed_year": 1965, "summary": "digital era", "summary_key": "dossier.obs.stage",
                      "summary_params": {"stage": "DIGITAL"}, "changed": False}],
    "messages_sent": [{"text": "Hello", "generation": 2, "arrival_gen": 3, "expected_reply_year": 2026, "explanation_year": 2212, "fate": "died_in_flight"},
                      ["An old one", 1]],
    "pending_responses": [["We hear you.", 5]], "pending_response_refs": [REFERENCE],
    "received_messages": ["We heard you.", "Words of an old save."], "received_refs": [REFERENCE, None],
    "is_seeded": False, "has_detected_earth": True, "is_wow_source": False,
}
SONGS: Dict[str, Any] = {"next_tech_discount": 0.25, "swan_songs": [
    {"system_name": "Tau Ceti", "category": "archive", "extinct_years_ago": 12, "civ_age": 150000.5, "civ_type": "failed_transition",
     "discovered": False, "message": None},
    {"system_name": "Vega", "category": "plea", "extinct_years_ago": 900, "civ_age": 4200, "civ_type": None, "discovered": True, "message": "Help."}]}
#: Of a save older than histories: the same people, who never change.
OLD_STAR = {**STAR, "timeline": None, "observations": [], "messages_sent": [], "pending_responses": [], "received_messages": []}
THREAT = {"source": "Tau Ceti", "arrival_gen": 9, "detected_gen": 4, "attack_type": "fusion_strike", "source_stage_name": "INTERPLANETARY",
          "launch_year": 2030, "defensive_actions_taken": ["Evacuation"], "defense_multiplier": 0.7,
          "peace_offer": {"answer_gen": 6, "accepted": True, "director": "Dr. Ada Young", "skill": 71}}
STATE = {"generation": 12, "start_year": 1977, "funding": 70, "research_points": 49.5, "public_support": 90, "game_over": False,
         "game_over_reason": "All is over.", "pledge_due_gen": 14, "leakage_multiplier": 1.25, "max_action_points": 3}
#: Something in every part, and no more than that. What is inside a star, a song and a warning is damaged above.
GAME: Dict[str, Any] = {
    "seed": 71, "civ_seed_base": 72, "world": "rare", "scenario": {"id": "first_300_years", "last_generation": 13}, "state": STATE,
    "flags": {"passive_defense_bonus": 1.5, "warning_time_bonus": 1, "has_solar_sails": True},
    "undiscovered": ["Vega", "Wolf 359"], "star_systems": [STAR, {"name": "Sirius", "distance": 8.6}, {"name": WOW_SOURCE_NAME, "distance": 1800, "is_wow_source": True}],
    "directors": [{"name": "Dr. Ada Young", "skills": {"diplomacy": 0.75, "science": 0.5, "administration": 0.25},
                   "traits": ["Direct"], "generation": 1}],
    "technologies": {"genetic_pacification": {"researched": True, "chosen_doctrine": "Gentle Guidance"},
                     "quantum_radio": {"researched": False, "chosen_doctrine": None}},
    "active_doctrines": ["Gentle Guidance"], "pending_attack_warnings": [THREAT], "pending_info_attacks": [["Tau Ceti", 15]],
    "leakage_history": [[1935, 1.0], [2102, 0.5]],
    "pending_launches": [{"system": "Tau Ceti", "detect_gen": 14, "arrival_gen": 18, "source_stage": "DIGITAL", "attack_type": "fleet",
                          "note": " It left.", "launch_year": 2270, "news": "They left.", "news_ref": REFERENCE}],
    "wow_signal": {"decided": True, "wow_replied": True, "wow_reply_message": "Hello", "attack_damage_reduction": 0.5,
                   "outcome": None, "wow_source_name": WOW_SOURCE_NAME},
    "swan_songs": SONGS, "scanned_for_swan_song": ["Sirius"],
    "integration": {"integration_level": 0.5, "integration_events": [{"source": "A talk", "amount": 0.25, "new_level": 0.5}]},
    "discoveries": ["light_speed", "naked_singularity"], "probes": [{"discovery": "six_body_limit", "distance_ly": 5, "report_gen": 14}],
    "philosophical_events": {"events": {"biology_tech_gap": {"has_triggered": True, "chosen_option": "A choice"}}},
    "pending_philosophical_event": "expansion_instinct", "fermi_evidence": {"extinction_evidence": 1},
    "genesis": {"unlocked": True, "seeds_this_gen": 1, "worlds": [
        {"system_name": "Sirius", "seed_gen": 2, "arrival_gen": 5, "evolution_stage": 1, "is_hostile": False, "is_destroyed": False,
         "resolved": False, "outcome": None},
        {"system_name": "Tau Ceti", "seed_gen": 2, "arrival_gen": 5, "evolution_stage": 3, "is_hostile": False, "is_destroyed": False,
         "resolved": True, "outcome": "friendly", "pending_greeting": "Hello.", "pending_greeting_ref": REFERENCE, "greeting_arrival_gen": 14}]},
    "stats": {"messages_sent": 1}, "achievements": ["silent_wisdom"],
    "generation_log": [{"action": "send_message", "summary": "Sent", "summary_key": "log.send_message", "summary_params": {"system": "Vega"},
                        "cost": "1 AP", "cost_key": "cost.ap", "cost_params": {"n": 1}}],
    "game_over_reason_ref": {"key": "gameover.unspecified", "params": {}},
}
#: Generations in which each change of the star is still on its way, and in which it has come.
GENERATIONS = (1, 3, 4, 5, 6, 9, 10, 40)


def places(value: Any, path: Tuple = ()) -> Iterator[Tuple]:
    if path:
        yield path
    for key, item in value.items() if isinstance(value, dict) else enumerate(value) if isinstance(value, list) else ():
        yield from places(item, (*path, key))


def damaged(whole: Any, path: Tuple, junk: Any) -> Any:
    found = copy.deepcopy(whole)
    holder = found
    for key in path[:-1]:
        holder = holder[key]
    if junk == MISSING:
        del holder[path[-1]]
    else:
        holder[path[-1]] = junk
    return found


def star(program: engine.ContactProgram, data: Any) -> Dict[str, Any]:
    read = engine.StarSystem.from_dict(data)
    program.star_systems = {read.name: read}
    written, seen = json.loads(json.dumps(read.to_dict())), []
    for program.generation in GENERATIONS:
        year = program.current_year
        read.refresh_observation(year)
        seen.append({"view": program.view_state()["systems"][0], "summary": textkeys.fields("summary", read.observation_summary(year))})
    return {"written": written, "seen": seen}


def songs(_: engine.ContactProgram, data: Any) -> Dict[str, Any]:
    manager = SwanSongManager.from_dict(data)
    for song in manager.swan_songs.values():
        json.dumps([song._context(), song.rewards])            # what a discovery would ask of it
    return {"written": manager.to_dict()}


def threat(program: engine.ContactProgram, data: Any) -> Dict[str, Any]:
    source = engine.StarSystem.from_dict(STAR)
    program.star_systems = {source.name: source}
    warning = AttackWarning.from_dict(data, program.star_systems)
    program.pending_attack_warnings = [warning] if warning else []
    written, seen = [json.loads(json.dumps(one.to_dict())) for one in program.pending_attack_warnings], []
    for program.generation in GENERATIONS:
        seen.append(program.view_state()["threats"])
    if warning and warning.source_stage_name is not None:
        engine.CivilizationStage[warning.source_stage_name]   # what the landing would ask for
    program.pending_attack_warnings = []
    return {"written": written, "seen": seen}


def game(_: engine.ContactProgram, data: Any) -> Dict[str, Any]:
    session = web_api.GameSession()
    random.seed(5)
    seen = json.loads(session.load(json.dumps({"format_version": 1, "program": data})))
    return {"written": json.loads(session.save())["program"], "seen": seen}


def damaged_elsewhere(path: Tuple) -> bool:
    return path[0] in ("star_systems", "pending_attack_warnings") and len(path) > 2 or path[0] == "swan_songs" and len(path) > 1


WHOLE: Dict[str, Tuple[Any, Callable[[engine.ContactProgram, Any], Dict[str, Any]]]] = {
    "star": (STAR, star), "old star": (OLD_STAR, star), "songs": (SONGS, songs), "threat": (THREAT, threat), "game": (GAME, game)}


def rows() -> Iterator[Dict[str, Any]]:
    program = engine.ContactProgram(seed=1, offline=True)
    for what, (whole, read) in WHOLE.items():
        yield {"what": what, "path": [], "junk": None, "saved": whole, "read": read(program, copy.deepcopy(whole))}
        for path in places(whole):
            if what == "game" and damaged_elsewhere(path):
                continue
            for junk in JUNK:
                saved = damaged(whole, path, junk)
                try:
                    found = json.loads(json.dumps(read(program, copy.deepcopy(saved)), allow_nan=False))
                except Exception:  # whatever it is, `save_manager` calls the save damaged
                    found = None
                yield {"what": what, "path": list(path), "junk": junk, "saved": saved, "read": found}


def text() -> str:
    found: List[str] = [json.dumps(row, ensure_ascii=False, separators=(",", ":")) for row in rows()]
    return "[" + ",\n".join(found) + "]\n"
