"""
The English of the written bank, recorded so a change to how texts are produced can be proved
not to change a byte of them (DEMO_PLAN 5.6 and 8.8).

    python tools/i18n/record_bank.py            exit 0 when today's bank output equals the recording
    python tools/i18n/record_bank.py --write    record again (only when the English itself is meant to change)

What is recorded, in `tools/i18n/recordings/bank.json`:
  - `sweep`: for seeds 1-20, every bank function called with every argument it takes, in a fixed
    order after `random.seed(seed)`.  It reaches every text of every bank file and pins how many
    random numbers each call draws.
  - `games`: for seeds 1-20 and the three scripted profiles (observer, balanced, talker), the
    director's draft and then twelve handovers; every text the engine asked the bank for, with
    the arguments it passed, and every reply that reached `view_state` at the end.

The recording holds strings as JSON, so it does not depend on the line endings of a checkout.
"""
import argparse
import functools
import json
import logging
import os
import random
import sys
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
os.environ.setdefault("LOS_OFFLINE", "1")

RECORDING = Path(__file__).resolve().parent / "recordings" / "bank.json"
SEEDS = range(1, 21)
PROFILES = ("observer", "balanced", "talker")
HANDOVERS = 12
BANK_FUNCTIONS = ("alien_reply", "swan_song", "wow_friendly", "director_message", "special",
                  "mirror_reply", "genesis_greeting")

SWEEP_CTX = {
    "system": "Tau Ceti", "earth_excerpt": "Hello from Earth", "tech_tier": 2, "stage": "Digital",
    "year": 2027, "distance": "11.9", "director": "Dr. Ada Lovelace", "traits": "bold, patient",
    "existence_duration": "4200 years", "extinct_years_ago": 900, "original_excerpt": "Greetings",
}
STRATEGIES = ("LB", "LR", "LBA", "LA", "LQ")
CIV_TYPES = ("biological_pure", "digital_ascended", "hybrid_integrated", "failed_transition", None, "unknown_type")
CATEGORIES = ("warning", "archive", "technical", "plea", "philosophy", "no_such_category")
SPECIAL_KEYS = ("mirror_friendly", "mirror_hostile", "genesis_greeting", "genesis_hostile", "no_such_key")


def _jsonable(value: Any) -> Any:
    """Arguments as the recording keeps them: plain JSON, a `str` subclass as the string it is."""
    if isinstance(value, str):
        return str(value)
    if isinstance(value, dict):
        return {str(key): _jsonable(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_jsonable(item) for item in value]
    return value


def sweep() -> List[Dict[str, Any]]:
    from src.content import ContentBank

    out = []
    for seed in SEEDS:
        bank = ContentBank()
        random.seed(seed)
        texts: List[str] = []
        for strategy in STRATEGIES:
            for civ_type in CIV_TYPES:
                texts.append(str(bank.alien_reply(strategy, civ_type, SWEEP_CTX)))
        for category in CATEGORIES:
            for civ_type in ("failed_transition", "biological_pure", None):
                texts.append(str(bank.swan_song(category, civ_type, SWEEP_CTX)))
        texts.append(str(bank.wow_friendly(SWEEP_CTX)))
        texts.append(str(bank.director_message(SWEEP_CTX)))
        for key in SPECIAL_KEYS:
            texts.append(str(bank.special(key, SWEEP_CTX)))
        texts.append(str(bank.mirror_reply(True, SWEEP_CTX)))
        texts.append(str(bank.mirror_reply(False, SWEEP_CTX)))
        texts.append(str(bank.genesis_greeting(SWEEP_CTX)))
        # A text with no context at all leaves its placeholders visible; that is recorded too.
        texts.append(str(bank.alien_reply("LB", None)))
        texts.append(str(bank.wow_friendly()))
        # What the generator gives next shows that no call drew more or fewer numbers than before.
        out.append({"seed": seed, "texts": texts, "next_random": random.random()})
    return out


class _Tap:
    """Records every outermost call of a bank function while it is installed on `ContentBank`."""

    def __init__(self, on_text: Optional[Callable[[Any], None]] = None) -> None:
        self.calls: List[Dict[str, Any]] = []
        self._on_text = on_text
        self._depth = 0
        self._originals: Dict[str, Any] = {}

    def __enter__(self) -> "_Tap":
        from src.content import ContentBank

        for name in BANK_FUNCTIONS:
            original = getattr(ContentBank, name)
            self._originals[name] = original
            setattr(ContentBank, name, self._wrap(name, original))
        return self

    def __exit__(self, *exc_info: Any) -> None:
        from src.content import ContentBank

        for name, original in self._originals.items():
            setattr(ContentBank, name, original)

    def _wrap(self, name: str, original: Any) -> Any:
        @functools.wraps(original)
        def wrapper(bank: Any, *args: Any, **kwargs: Any) -> Any:
            self._depth += 1
            try:
                result = original(bank, *args, **kwargs)
            finally:
                self._depth -= 1
            if self._depth == 0:
                # `mirror_reply` and `genesis_greeting` are `special` by another name; only the
                # call the engine made is recorded, so the recording does not pin how the bank
                # is arranged inside.
                self.calls.append({"function": name, "args": _jsonable(args), "kwargs": _jsonable(kwargs),
                                   "text": str(result)})
                if self._on_text is not None:
                    self._on_text(result)
            return result

        return wrapper


def games(on_text: Optional[Callable[[Any], None]] = None) -> List[Dict[str, Any]]:
    """`on_text(result)` sees every bank result as the engine received it (the tests use it)."""
    from scripts.auto_playtest import AutoPlayer

    out = []
    for seed in SEEDS:
        for profile in PROFILES:
            with _Tap(on_text) as tap:
                player = AutoPlayer(1, profile, seed=seed, max_gen=HANDOVERS + 1)
                program = player.program
                draft = str(program.compose_director_message())
                player.run()
                view = program.view_state()
            responses = {system["name"]: [str(text) for text in system.get("responses", [])]
                         for system in view["systems"] if system.get("responses")}
            out.append({"seed": seed, "profile": profile, "generation": program.generation,
                        "draft": draft, "calls": tap.calls, "responses": responses})
    return out


def record() -> Dict[str, Any]:
    return {"sweep": sweep(), "games": games()}


def differences(recorded: Dict[str, Any], current: Dict[str, Any]) -> List[str]:
    """Where today's output departs from the recording, most specific first; empty when equal."""
    found: List[str] = []
    for before, after in zip(recorded["sweep"], current["sweep"]):
        if before == after:
            continue
        for index, (old, new) in enumerate(zip(before["texts"], after["texts"])):
            if old != new:
                found.append(f"sweep, seed {before['seed']}, text {index}: {old[:60]!r} became {new[:60]!r}")
                break
        else:
            found.append(f"sweep, seed {before['seed']}: the generator's next number differs "
                         f"(a call drew more or fewer random numbers)")
    for before, after in zip(recorded["games"], current["games"]):
        if before == after:
            continue
        where = f"game, seed {before['seed']}, {before['profile']}"
        if before["draft"] != after["draft"]:
            found.append(f"{where}: the director's draft differs")
        elif before["calls"] != after["calls"]:
            index = next((i for i, (old, new) in enumerate(zip(before["calls"], after["calls"])) if old != new),
                         min(len(before["calls"]), len(after["calls"])))
            found.append(f"{where}: bank call {index} differs ({len(before['calls'])} recorded, "
                         f"{len(after['calls'])} now)")
        else:
            found.append(f"{where}: the replies in view_state differ")
    if len(recorded["sweep"]) != len(current["sweep"]) or len(recorded["games"]) != len(current["games"]):
        found.append("the recording and the run do not cover the same seeds and profiles")
    return found


def load_recording() -> Dict[str, Any]:
    return json.loads(RECORDING.read_text(encoding="utf-8"))


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="The bank's English against its recording.")
    parser.add_argument("--write", action="store_true", help="record again instead of comparing")
    args = parser.parse_args(argv)
    logging.disable(logging.CRITICAL)             # the engine narrates every game it plays
    current = record()
    calls = sum(len(game["calls"]) for game in current["games"])
    summary = (f"{len(current['sweep'])} sweeps of {len(current['sweep'][0]['texts'])} texts, "
               f"{len(current['games'])} games, {calls} bank calls made by the engine")
    if args.write:
        RECORDING.parent.mkdir(parents=True, exist_ok=True)
        with open(RECORDING, "w", encoding="utf-8", newline="\n") as handle:
            json.dump(current, handle, ensure_ascii=False, indent=1)
            handle.write("\n")
        print(f"recorded: {summary}")
        return 0
    found = differences(load_recording(), current)
    for line in found[:20]:
        print(f"bank: {line}")
    if found:
        print(f"BANK CHANGED: {len(found)} difference(s); {summary}")
        return 1
    print(f"bank OK: byte-identical to the recording; {summary}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
