"""
What the bank writes and what becomes of last messages, for the TypeScript core to repeat.

    python scripts/words_table.py      writes the small table, web/tests/fixtures/core/words.json

Every decision the engine can hand to the bank is asked for from many streams and with contexts of
every shape: of the real bank, and of a made-up one that has what the real one lacks (empty groups,
glossary terms, texts without an id). `record_parity.py` writes the table for more streams.
"""
import json
import logging
import random
import sys
import tempfile
from itertools import count, product
from pathlib import Path
from typing import Any, Dict, Iterable, Iterator, List

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src import content, textkeys  # noqa: E402
from src.swan_song_messages import SwanSongCategory, SwanSongManager  # noqa: E402
from src.text_provider import DIRECTOR_DRAFT, REPLY, SPECIAL, SWAN_SONG, WOW_REPLY, TextRequest  # noqa: E402

SMALL = ROOT / "web" / "tests" / "fixtures" / "core" / "words.json"
FEW = range(2)
TYPES = ("biological_pure", "digital_ascended", "hybrid_integrated", "failed_transition", "somebody else", "", None)
REQUESTS = [
    *((REPLY, strategy, voice) for strategy, voice in product(("LB", "LR", "LBA", "L", ""), TYPES)),
    *((SWAN_SONG, category, voice) for category, voice in product((*(one.value for one in SwanSongCategory), "unheard of"), ("failed_transition", "hybrid_integrated", None))),
    (WOW_REPLY, None, None), (DIRECTOR_DRAFT, None, None),
    *((SPECIAL, name, None) for name in ("mirror_friendly", "mirror_hostile", "genesis_greeting", "genesis_hostile", "nobody_ever_wrote", None)),
]
FULL = {"system": "Tau Ceti", "earth_excerpt": "Hello from Earth", "tech_tier": 2, "stage": "Digital", "year": 2027, "distance": "11.9",
        "director": "Dr. Charlotte Brown", "traits": "bold, patient", "existence_duration": "12 thousand years", "existence_years": 12000,
        "extinct_years_ago": 900, "original_excerpt": "Greetings"}
CONTEXTS: List[Dict[str, Any]] = [
    FULL, {},
    {**FULL, "distance": "12.0", "director": "Zyx  Qwv", "traits": "hopeful", "earth_excerpt": "$1 $& {year} [[a|b]] 👋"},
    {**FULL, "distance": "far away", "director": " Dr. Nobody O'Brien-Çelik ", "traits": "", "tech_tier": 0},
    {**FULL, "director": "", "traits": "by the book,bold", "existence_duration": "400 years"},
    {key: value for key, value in FULL.items() if key not in ("existence_years", "system")},
]
#: A bank with what the real one does not have.
MADE_UP: Dict[str, Any] = {
    "alien_replies": {"LR": {"any": ["bank.one", "A text with no id from {system}."], "hybrid_integrated": []}, "LB": {}, "LBA": {"any": []}},
    "swan_songs": {"warning": ["bank.two"], "plea": ["No id, {system}."], "archive": [], "failed_transition_suffix": ["bank.three", "No id."]},
    "wow_responses": {"friendly": []},
    "special_messages": {},
    "alien_replies.en": {"bank.one": "{ system , star } and {distance, number, one decimal}, {year,number} [[hz|the {stage} zone]] [[BAD|kept]] {unknown, list} {UP_1}"},
    "swan_songs.en": {"bank.two": "{program_traits, list} {traits} {existence_duration}{existence_duration, number} {tech_tier, number}", "bank.three": "{director}"},
}
AGES = (0, 99.9, 400, 9999.99, 10000, 12999.5, 100000, 100000.1, 2500000)
KNOWLEDGE = (0, 19.9, 20, 20.5, 33, 47.7, 59.9, 60, 100)


def said(words: str) -> Dict[str, Any]:
    return {"text": str(words), "ref": textkeys.ref(words)}


def of_bank(bank: content.ContentBank, name: str, seeds: Iterable[int]) -> Iterator[Dict[str, Any]]:
    for seed, (number, (kind, intent, voice)) in product(seeds, enumerate(REQUESTS)):
        which = (seed + number) % len(CONTEXTS)
        random.seed(f"{seed}:{number}")
        words = bank.compose(TextRequest(kind, intent=intent, voice=voice, context=CONTEXTS[which]))
        yield {"bank": name, "seed": f"{seed}:{number}", "request": [kind, intent, voice], "context": which, **said(words), "next": random.random()}


def of_songs(seeds: Iterable[int]) -> Iterator[Dict[str, Any]]:
    """Beacons heard one after another in one stream, and each star scanned until it has told everything."""
    for seed in seeds:
        random.seed(seed)
        manager, steps = SwanSongManager(), []
        for number, age in zip(count(), AGES):
            star, kind = f"Star {number}", TYPES[(seed + number) % len(TYPES)]
            song = manager.create_swan_song(star, 100 * number, age, kind)
            steps.append({"star": star, "add": [100 * number, age, kind], "rewards": song.rewards, "duration": song.existence_duration, "years": song.existence_years})
        for turn, number in product(range(3), range(len(AGES) + 1)):
            star, knowledge = f"Star {number}", KNOWLEDGE[(seed + turn + number) % len(KNOWLEDGE)]
            found = manager.discover_swan_song(star, knowledge)
            words = found.pop("error", None) or found.pop("message")
            steps.append({"star": star, "scan": knowledge, **said(words), "found": found or None, "discount": manager.next_tech_discount})
        steps.append({"saved": manager.to_dict(), "taken": manager.get_tech_discount(), "left": manager.next_tech_discount, "next": random.random()})
        yield {"seed": seed, "steps": steps}


def table(seeds: Iterable[int]) -> Dict[str, Any]:
    before = logging.root.manager.disable
    logging.disable(logging.CRITICAL)
    seeds = list(seeds)
    with tempfile.TemporaryDirectory() as folder:
        for name, data in MADE_UP.items():
            (Path(folder) / f"{name}.json").write_text(json.dumps(data), encoding="utf-8")
        made_up = list(of_bank(content.ContentBank(Path(folder)), "made up", seeds))
    logging.disable(before)
    return {"contexts": CONTEXTS, "made_up": MADE_UP, "texts": [*of_bank(content.ContentBank(), "real", seeds), *made_up], "songs": list(of_songs(seeds))}


def text(seeds: Iterable[int]) -> str:
    found = table(seeds)
    lines = {name: ",\n".join(json.dumps(row, ensure_ascii=False, separators=(",", ":")) for row in found[name]) for name in ("texts", "songs")}
    return (f'{{"contexts":{json.dumps(CONTEXTS, ensure_ascii=False)},\n"made_up":{json.dumps(MADE_UP, ensure_ascii=False)},\n'
            f'"texts":[\n{lines["texts"]}],\n"songs":[\n{lines["songs"]}]}}\n')


if __name__ == "__main__":
    SMALL.write_text(text(FEW), encoding="utf-8", newline="\n")
    sys.stdout.write(f"{SMALL.name}: {SMALL.stat().st_size} bytes\n")
