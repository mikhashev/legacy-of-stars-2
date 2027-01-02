"""The big comparison before the TypeScript core takes over (BACKLOG 2, switching, point 2).

A thousand games of 12 generations and a hundred that reach the 200th, from seeds no comparison has used, for
the TypeScript core to play again (`web/tests/parity/many/`), and after them staged situations
for what so many games still seldom come to. How often a thing was met is counted, because no
difference in a thing never met means nothing.

    python scripts/record_many.py --from 100000      # every game follows from this number
"""
import argparse
import json
import logging
import random
import sys
import time
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts import auto_playtest, record_parity as one  # noqa: E402
from src import demo_scenario, web_api  # noqa: E402
from src import legacy_of_stars_v3 as engine  # noqa: E402
from src.attack_warning import ATTACK_TYPE_LABELS  # noqa: E402
from src.philosophical_events import PhilosophicalEvents  # noqa: E402

OUT = one.OUT / "many"
SHORT, LONG, SHAKEN, EACH = 1000, 100, 400, 20
#: Named before the first run: how often is often enough.
ENOUGH_CHOICES, ENOUGH_EVENTS = 20, 100
STYLES = tuple((style, opening) for style in auto_playtest.STRATEGIES for opening in ("silent", "reply"))

Job = Tuple[str, str, int, tuple]


class Unwatched:
    """In place of `Paths`: which lines were taken is not the question here, and watching is slow."""

    def __enter__(self) -> "Unwatched":
        return self

    def __exit__(self, *_: Any) -> None:
        pass


def jobs(first: int) -> List[Job]:
    """(name, kind, seed, arguments) of every game."""
    found: List[Job] = []
    for i in range(SHORT):                     # two in five by a style, the rest by anything at all; each fifth is the demo
        found.append((f"short-{i}", "style" if i % 5 < 2 else "anything", first + i, (13, i % 5 in (1, 4), *STYLES[i // 5 % len(STYLES)])))
    for i in range(LONG):
        found.append((f"long-{i}", "style" if i % 2 else "alive", first + SHORT + i, (200, False, *STYLES[i // 2 % len(STYLES)])))
    found += [(f"shaken-{i}", "shaken", first + 2000 + i, ()) for i in range(SHAKEN)]
    for event_id, event in PhilosophicalEvents().events.items():
        found += [(f"crisis-{event_id}-{choice}-{i}", "crisis", first + 3000 + i, (event_id, choice))
                  for choice in range(len(event.choices)) for i in range(EACH)]
    for kind in ATTACK_TYPE_LABELS:
        found += [(f"attack-{kind}-{defense}-{i}", "attack", first + 4000 + i, (kind, defense))
                  for defense in web_api.DEFENSES for i in range(EACH)]
    for tech, choices in one.doctrines().items():
        found += [(f"doctrine-{tech}-{choice}-{i}", "doctrine", first + 5000 + i, (tech, choice)) for choice in range(choices) for i in range(EACH)]
    found += [(f"wow-{i}", "wow", first + 6000 + i, ()) for i in range(120)]
    found += [(f"words-{i}", "words", first + 7000 + i, ()) for i in range(40)]
    found += [(f"demo-again-{i}", "demo", first + 8000 + i, ()) for i in range(40)]
    return found


def keep_alive(game: one.Game, rng: random.Random, until: int) -> None:
    """Anything at all, but the programme is not let die of neglect: the late years have to be seen too."""
    game.do("wow_reply", {"text": rng.choice(one.LETTERS)}) if rng.random() < 0.5 else game.do("wow_silent")
    while not game.over and game.program.generation < until:
        if min(game.program.public_support, game.program.funding) < 60:
            game.do("public_outreach", {"pledge": False})
        for _ in range(rng.randrange(1, 5)):
            if not game.over:
                one.play_offered(game, rng)
        if rng.random() < 0.05:
            game.do(rng.choice(("undo", one.RELOAD)))
        one.pass_generation(game, rng)
    game.do("summary")


def play(stream: one.Stream, kind: str, seed: int, given: tuple) -> one.Game:
    rng = random.Random(f"many:{kind}:{seed}:{given}")
    if kind == "shaken":
        return one.shaken(seed)(stream)
    if kind == "demo":
        game = one.Game(stream, {"seed": seed})
        game.do("wow_silent")
        for _ in range(rng.randrange(8)):
            one.play_offered(game, rng)
        game.do("demo_replay", {"generation": rng.randrange(1, 14)})
        if rng.random() < 0.3:
            game.do("demo_replay", {"generation": rng.choice((0, 99, "x"))})
        for _ in range(3):
            one.play_offered(game, rng)
            one.pass_generation(game, rng)
        return game
    if kind in ("style", "anything", "alive"):
        until, demo, style, opening = given
        game = one.Game(stream, {"seed": seed, **({"scenario": demo_scenario.SCENARIO_ID} if demo else {})})
        if kind == "style":
            one.play_style(game, style, opening, seed, until)
        else:
            (one.play_anything if kind == "anything" else keep_alive)(game, rng, until)
        return game

    def arrange(program: engine.ContactProgram) -> None:
        one.rich(program, rng.choice((12, 20, 31, 60)))
        for star in program.star_systems.values():
            one._shake_star(program, star, rng)
        program.public_support, program.funding = rng.choice((30, 55, 90)), rng.choice((30, 55, 90))
        if kind == "crisis":
            event = program.philosophical_events.events[given[0]]
            event.has_triggered, program.pending_philosophical_event = True, event
        elif kind == "wow":
            wow = program.wow_signal = one.WOWSignalEvent(program)          # the opening again, answered this time
            wow.reply(rng.choice(one.LETTERS))
            one.settle(wow.wow_source_system, rng.choice(one.STRATEGY_NAMES), rng.choice(list(one.civ_timeline.CivilizationStage)), round(rng.random(), 2), 0)
            program.generation = wow.wow_response_gen - 1
        elif kind == "words":                  # funding near the 20 under which the programme closes
            star = one.neighbour_of(program)
            one.settle(star, rng.choice(("LA", "LBA")), one.civ_timeline.CivilizationStage.DIGITAL, round(rng.random(), 2), 60)
            program.pending_info_attacks.append([star.name, program.generation + 1])
            program.funding, program.public_support = rng.randrange(18, 36), rng.choice((30, 55, 90))
        elif kind == "doctrine":
            program.technologies[given[0]].researched = True
        else:
            star = one.neighbour_of(program)
            one.settle(star, rng.choice(one.STRATEGY_NAMES), one.civ_timeline.CivilizationStage.DIGITAL, round(rng.random(), 2), 60)
            program._schedule_attack(star, program.generation + rng.randrange(1, 12), attack_type=given[0], note=engine.MESSAGE_NOTE)

    game = one.staged(stream, arrange, rng=seed)
    if kind == "crisis":
        game.do("respond_event", {"choice": given[1]})
    elif kind == "doctrine":
        game.do("choose_doctrine", {"tech": given[0], "choice": given[1]})
    elif kind == "attack":
        game.do("defend", {"threat": 0, "defense": given[1]})
    for _ in range(14 if kind == "attack" else 4):          # a strike lands up to 11 generations on
        if not game.over:
            one.play_offered(game, rng)
        one.pass_generation(game, rng)
    return game


def record(job: Job) -> Dict[str, Any]:
    name, kind, seed, given = job
    logging.disable(logging.CRITICAL)
    with one.Stream() as stream:
        game = play(stream, kind, seed, given)
        # A long game is one that got there: most programmes end long before, and the short games have those.
        for again in range(1, 200):
            if not name.startswith("long") or game.program.generation >= 200:
                break
            game = play(stream, kind if again < 30 else "alive", seed + 1_000_000 * again, given)
        game.write(OUT / f"{name}.jsonl.gz")
    return {"name": name, "steps": len(game.lines) - 1, "generation": game.program.generation, "met": dict(game.met)}


def seldom(met: Counter) -> List[str]:
    """What was met less often than named above."""
    tree = engine.ContactProgram(seed=1, offline=True).technologies.values()
    choices = [*(f"crisis {event.id}: {i}" for event in PhilosophicalEvents().events.values() for i in range(len(event.choices))),
               *(f"{kind}: {defense}" for kind in ATTACK_TYPE_LABELS for defense in web_api.DEFENSES),
               *(f"doctrine {tech}: {i}" for tech, count in one.doctrines().items() for i in range(count)),
               *(f"technology {tech.id}" for tech in tree if not tech.researched),
               *(f"{action}: done" for action in (*web_api.action_ids(), one.RELOAD))]
    sources = "".join(path.read_text(encoding="utf-8") for path in (ROOT / "src").glob("*.py"))
    events = Counter()
    for name, times in met.items():
        if name.startswith("event "):
            events[name.split(":")[0]] += times
    wanted = [(name, met[name], ENOUGH_CHOICES) for name in choices]
    wanted += [(f"event {kind}", events[f"event {kind}"], ENOUGH_EVENTS) for kind in sorted(set(one.re.findall(r'\bemit\(\s*"([a-z_]+)"', sources)))]
    return [f"{name}: {times} of {enough}" for name, times, enough in wanted if times < enough]


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--from", dest="first", type=int, default=int(time.time()) * 10, help="the seed the others follow from")
    parser.add_argument("--jobs", type=int, default=12)
    args = parser.parse_args(argv)
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.iterdir():
        old.unlink()
    one._paths.append(Unwatched())
    todo = sorted(jobs(args.first), key=lambda job: not job[0].startswith("long"))          # the slow ones first
    with ProcessPoolExecutor(args.jobs, initializer=one._paths.append, initargs=(Unwatched(),)) as pool:
        played = list(pool.map(record, todo, chunksize=4))
    met = sum((Counter(row.pop("met")) for row in played), Counter())
    missing = seldom(met)
    (OUT / "manifest.json").write_text(json.dumps(
        {"from": args.first, "fingerprint": one.fingerprint(), "games": played, "met": dict(sorted(met.items())), "seldom": missing},
        ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")
    lived = sum(row["generation"] >= 200 for row in played)
    print(f"from {args.first}: {len(played)} games, {sum(row['steps'] for row in played)} steps, {lived} lived to generation 200")
    print("".join(f"seldom: {row}\n" for row in missing), end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
