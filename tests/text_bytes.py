"""The line of play and the projection behind `tests/test_text_bytes.py`.

The engine's English is part of the contract until the port lands (DEMO_PLAN 5.7): giving a
text a key must not move a byte of it. This module plays seeds through the web facade with a
fixed script and reduces every payload that crosses the boundary - the first `ViewState`, and
every `PerformResult` with its events and its state - to its strings. The recording in
`tests/data/text_bytes.json` was made from commit ce63cbf, before the first key existed, and made
again on 2027-01-02, when the list of effects gained a line about how far our silence is heard,
and on 2027-01-03: an undo no longer makes a star forget that its signal has reached us.

    python tests/text_bytes.py --record            # rewrite the recording (only from a tree
                                                   #   whose English is known to be the reference)
    python tests/text_bytes.py --dump <directory>  # every string with its path, one file per seed,
                                                   #   to diff two commits when a hash differs

The script draws from its own generator, never from the engine's stream, and reads nothing but
fields that existed when the recording was made, so a new field cannot change what it plays.
"""
import argparse
import hashlib
import json
import logging
import os
import random
import sys
from pathlib import Path
from typing import Any, Dict, Iterator, List, Tuple

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
os.environ.setdefault("LOS_OFFLINE", "1")
logging.getLogger().addHandler(logging.NullHandler())   # as tests/__init__.py does: no log noise

from src.web_api import GameSession  # noqa: E402

RECORDING = ROOT / "tests" / "data" / "text_bytes.json"
SEEDS = range(1, 21)
GENERATIONS = 12
DEFENSES = ("emergency", "evacuate", "diplomacy")

#: Keys added to the contract after the recording. They are left out of the projection, and
#: only they: an English string that moves anywhere else changes a hash.
ADDED_KEYS = frozenset({
    "all_clear_year", "launch_year", "launch_seen_year", "inferred_distance_ly", "demo",
    "template_id", "params", "response_refs", "effect_keys", "trait_ids",
    "active_doctrine_ids", "achievement_ids", "actions_taken_ids", "discoveries", "world",
})
ADDED_SUFFIXES = ("_key", "_params")
#: Added inside a block whose field name is an old one elsewhere (`threats[].source` is old).
ADDED_PAIRS = frozenset({("wow", "source")})
#: Fields added to the `data` of one kind of event, where the name alone would not tell them
#: from an older field (`attack_warning.data.attack_type` is old, `attack_resolved`'s is new).
ADDED_EVENT_DATA = {
    "achievement": {"id"},
    "sky_change": {"observed_stage"},
    "attack_warning": {"cause"},
    "attack_resolved": {"attack_type", "saved_by"},
}


def is_added(path: Tuple[Any, ...]) -> bool:
    """Whether the value at `path` belongs to a field that did not exist at the recording."""
    key = path[-1]
    return isinstance(key, str) and (key in ADDED_KEYS or key.endswith(ADDED_SUFFIXES)
                                     or path[-2:] in ADDED_PAIRS)


def strings(value: Any, path: Tuple[Any, ...] = ()) -> Iterator[Tuple[str, str]]:
    """Every string in a payload with the path that leads to it, added fields left out."""
    if isinstance(value, dict):
        # An event: its kind says which of its data fields are new.
        added_data = (ADDED_EVENT_DATA.get(value["kind"], ())
                      if isinstance(value.get("kind"), str) and isinstance(value.get("data"), dict) else ())
        for key in sorted(value):
            if is_added(path + (key,)):
                continue
            if key == "data" and added_data:
                kept = {name: item for name, item in value[key].items() if name not in added_data}
                yield from strings(kept, path + (key,))
            else:
                yield from strings(value[key], path + (key,))
    elif isinstance(value, list):
        for index, item in enumerate(value):
            yield from strings(item, path + (index,))
    elif isinstance(value, str):
        yield "/".join(str(part) for part in path), value


def digest(payload: Any) -> str:
    """A short hash of the bytes of every string in `payload`, in path order."""
    sha = hashlib.sha256()
    for path, text in strings(payload):
        sha.update(path.encode("utf-8") + b"\x00" + text.encode("utf-8") + b"\x01")
    return sha.hexdigest()[:16]


def play(seed: int, generations: int = GENERATIONS) -> Iterator[Tuple[str, Dict[str, Any]]]:
    """Play one seed with the fixed script; yield `(label, payload)` for everything shown."""
    rng = random.Random(f"text-bytes:{seed}")
    session = GameSession(data_dir=ROOT / "data")
    state = json.loads(session.new_game(seed=seed))
    yield "new_game", state
    steps: List[Tuple[str, Dict[str, Any]]] = []

    def do(action: str, **params: Any) -> Dict[str, Any]:
        nonlocal state
        result = json.loads(session.perform(action, json.dumps(params)))
        steps.append((action, result))
        if result["state"] is not None:
            state = result["state"]
        return result

    def offered(action: str) -> bool:
        return any(spec["id"] == action for spec in state["actions"])

    opening = seed % 3
    if opening == 0:
        do("wow_silent")
    elif opening == 1:
        draft = do("compose_director_message")
        do("wow_reply", text=draft["data"]["draft"])
    else:
        do("wow_reply", text="")
    do("wow_silent")                                   # the decision is made: a refusal
    if seed % 5 == 0:
        do("help")
    yield from steps
    steps.clear()

    for turn in range(generations):
        if state["game_over"]:
            break
        if state["pending_event"] is not None:
            do("respond_event", choice=rng.randrange(len(state["pending_event"]["choices"])))

        # Research: the cheapest technologies first, one refusal now and then.
        available = sorted(state["technologies"]["available"], key=lambda t: (t["cost"], t["id"]))
        for tech in available[:3]:
            result = do("research_tech", tech=tech["id"])
            if result["needs"]:
                do("choose_doctrine", tech=tech["id"],
                   choice=rng.randrange(len(result["needs"]["options"])))

        for index, _threat in enumerate(list(state["threats"])):
            if index < len(state["threats"]):
                do("defend", threat=index, defense=rng.choice(DEFENSES))
        if offered("consult_advisor"):
            do("consult_advisor")

        names = [system["name"] for system in state["systems"]]
        guard = 0
        while state["status"]["action_points"] > 0 and guard < 10 and not state["game_over"]:
            guard += 1
            roll = rng.random()
            if roll < 0.40:
                do("send_message", system=rng.choice(names),
                   text=rng.choice(("", "Greetings from Earth. We seek peaceful contact.")))
            elif roll < 0.70:
                do("focus_research", system=rng.choice(names))
            elif roll < 0.82:
                do("public_outreach")
            elif roll < 0.92 and state["swan_song_targets"]:
                do("listen_swan_song", system=rng.choice(state["swan_song_targets"]))
            elif state["genesis"]["targets"] and offered("genesis_seed"):
                do("genesis_seed", system=rng.choice(state["genesis"]["targets"]))
            else:
                do("focus_research", system=rng.choice(names))
            if guard == 1 and (seed + turn) % 4 == 0:
                undone = steps[-1][0]
                do("undo")                              # one step back; an outreach is run again
                if undone == "public_outreach":
                    do("public_outreach")

        if turn == 1:
            do("send_message", system="Nowhere", text="")       # refusals the facade and the
            do("listen_swan_song", system=names[0])             #   engine word themselves
            do("research_tech", tech="no_such_technology")
        if turn in (5, generations - 1):
            do("summary")
        do("advance_generation")
        yield from steps
        steps.clear()

    do("summary")
    yield from steps


def recording(seeds=SEEDS) -> Dict[str, List[List[str]]]:
    return {str(seed): [[label, digest(payload)] for label, payload in play(seed)] for seed in seeds}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--record", action="store_true", help="rewrite tests/data/text_bytes.json")
    group.add_argument("--dump", metavar="DIR", help="write every string with its path, per seed")
    args = parser.parse_args(argv)
    if args.record:
        RECORDING.parent.mkdir(parents=True, exist_ok=True)
        data = recording()
        with open(RECORDING, "w", encoding="utf-8", newline="\n") as handle:
            json.dump(data, handle, indent=0, sort_keys=True)
            handle.write("\n")
        print(f"{RECORDING.relative_to(ROOT)}: {sum(len(v) for v in data.values())} payloads of {len(data)} seeds")
        return 0
    target = Path(args.dump)
    target.mkdir(parents=True, exist_ok=True)
    for seed in SEEDS:
        with open(target / f"seed{seed:02d}.txt", "w", encoding="utf-8", newline="\n") as handle:
            for step, (label, payload) in enumerate(play(seed)):
                for path, text in strings(payload):
                    handle.write(f"{step:03d} {label} {path}\t{json.dumps(text, ensure_ascii=False)}\n")
    print(f"{target}: {len(SEEDS)} files")
    return 0


if __name__ == "__main__":
    sys.exit(main())
