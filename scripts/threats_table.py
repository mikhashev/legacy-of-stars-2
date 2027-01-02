"""
Who overhears Earth, where a fleet is and what it does when it lands, for the TypeScript core to repeat.

    python scripts/threats_table.py      writes the small table, web/tests/fixtures/core/threats.json

Every row is asked of the engine itself: one star in an otherwise ordinary game, the generation in
which our radio is overheard or a fleet arrives. `record_parity.py` writes more rows.
"""
import json
import logging
import random
import sys
from itertools import product
from pathlib import Path
from typing import Any, Dict, Iterable, Iterator
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src import attack_warning, civ_timeline  # noqa: E402
from src import legacy_of_stars_v3 as engine  # noqa: E402

SMALL = ROOT / "web" / "tests" / "fixtures" / "core" / "threats.json"
FEW, MANY = range(50), range(50, 6050)
Stage = civ_timeline.CivilizationStage
#: Both sides of whole generations of light, sail (4.375 ly) and fusion (3 ly), and the catalogue's ends.
DISTANCES = (1.3, 4.24, 4.37, 4.38, 8.75, 9.0, 9.01, 10.0, 10.01, 11.91, 25.0, 25.01, 43.75, 43.76, 50.0, 64.5, 94.4)
SHARES = (1.0, 0.9, 0.85, 0.7, 0.5, 0.49, 0.2, 0.0)


def chances(program: engine.ContactProgram) -> Iterator[list]:
    for distance, year, leaking in product((1.3, 9.99, 10, 10.01, 11.91, 43.7, 94.4), (1977, 2000, 2001, 2002, 2027, 2052, 2074, 2075, 2077, 5000),
                                           (1.0, 0.7, 0.35, 0.7 * 0.5 * 0.2, 0.0)):
        yield [distance, year, leaking, program.leakage_system.calculate_detection_probability(distance, year, leaking)]


def inhabited(rng: random.Random, program: engine.ContactProgram, strategy: str) -> engine.StarSystem:
    star = engine.StarSystem("Tau Ceti", rng.choice(DISTANCES), "G8.5V")
    star._clear_civilization()
    star.has_civilization, star.civilization_stage, star.true_strategy = True, rng.choice(list(Stage)), strategy
    star.civilization_type, star.knowledge = "biological_pure", 50
    star.set_static_timeline(1000)
    program.star_systems, program.undiscovered = {star.name: star}, []   # nobody else listens
    return star


def overheard(program: engine.ContactProgram, seed: int) -> Dict[str, Any]:
    """One star in the generations in which our radio may have reached it, whoever lives there."""
    rng = random.Random(f"overheard:{seed}")
    star = inhabited(rng, program, rng.choice(("LA", "LBA", "LA", "LBA", "LR")))
    star.is_wow_source, star.has_detected_earth = rng.random() < 0.05, rng.random() < 0.05
    if rng.random() < 0.2:                                    # somebody else by now, or nobody
        star.timeline.events = [civ_timeline.CivEvent(2040, "strategy", "L"), civ_timeline.CivEvent(2090, "extinct", {"has_swan_song": False})]
    program.leakage_multiplier = rng.choice((1.0, 0.7, 0.35))
    program.pending_info_attacks, saved = [], star.to_dict()
    random.seed(seed)
    found = []
    with mock.patch.object(program, "_launch_fleet", lambda _, arrival, light, kind, **more: found.append([kind, light, arrival, more["source_stage"]])):
        for program.generation in range(1, 12):
            program._process_passive_leakage()
            found += [["information", light, light, None] for _, light in program.pending_info_attacks]
            program.pending_info_attacks = []
            if found:
                break
    return {"star": saved, "leaking": program.leakage_multiplier, "seed": seed, "found": found[0] if found else None, "generation": program.generation,
            "marked": star.has_detected_earth, "next": random.random()}


def landed(program: engine.ContactProgram, seed: int) -> Dict[str, Any]:
    """A fleet looked at on its way, and then landing on an Earth with these defences."""
    rng = random.Random(f"landed:{seed}")
    star = inhabited(rng, program, "LA")
    if rng.random() < 0.1:
        star.civilization_stage = None
    kind = rng.choice([*attack_warning.ATTACK_TYPE_LABELS, "void_lance_swarm"])
    detected = rng.randrange(2, 30)
    warning = attack_warning.AttackWarning(star, detected + rng.randrange(1, 40), detected, kind, rng.choice([None, *(stage.name for stage in Stage)]),
                                           rng.choice([None, 1977 + 25 * detected - rng.randrange(0, 90)]))
    defenses = [name for name in ("emergency", "evacuate", "diplomacy") if rng.random() < 0.4]
    for name in defenses:
        {"emergency": warning.apply_emergency_defense, "evacuate": warning.apply_evacuation, "diplomacy": warning.apply_diplomatic_attempt}[name]()
    if rng.random() < 0.05:
        warning.defensive_actions_taken.append("The Old Way: Hiding")
    if "diplomacy" in defenses and rng.random() < 0.7:
        warning.peace_offer = {"answer_gen": detected + star.get_round_trip_time(), "accepted": rng.random() < 0.5, "director": "Dr. Ada Young", "skill": 71}
    saved, views = warning.to_dict(), []
    program.pending_attack_warnings = [warning]
    for program.generation in sorted({detected, (detected + warning.arrival_gen) // 2, warning.arrival_gen, warning.arrival_gen + 1}):
        views.append([program.generation, program.view_state()["threats"][0]])

    earth = {"tech_level": rng.randrange(1, 7), "passive_defense_bonus": rng.choice(SHARES), "von_neumann_defense_bonus": rng.choice(SHARES),
             "wow_damage_reduction": rng.choice((0.0, 0.15, 0.3)), "has_backup_colonies": rng.random() < 0.3, "ultimate_survival": rng.random() < 0.3}
    program.passive_defense_bonus, program.von_neumann_defense_bonus = earth["passive_defense_bonus"], earth["von_neumann_defense_bonus"]
    program.has_backup_colonies, program.ultimate_survival = earth["has_backup_colonies"], earth["ultimate_survival"]
    program.funding = program.public_support = 100
    events = []
    with (mock.patch.object(engine.ContactProgram, "tech_level", earth["tech_level"]),
          mock.patch.object(program, "wow_signal", mock.Mock(attack_damage_reduction=earth["wow_damage_reduction"])),
          mock.patch.object(program, "emit", lambda kind, text, **data: events.append([kind, data])),
          mock.patch.object(program, "_end_game", lambda reason, text: events.append(["end", text.params]))):
        program._resolve_attack(warning)
    kind, data = next(event for event in events if event[0] in ("end", "attack_resolved"))
    fatal = kind == "end"
    blow = {"support_loss": 100 - program.public_support, "funding_loss": 100 - program.funding, "fatal": fatal,
            "reduction": data["reduction"] if fatal else data["damage_reduction_pct"],
            **({"stage": data["stage"]} if fatal else {"severity": data["severity"], "saved_by": data["saved_by"]})}
    return {"star": star.to_dict(), "threat": saved, "defenses": defenses, "views": views, "earth": earth, "blow": blow}


def text(seeds: Iterable[int]) -> str:
    before = logging.root.manager.disable
    logging.disable(logging.CRITICAL)
    seeds = list(seeds)
    rows = {"chances": lambda: chances(engine.ContactProgram(seed=1, offline=True)),
            "overheard": lambda: (overheard(program, seed) for seed in seeds), "landed": lambda: (landed(program, seed) for seed in seeds)}
    program = engine.ContactProgram(seed=1, offline=True)
    parts = [f'"{name}":[\n' + ",\n".join(json.dumps(row, ensure_ascii=False, separators=(",", ":")) for row in made()) + "]" for name, made in rows.items()]
    logging.disable(before)
    return "{" + ",\n".join(parts) + "}\n"


if __name__ == "__main__":
    SMALL.write_text(text(FEW), encoding="utf-8", newline="\n")
    sys.stdout.write(f"{SMALL.name}: {SMALL.stat().st_size} bytes\n")
