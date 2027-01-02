"""
Histories of civilizations as the Python engine rolls them, for the TypeScript core to repeat.

    python scripts/timeline_table.py      writes the small table, web/tests/fixtures/core/timelines.json

`rows(seeds)` is every star of the catalogue that is given a civilization in games of these seeds,
and a set of made-up ones at the edges of the rules. `record_parity.py` writes many more seeds than
the small table has. A row holds what the history was rolled from, the history, and the
civilization in the years around each change.
"""
import json
import random
import sys
from itertools import product
from pathlib import Path
from typing import Any, Dict, Iterable, Iterator, List, Optional
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src import civ_timeline  # noqa: E402
from src import legacy_of_stars_v3 as engine  # noqa: E402
from src.civ_timeline import CivilizationStage, CivState, CivTimeline  # noqa: E402

SMALL = ROOT / "web" / "tests" / "fixtures" / "core" / "timelines.json"
STARS = json.loads((ROOT / "data" / "star_catalog.json").read_text(encoding="utf-8"))["stars"]


def row(rolled: Optional[List[Any]], history: CivTimeline) -> Dict[str, Any]:
    """`rolled`: the seed of the stream, the horizon and the first year anything may change."""
    years = {history.origin_year - 1, history.origin_year, 1977, 9999999}
    years.update(year for event in history.events for year in (event.year - 1, event.year))
    return {"rolled": rolled, "timeline": history.to_dict(), "died_year": history.died_year, "has_swan_song": history.has_swan_song,
            "states": [[year, history.state_at(year).to_dict()] for year in sorted(years)]}


def of_games(seeds: Iterable[int]) -> Iterator[Dict[str, Any]]:
    for seed in seeds:
        random.seed(seed)
        engine.set_civ_seed_base(seed)
        engine.set_world("crowded")
        for entry in STARS:
            rolled: List[Any] = []

            def roll(rng: random.Random, origin: int, initial: CivState, horizon: int, first_change_year: int, lifetime=None) -> CivTimeline:
                rolled.append([f"{seed}:{entry['name']}", horizon, first_change_year])
                return civ_timeline.generate_timeline(rng, origin, initial, horizon, first_change_year, lifetime)
            with mock.patch.object(engine, "generate_timeline", roll):
                star = engine.StarSystem(**entry)
            if star.timeline:
                yield row(rolled[0] if rolled else None, star.timeline)


def made_up() -> Iterator[Dict[str, Any]]:
    """Every stage with every strategy, moods at both ends, and the years that are borders."""
    for count, (stage, strategy) in enumerate(product(CivilizationStage, ("L", "LR", "LB", "LA", "LBA", None, "?"))):
        for origin, horizon, first in ((0, 120_000, None), (1977 - 100, 6977, 1977), (1977 - 99, 1977, 1977), (-250, 9950, 50), (500, 900, 200)):
            initial = CivState(True, stage, strategy, (0.0, 0.05, 0.5, 1.0)[count % 4], "biological_pure", 0.25)
            seed = f"{stage.name}:{strategy}:{origin}"
            yield row([seed, horizon, first], civ_timeline.generate_timeline(random.Random(seed), origin, initial, horizon, first))
    digital = CivState(True, CivilizationStage.DIGITAL, "LR", 0.5, "biological_pure", 0.25)
    # A stage that begins in the last year there is, and one that begins in the year they die.
    for seed in ("last year", "same year:4657"):
        yield row([seed, 1000, None], civ_timeline.generate_timeline(random.Random(seed), 0, digital, 1000))
    for initial in (civ_timeline.no_civilization(), CivState(True, None, "L"), CivState(False, CivilizationStage.DIGITAL, "L", 0.5)):
        yield row(["nobody", 6977, None], civ_timeline.generate_timeline(random.Random(0), 10, initial, 6977))


def rows(seeds: Iterable[int]) -> Iterator[Dict[str, Any]]:
    yield from made_up()
    yield from of_games(seeds)


def text(seeds: Iterable[int]) -> str:
    return "[" + ",\n".join(json.dumps(found, ensure_ascii=False, separators=(",", ":")) for found in rows(seeds)) + "]\n"


#: Seeds of the small table.
FEW = range(3)


if __name__ == "__main__":
    SMALL.write_text(text(FEW), encoding="utf-8", newline="\n")
    sys.stdout.write(f"{SMALL.name}: {len(json.loads(SMALL.read_text(encoding='utf-8')))} histories\n")
