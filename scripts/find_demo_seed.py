"""
Find the demo scenario's seed (DEMO_PLAN 3.4), and check the one that is committed.

Every candidate seed is played as the scenario (`src/demo_scenario.py`: the seed's own sky plus
the scenario's starting stars) by three scripted profiles of `scripts/auto_playtest.py` -
`observer`, `balanced`, `talker` - for 12 handovers, once for each answer to the 1977 question
(stay silent, reply), because the reply draws from the game's stream and so gives a different
game. A seed passes when all of these hold in all six games:

    S0  Alpha Centauri is on the target list at generation 1
    S1  balanced and talker: the first reply from a living civilization arrives by generation 7
    S2  every profile: a threat is first listed in a generation from 3 to 10
    S3  every profile: the game is not over when generation 13 is reached
    S4  every profile: the end card is not empty at generation 13 - `demo.still_in_flight`
        holds at least one item that is not the 1977 reply (`wow_reply` alone would fill the
        list for anyone who answered, whatever they did afterwards)

S4 was first worded "at least one message is still in_flight at generation 13", a stand-in for
the end card never being empty. No seed of 1-5000 met that wording for the observer profile
together with S0-S3, so the orchestrator restated it as the aim itself (2027-01-01). The
earlier figure is still printed for every game ("in flight") and counted by the search; it
gates nothing.

    python scripts/find_demo_seed.py                      # search seeds 1-5000 on 8 processes
    python scripts/find_demo_seed.py --first 1 --last 500 --jobs 4
    python scripts/find_demo_seed.py --seed 123           # one seed in detail, with its robustness figure
    python scripts/find_demo_seed.py --check              # exit 0 if the committed seed passes S0-S4

The robustness figure is reported, not gated: of 50 games of random legal actions on the seed,
the share that meet S1, S2 and S3. Nothing here loosens a condition; a search that finds no seed
says which condition failed how often and names the closest seeds.
"""
import argparse
import contextlib
import json
import logging
import os
import random
import sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
os.environ.setdefault("LOS_OFFLINE", "1")

from scripts.auto_playtest import AutoPlayer  # noqa: E402
from src import demo_scenario  # noqa: E402
from src.web_api import GameSession  # noqa: E402

PROFILES = ("observer", "balanced", "talker")
OPENINGS = ("silent", "reply")
REPLY_PROFILES = ("balanced", "talker")           # S1 is asked of these two
ANCHOR_STAR = "Alpha Centauri"                    # S0: the first-minute script names it
FIRST_REPLY_BY = 7                                # S1
THREAT_WINDOW = (3, 10)                           # S2
CONDITIONS = ("S0", "S1", "S2", "S3", "S4")
DEFAULT_FIRST, DEFAULT_LAST, DEFAULT_JOBS = 1, 5000, 8
ROBUSTNESS_RUNS = 50
DEFENSES = ("emergency", "evacuate", "diplomacy")


def last_generation() -> int:
    return int(demo_scenario.load(demo_scenario.SCENARIO_ID, ROOT / "data")["last_generation"])


def play_profile(seed: int, profile: str, opening: str) -> dict:
    """One scripted game of the scenario on `seed`; what S0-S4 need to know about it."""
    program = demo_scenario.new_program(seed=seed, offline=True, data_dir=ROOT / "data")
    end = program.scenario_last_generation + 1
    program.drain_events()
    facts = {"profile": profile, "opening": opening,
             "anchor": ANCHOR_STAR in program.star_systems,
             "first_reply": None, "first_threat": None, "sky_changes": 0}
    if opening == "reply":
        program.wow_signal.reply("")
    else:
        program.wow_signal.stay_silent()
    player = AutoPlayer(1, profile, seed=seed, max_gen=end, program=program)
    if program.pending_attack_warnings:
        facts["first_threat"] = program.generation
    while not program.game_over and program.generation < end:
        player.resolve_pending_event()
        player.make_decisions()
        program.advance_generation()
        for event in program.drain_events():
            if event.kind == "response_received" and facts["first_reply"] is None:
                facts["first_reply"] = program.generation
            elif event.kind == "sky_change":
                facts["sky_changes"] += 1
        if facts["first_threat"] is None and program.view_state()["threats"]:
            facts["first_threat"] = program.generation
    view = program.view_state()
    facts["generation"] = program.generation
    facts["game_over"] = bool(program.game_over)
    # The earlier wording of S4, kept as a figure: messages a reply may still come to.
    facts["in_flight"] = sum(1 for system in view["systems"] for sent in system["messages_sent"]
                             if sent["fate"] == "in_flight")
    facts["still_in_flight"] = len(view["demo"]["still_in_flight"])
    facts["beyond_wow"] = sum(1 for item in view["demo"]["still_in_flight"] if item["kind"] != "wow_reply")
    return facts


def judge(games) -> dict:
    """S0-S4 over the games of one seed: for each condition, the games that fail it."""
    end = last_generation() + 1
    failed = {name: [] for name in CONDITIONS}
    for game in games:
        tag = f"{game['profile']}/{game['opening']}"
        if not game["anchor"]:
            failed["S0"].append(tag)
        if game["profile"] in REPLY_PROFILES and not (
                game["first_reply"] is not None and game["first_reply"] <= FIRST_REPLY_BY):
            failed["S1"].append(tag)
        if not (game["first_threat"] is not None
                and THREAT_WINDOW[0] <= game["first_threat"] <= THREAT_WINDOW[1]):
            failed["S2"].append(tag)
        if game["game_over"] or game["generation"] < end:
            failed["S3"].append(tag)
        if game["beyond_wow"] < 1:
            failed["S4"].append(tag)
    return failed


@contextlib.contextmanager
def quiet():
    """The engine's log off, and afterwards as it was: whoever calls this may be a test of that log."""
    before = logging.root.manager.disable
    logging.disable(logging.CRITICAL)
    try:
        yield
    finally:
        logging.disable(before)


@quiet()
def examine(seed: int) -> dict:
    """Play one seed with every profile and opening and judge it."""
    games = [play_profile(seed, profile, opening) for opening in OPENINGS for profile in PROFILES]
    failed = judge(games)
    by_opening = {opening: judge([g for g in games if g["opening"] == opening]) for opening in OPENINGS}
    return {
        "seed": seed,
        "games": games,
        "failed": failed,
        "passes": not any(failed.values()),
        "passes_opening": {opening: not any(result.values()) for opening, result in by_opening.items()},
        "misses": sum(len(tags) for tags in failed.values()),
    }


def random_game(seed: int, run: int) -> dict:
    """One game of random legal actions through the web facade; S1-S3 facts about it."""
    rng = random.Random(f"demo-robustness:{seed}:{run}")
    session = GameSession(data_dir=ROOT / "data")
    state = json.loads(session.new_game(seed=seed, scenario=demo_scenario.SCENARIO_ID))
    end = state["demo"]["last_generation"] + 1
    facts = {"first_reply": None, "first_threat": None, "stuck": False}

    def do(action, **params):
        nonlocal state
        result = json.loads(session.perform(action, json.dumps(params)))
        state = result["state"]
        for event in result["events"]:
            if event["kind"] == "response_received" and facts["first_reply"] is None:
                facts["first_reply"] = state["generation"]
        if facts["first_threat"] is None and state["threats"]:
            facts["first_threat"] = state["generation"]
        return result

    do("wow_reply", text="") if rng.random() < 0.5 else do("wow_silent")
    while state["generation"] < end and not state["game_over"]:
        offered = {spec["id"] for spec in state["actions"]}
        if state["pending_event"] is not None:
            do("respond_event", choice=rng.randrange(len(state["pending_event"]["choices"])))
            continue
        if "advance_generation" not in offered:
            facts["stuck"] = True
            break
        names = [system["name"] for system in state["systems"]]
        for _ in range(rng.randrange(0, 7)):
            choice = rng.choice(sorted(offered - {"advance_generation", "respond_event"}))
            if choice == "send_message":
                do(choice, system=rng.choice(names), text="")
            elif choice in ("focus_research", "listen_swan_song", "genesis_seed"):
                pool = {"listen_swan_song": state["swan_song_targets"],
                        "genesis_seed": state["genesis"]["targets"]}.get(choice) or names
                do(choice, system=rng.choice(pool))
            elif choice == "research_tech":
                available = state["technologies"]["available"]
                if available:
                    tech = rng.choice(available)
                    result = do(choice, tech=tech["id"])
                    if result["needs"]:
                        do("choose_doctrine", tech=tech["id"],
                           choice=rng.randrange(len(result["needs"]["options"])))
            elif choice == "defend":
                if not state["threats"]:
                    continue        # talked down earlier in this same turn
                do(choice, threat=rng.randrange(len(state["threats"])), defense=rng.choice(DEFENSES))
            else:
                do(choice)
            if state["game_over"] or state["pending_event"] is not None:
                break
        if state["pending_event"] is None and not state["game_over"]:
            do("advance_generation")
    facts["generation"] = state["generation"]
    facts["game_over"] = state["game_over"]
    facts["ended"] = bool(state["demo"]["ended"])
    return facts


@quiet()
def robustness(seed: int, runs: int = ROBUSTNESS_RUNS) -> dict:
    """Of `runs` games of random legal actions, how many meet S1, S2 and S3."""
    end = last_generation() + 1
    counts = Counter()
    for run in range(runs):
        game = random_game(seed, run)
        s1 = game["first_reply"] is not None and game["first_reply"] <= FIRST_REPLY_BY
        s2 = game["first_threat"] is not None and THREAT_WINDOW[0] <= game["first_threat"] <= THREAT_WINDOW[1]
        s3 = not game["game_over"] and game["generation"] >= end
        counts.update({"S1": s1, "S2": s2, "S3": s3, "all": s1 and s2 and s3, "stuck": game["stuck"]})
    return {"runs": runs, **{name: counts[name] for name in ("S1", "S2", "S3", "all", "stuck")}}


def describe(result: dict) -> str:
    lines = [f"seed {result['seed']}: {'PASSES' if result['passes'] else 'fails'} S0-S4"
             + ("" if result["passes"] else " (" + ", ".join(
                 f"{name}: {', '.join(tags)}" for name, tags in result["failed"].items() if tags) + ")")]
    for game in result["games"]:
        lines.append(
            f"  {game['profile']:<9}{game['opening']:<7} first reply gen {str(game['first_reply']):<5}"
            f"first threat gen {str(game['first_threat']):<5}reached gen {game['generation']:<3}"
            f"game over {str(game['game_over']):<6}end-card items {game['still_in_flight']:<3}"
            f"(not the 1977 reply: {game['beyond_wow']:<3}) in flight {game['in_flight']:<3}"
            f"sky changes {game['sky_changes']}")
    return "\n".join(lines)


def search(first: int, last: int, jobs: int) -> int:
    seeds = range(first, last + 1)
    with ProcessPoolExecutor(max_workers=jobs) as pool:
        results = list(pool.map(examine, seeds, chunksize=25))
    failing = Counter()
    for result in results:
        for name, tags in result["failed"].items():
            if tags:
                failing[name] += 1
    passing = [r for r in results if r["passes"]]
    one_opening = {opening: [r["seed"] for r in results if r["passes_opening"][opening]]
                   for opening in OPENINGS}
    print(f"seeds {first}-{last}: {len(results)} played, {len(passing)} pass S0-S4 in all six games")
    for name in CONDITIONS:
        print(f"  {name} fails on {failing[name]} seeds ({failing[name] / len(results):.1%})")
    for opening in OPENINGS:
        print(f"  pass with the '{opening}' opening alone: {len(one_opening[opening])}")
    print("  the earlier wording of S4 (a message still in_flight at generation 13), not gated:")
    for profile in PROFILES:
        for opening in OPENINGS:
            met = sum(1 for r in results for g in r["games"]
                      if g["profile"] == profile and g["opening"] == opening and g["in_flight"] >= 1)
            print(f"    {profile}/{opening}: met on {met} seeds ({met / len(results):.1%})")
    both = sum(1 for r in results if all(g["in_flight"] >= 1 for g in r["games"]))
    print(f"    met in all six games: {both} seeds")
    if passing:
        print("passing seeds: " + ", ".join(str(r["seed"]) for r in passing))
        for result in passing:
            print(describe(result))
    else:
        closest = sorted(results, key=lambda r: (r["misses"], r["seed"]))[:10]
        print("no seed passes; the closest (fewest failing games):")
        for result in closest:
            print(describe(result))
    return 0 if passing else 1


def report(seed: int) -> dict:
    result = examine(seed)
    print(describe(result))
    figure = robustness(seed)
    print(f"  robustness: of {figure['runs']} games of random legal actions, {figure['all']} meet S1, S2 and S3 "
          f"({figure['all'] / figure['runs']:.0%}); S1 {figure['S1']}, S2 {figure['S2']}, S3 {figure['S3']}; "
          f"{figure['stuck']} reached a state with no way forward")
    return result


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Find or check the demo scenario's seed (DEMO_PLAN 3.4)")
    parser.add_argument("--first", type=int, default=DEFAULT_FIRST)
    parser.add_argument("--last", type=int, default=DEFAULT_LAST)
    parser.add_argument("--jobs", type=int, default=DEFAULT_JOBS, help="worker processes (default 8)")
    parser.add_argument("--seed", type=int, help="examine one seed in detail")
    parser.add_argument("--check", action="store_true", help="exit 0 if the committed seed passes S0-S4")
    args = parser.parse_args(argv)
    if args.check:
        seed = int(demo_scenario.load(demo_scenario.SCENARIO_ID, ROOT / "data")["seed"])
        return 0 if report(seed)["passes"] else 1
    if args.seed is not None:
        report(args.seed)
        return 0
    return search(args.first, args.last, args.jobs)


if __name__ == "__main__":
    sys.exit(main())
