"""
Record the demo scenario's reference line of play (DEMO_PLAN 5.3).

`data/scenarios/first_300_years.json` keeps one recorded game of the scenario: the opening and
then the actions of each generation. `GameSession.perform("demo_replay", {"generation": n})`
replays it to the start of generation n, which is how a frame of any generation is one
deterministic call away for the scene, the interface and the store captures.

The line is played here by a guide that reads only `ViewState` - what a player sees - and
follows the demo's own script (DEMO_PLAN 3.1): observe and write to Alpha Centauri in 1977,
study the near stars, buy the first Detection technology, write to stars beyond 25
light-years, keep up a correspondence with whoever answers, prepare when a launch is seen. It
is recorded as plain actions, so replaying it does not depend on this script.

    python scripts/record_demo_play.py                 # play the committed seed, print the line
    python scripts/record_demo_play.py --seed 331      # the same guide on another seed
    python scripts/record_demo_play.py --write         # store the line in the scenario file
    python scripts/record_demo_play.py --check         # exit 0 if the stored line is what the guide plays
"""
import argparse
import json
import logging
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
os.environ.setdefault("LOS_OFFLINE", "1")

from src import demo_scenario  # noqa: E402
from src.web_api import GameSession  # noqa: E402

SCENARIO_FILE = ROOT / "data" / "scenarios" / f"{demo_scenario.SCENARIO_ID}.json"
ANCHOR_STAR = "Alpha Centauri"
FAR_LY = 25.0                      # "a star beyond 25 light-years"
WATCHED = 20                       # knowledge at which the engine starts noticing sky changes
# The far transmissions, by generation: the first is still crossing when the next directors
# take over, the last two are what the end card finds in flight.
FAR_LETTERS = {3: "Pollux", 10: "Arcturus", 11: "Vega", 12: "Pollux"}
DETECTION_FIRST = ("optical_seti", "deep_space_network", "breakthrough_listen", "ska_telescope")


class Guide:
    """Plays one scenario game through the facade and keeps the actions that were applied."""

    def __init__(self, seed=None):
        self.session = GameSession(data_dir=ROOT / "data")
        self.state = json.loads(self.session.new_game(seed=seed, scenario=demo_scenario.SCENARIO_ID))
        self.opening = []
        self.generations = []
        self._turn = self.opening
        self.events = []           # (generation, kind, data) of everything the line produced

    def do(self, action, **params):
        result = json.loads(self.session.perform(action, json.dumps(params)))
        if result["ok"]:
            if action != "advance_generation":
                self._turn.append({"action": action, "params": params})
            self.state = result["state"]
            for event in result["events"]:
                self.events.append((self.state["generation"], event["kind"], event["data"]))
        return result

    # ------------------------------------------------------------------ what the guide reads
    def system(self, name):
        return next((s for s in self.state["systems"] if s["name"] == name), None)

    def ap(self):
        return self.state["status"]["action_points"]

    def near_first(self):
        return sorted((s for s in self.state["systems"] if s["distance"] < 1000),
                      key=lambda s: s["distance"])

    @staticmethod
    def awaiting(system):
        return any(sent["fate"] == "in_flight" for sent in system["messages_sent"])

    def next_letter(self):
        """Whom to write to this generation, or None.

        A star that has answered gets a letter every other generation while none is in
        flight to it. Otherwise the nearest star whose dossier shows somebody, and to which
        nothing was ever sent, gets a first one.
        """
        if self.state["generation"] % 2 == 1:
            for system in self.near_first():
                if system["contacted"] and not self.awaiting(system):
                    return system["name"]
        for system in self.near_first():
            shows_somebody = (system["knowledge"] >= WATCHED and "ivilization" in system["description"]
                              and "No signs" not in system["description"]
                              and "EXTINCT" not in system["description"].upper())
            if shows_somebody and not system["messages_sent"]:
                return system["name"]
        return None

    # ------------------------------------------------------------------ one generation
    def research(self):
        available = {t["id"]: t for t in self.state["technologies"]["available"] if not t["locked"]}
        order = [t for t in DETECTION_FIRST if t in available]
        order += sorted((t for t in available if t not in order), key=lambda t: (available[t]["cost"], t))
        for tech in order:
            if self.state["status"]["research_points"] >= available[tech]["cost"]:
                result = self.do("research_tech", tech=tech)
                if result["ok"] and result["needs"]:
                    self.do("choose_doctrine", tech=tech, choice=0)

    def prepare(self):
        for index, threat in enumerate(self.state["threats"]):
            if "Evacuation" not in threat["actions_taken"] and self.ap() >= 1 and threat["eta"] >= 1:
                self.do("defend", threat=index, defense="evacuate")

    def play_generation(self):
        generation = self.state["generation"]
        self._turn = []
        self.generations.append(self._turn)
        if self.state["pending_event"] is not None:
            self.do("respond_event", choice=0)
        self.research()
        self.prepare()

        if generation == 1:
            # The first minute, as the demo teaches it.
            self.do("focus_research", system=ANCHOR_STAR)
            self.do("send_message", system=ANCHOR_STAR, text="")
        far = FAR_LETTERS.get(generation)
        if far and self.system(far) and self.ap() >= 1:
            self.do("send_message", system=far, text="")
        if self.ap() >= 1 and self.state["status"]["public_support"] < 55:
            self.do("public_outreach")
        letter = self.next_letter()
        if letter and self.ap() >= 2:
            self.do("send_message", system=letter, text="")
        guard = 0
        while self.ap() >= 1 and guard < 8:
            guard += 1
            unwatched = [s for s in self.near_first() if s["knowledge"] < WATCHED and s["distance"] <= FAR_LY]
            deeper = [s for s in self.near_first() if s["knowledge"] < 60 and s["distance"] <= FAR_LY]
            pool = unwatched or deeper
            if pool:
                self.do("focus_research", system=pool[0]["name"])
            else:
                self.do("public_outreach")
        self.do("advance_generation")

    def play(self):
        self.do("wow_reply", text="")
        last = self.state["demo"]["last_generation"]
        while self.state["generation"] <= last and not self.state["game_over"]:
            self.play_generation()
        return {"opening": self.opening, "generations": self.generations}


def summarize(guide) -> str:
    lines = []
    for generation, kind, data in guide.events:
        if kind in ("response_received", "attack_warning", "attack_resolved", "sky_change",
                    "system_discovered", "info_attack", "game_over", "achievement", "philosophical_event"):
            detail = {k: v for k, v in data.items() if k != "text"}
            lines.append(f"  gen {generation:<3}{kind:<19}{json.dumps(detail, ensure_ascii=False)}")
    state = guide.state
    lines.append(f"  ends at generation {state['generation']}, game over {state['game_over']}, "
                 f"demo ended {state['demo']['ended']}, support {state['status']['public_support']}, "
                 f"funding {state['status']['funding']}")
    lines.append("  still in flight: " + "; ".join(
        f"{item['kind']} {item['system']} {item['year']}" for item in state["demo"]["still_in_flight"]))
    return "\n".join(lines)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    parser.add_argument("--seed", type=int, help="play this seed instead of the scenario's own")
    parser.add_argument("--write", action="store_true", help="store the line in the scenario file")
    parser.add_argument("--check", action="store_true", help="exit 0 if the stored line is what the guide plays")
    args = parser.parse_args(argv)
    logging.disable(logging.CRITICAL)
    guide = Guide(seed=args.seed)
    play = guide.play()
    spec = json.loads(SCENARIO_FILE.read_text(encoding="utf-8"))
    if args.check:
        same = spec["reference_play"] == play
        print("the stored reference line is what the guide plays" if same
              else "the stored reference line differs from what the guide plays now")
        return 0 if same else 1
    for number, turn in enumerate(play["generations"], 1):
        print(f"gen {number:<3}" + ", ".join(
            row["action"] + ("(" + str(next(iter(row["params"].values()))) + ")" if row["params"] else "")
            for row in turn))
    print(summarize(guide))
    if args.write:
        if args.seed is not None and args.seed != spec["seed"]:
            raise SystemExit("--write records the scenario's own seed; change the file's seed first")
        spec["reference_play"] = play
        with open(SCENARIO_FILE, "w", encoding="utf-8", newline="\n") as handle:
            json.dump(spec, handle, indent=1, ensure_ascii=False)
            handle.write("\n")
        print(f"written: {SCENARIO_FILE.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
