"""
Stars as the Python engine makes them and as Earth sees them, for the TypeScript core to repeat.

    python scripts/star_table.py      writes the small table, web/tests/fixtures/core/stars.json

One game of the table is the whole catalogue rolled from one stream. Every star with somebody on it
is then looked at in the years around each change and each arrival of its light, by someone who
knows less and more of it, and at last its people are rolled anew, as the start of a game may do.
`record_parity.py` writes many more games than the small table has.
"""
import itertools
import json
import random
import sys
from pathlib import Path
from typing import Any, Dict, Iterable, List

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src import legacy_of_stars_v3 as engine  # noqa: E402
from src import textkeys  # noqa: E402

SMALL = ROOT / "web" / "tests" / "fixtures" / "core" / "stars.json"
STARS = json.loads((ROOT / "data" / "star_catalog.json").read_text(encoding="utf-8"))["stars"]
#: How well the star is studied, in turn: both sides of every border of the texts.
KNOWLEDGE = (0, 19, 20, 39.5, 40, 59, 60, 79.9, 80, 100, 50)
#: Types the catalogue does not have.
TYPES = (None, "", " ", "(?)", "G8III", "k0iv", "K0IV-V", "G2V? (candidate)", "DA2", "B8IV", "O5V", "A1V", "F5IV-V", "T6", "Q", "WN5", " m4v ")
SEEDS = range(1)


def reading(star: engine.StarSystem, year: int, before: Any) -> Dict[str, Any]:
    beacon = star.observed_swan_song(year)
    return {
        "year": year, "knowledge": star.knowledge, "observed_year": star.observed_year(year), "state": star.observed(year).to_dict(),
        "silent": star.observed_silent_years(year), "swan_song": beacon, "change": engine.observed_change(before, star.observed(year), beacon),
        "died": star.refresh_observation(year) is not None, "fields": [star.is_extinct, star.extinct_years_ago, star.has_swan_song],
        "description": textkeys.fields("text", star.describe_civilization(year)),
    }


def watch(star: engine.StarSystem, knowledge: Iterable[float], years: List[int]) -> Dict[str, Any]:
    readings, before = [], star.observed(years[0] - 25)
    for year in years:
        star.knowledge = next(knowledge)
        found = reading(star, year, before)
        before = star.observed(year)
        changed = found["change"] is not None
        star.record_observation(year, changed=changed)
        found["repeated"] = star.record_observation(year, changed=changed) is not None
        readings.append(found)
    return {"readings": readings, "after": star.to_dict()}


def game(seed: int) -> Dict[str, Any]:
    random.seed(seed)
    engine.set_civ_seed_base(seed)
    engine.set_world("crowded")
    knowledge = itertools.cycle(KNOWLEDGE)
    stars = [(entry, engine.StarSystem(**entry)) for entry in STARS]
    rows = []
    for number, (entry, star) in enumerate(stars):
        row: Dict[str, Any] = {"entry": entry, "made": star.to_dict()}
        if star.has_civilization:
            light = round(star.distance)
            years = {1977, 2002} | {event.year + light + late for event in star.timeline.events for late in (-1, 0)}
            row["watched"] = watch(star, knowledge, sorted(year for year in years if year >= 1977)[:14])
            old = engine.StarSystem.from_dict({**row["made"], "timeline": None})
            row["without_history"] = watch(old, knowledge, [1977, 2400])
        star.reroll_civilization(f"again:{seed}:{number}")
        row["rolled_again"] = star.to_dict()
        rows.append(row)
    return {"seed": seed, "next": random.random(), "stars": rows}


def table(seeds: Iterable[int]) -> Dict[str, Any]:
    return {
        "habitability": [[kind, engine.habitability_weight(kind)] for kind in (*TYPES, *sorted({star["spectral_type"] for star in STARS}))],
        "prior": [[distance, engine.distance_prior(distance)] for distance in (0, 59.99, 60, 60.01, 159.99, 160, 1800, *(star["distance"] for star in STARS))],
        "games": [game(seed) for seed in seeds],
    }


def text(seeds: Iterable[int]) -> str:
    found = table(seeds)
    compact = {"ensure_ascii": False, "separators": (",", ":")}
    games = ",\n".join(json.dumps({**row, "stars": None}, **compact).replace('"stars":null', '"stars":[\n%s]' % ",\n".join(
        json.dumps(star, **compact) for star in row["stars"])) for row in found["games"])
    return (f'{{"habitability":{json.dumps(found["habitability"], **compact)},\n"prior":{json.dumps(found["prior"], **compact)},\n'
            f'"games":[{games}]}}\n')


if __name__ == "__main__":
    SMALL.write_text(text(SEEDS), encoding="utf-8", newline="\n")
    sys.stdout.write(f"{SMALL.name}: {len(SEEDS)} game(s) of {len(STARS)} stars\n")
