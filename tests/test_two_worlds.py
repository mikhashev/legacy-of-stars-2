"""Two worlds: nothing the player sees may depend on light that has not arrived yet.

Two games are identical except for one hidden fact about one star. They are played with the
same moves, and everything shown to the player is compared turn by turn. Until light carrying
the difference can reach Earth the two must match exactly - whatever the field, the event or the
wording, including ones nobody thought of when this file was written.

The engine's own random draws for hidden decisions are the one thing kept out of the comparison:
whether a civilization rolled for an answer shifts the shared random stream, which would rename
the next director without telling the player anything. `World` puts the stream back after them.

Leaks we know about and have not closed are `expectedFailure` in `KnownLeaksTest`. The WOW!
source, Genesis colonies and the mirror civilization are not covered here.
"""
import json
import os
import random
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
os.environ.setdefault("LOS_OFFLINE", "1")

from src import textkeys  # noqa: E402
from src.civ_timeline import CivEvent, CivilizationStage, CivState, CivTimeline  # noqa: E402
from src.legacy_of_stars_v3 import ContactProgram, StarSystem  # noqa: E402
from src.summary import build_summary  # noqa: E402

NAME = "Tau Ceti"
START_GENERATION = 4                    # 2052
DISTANCES = (4.2, 12.5, 20.0, 37.0, 80.0)
RANDOM = "src.legacy_of_stars_v3.random.random"


class World:
    """One game with a single hand-written neighbour."""

    #: Set by `DemoTwoWorldsTest`: the worlds are then games of the demo scenario, so its block
    #: (`demo.still_in_flight`, the end card's list) is compared like every other field.
    scenario = None

    def __init__(self, distance, strategy, *, deception=0.0, roll=0.0, events=(), knowledge=30):
        self.roll = roll                # what the neighbour rolls when it decides to answer
        program = self.program = ContactProgram(seed=99, offline=True)
        if self.scenario is not None:
            program.scenario, program.scenario_last_generation = self.scenario, 12
        system = self.system = StarSystem(NAME, distance)
        system._clear_civilization()
        system.has_civilization, system.knowledge = False, knowledge
        if strategy is not None:
            system.has_civilization = True
            system.civilization_age = 477
            system.civilization_stage = CivilizationStage.DIGITAL
            system.civilization_attitude = 0.5
            system.civilization_type = "biological_pure"
            system.true_strategy = strategy
            system.deception_level = deception
            system.timeline = CivTimeline(1500, CivState(
                alive=True, stage=CivilizationStage.DIGITAL, strategy=strategy, attitude=0.5,
                civ_type="biological_pure", deception=deception, died_year=None), list(events))
        program.star_systems = {NAME: system}
        program.undiscovered = []
        program.swan_song_manager.swan_songs.clear()
        program.generation = START_GENERATION
        program.funding = program.public_support = 90
        program.action_points = program.max_action_points = 4
        program._observe_system(system)
        program.drain_events()
        program.leakage_system.calculate_detection_probability = lambda *a: 0.0
        self._keep_stream(program, "_process_passive_leakage")
        random.seed(5)
        self.stream = random.getstate()

    @staticmethod
    def _keep_stream(program, name):
        method = getattr(program, name)

        def wrapped(*args):
            state = random.getstate()
            try:
                return method(*args)
            finally:
                random.setstate(state)
        setattr(program, name, wrapped)

    def send(self):
        with mock.patch(RANDOM, return_value=self.roll):
            self.program.send_message(NAME, "Hello")

    def advance(self):
        random.setstate(self.stream)
        self.program.message = ""
        self.program.advance_generation()
        self.stream = random.getstate()

    def leak(self, attack_type):
        """The neighbour, if hostile, notices our leakage in the generation about to begin."""
        system = self.program.leakage_system
        system.calculate_detection_probability = lambda *a: 1.1
        system.determine_attack_type = lambda *a: attack_type
        self.advance()
        system.calculate_detection_probability = lambda *a: 0.0

    def public(self):
        """Everything a front-end can put in front of the player right now.

        A text is its words and its reference (DEMO_PLAN 5.7): the key and the parameters reach
        the screen too, so a key that named a hidden fact, or a parameter that carried one,
        would tell the worlds apart exactly as a sentence would. The references inside
        `view_state()` are plain fields of the view; the ones on the message, on the events and
        on the briefing travel on the text itself and are read out here.
        """
        program = self.program
        random.setstate(self.stream)
        briefing = program.ai_advisor._rule_based_briefing(program)
        return {
            "view": json.loads(json.dumps(program.view_state())),
            "message": program.message,
            "message_ref": textkeys.ref(program.message),
            "events": [[e.kind, e.text, textkeys.ref(e.text), json.loads(json.dumps(e.data))]
                       for e in program.drain_events()],
            "report": build_summary(program).splitlines(),
            "briefing": briefing,
            "briefing_ref": textkeys.ref(briefing),
        }


def differences(a, b, path=""):
    if isinstance(a, dict) and isinstance(b, dict):
        return [d for k in sorted(set(a) | set(b)) for d in differences(a.get(k), b.get(k), f"{path}.{k}")]
    if isinstance(a, list) and isinstance(b, list) and len(a) == len(b):
        return [d for i, (x, y) in enumerate(zip(a, b)) for d in differences(x, y, f"{path}[{i}]")]
    return [] if a == b else [f"{path[1:]}: {a!r} != {b!r}"]


#: name -> (strategy, keyword arguments). All look the same through a telescope.
NEIGHBOURS = {
    "listener": ("L", {}),
    "answers": ("LB", {"roll": 0.0}),
    "stays silent": ("LB", {"roll": 0.99}),
    "cautious, answers": ("LR", {"roll": 0.0}),
    "aggressor": ("LA", {}),
    "open trap": ("LBA", {"deception": 0.3}),
    "baited trap": ("LBA", {"deception": 0.8}),
}


class TwoWorldsTest(unittest.TestCase):
    def assert_same(self, first, second, when):
        found = differences(first.public(), second.public())
        self.assertEqual(found, [], f"\n{when}: the player can tell the worlds apart:\n" + "\n".join(found))

    def compare_messages(self, make_first, make_second, light_year, sends=3):
        """Send for `sends` turns running; compare every turn before `light_year`."""
        first, second = make_first(), make_second()
        while first.program.current_year < light_year:
            when = f"year {first.program.current_year}, light at {light_year}"
            if sends > 0:
                first.send()
                second.send()
                sends -= 1
                self.assert_same(first, second, f"{when}, after a message")
            first.advance()
            second.advance()
            if first.program.current_year < light_year:
                self.assert_same(first, second, f"{when}, next generation")

    def test_a_message_says_nothing_before_its_reply_could_arrive(self):
        send_year = 1977 + (START_GENERATION - 1) * 25
        for distance in DISTANCES:
            for name, (strategy, options) in NEIGHBOURS.items():
                with self.subTest(distance=distance, neighbour=name):
                    self.compare_messages(lambda: World(distance, "L"),
                                          lambda: World(distance, strategy, **options),
                                          send_year + 2 * distance)

    def test_an_unstudied_star_does_not_say_whether_anyone_is_there(self):
        send_year = 1977 + (START_GENERATION - 1) * 25
        for distance in DISTANCES:
            for name, (strategy, options) in NEIGHBOURS.items():
                with self.subTest(distance=distance, neighbour=name):
                    self.compare_messages(lambda: World(distance, None, knowledge=0),
                                          lambda: World(distance, strategy, knowledge=0, **options),
                                          send_year + 2 * distance)

    def test_a_death_is_unknown_until_its_light_arrives(self):
        send_year = 1977 + (START_GENERATION - 1) * 25
        for distance in (20.0, 37.0, 80.0):
            died = send_year + int(distance) - 5          # while our message is still crossing
            with self.subTest(distance=distance):
                self.compare_messages(
                    lambda: World(distance, "L"),
                    lambda: World(distance, "LB", events=[CivEvent(died, "extinct", {"has_swan_song": False})]),
                    died + distance)

    def test_a_launch_provoked_by_leakage_is_unknown_until_its_light_arrives(self):
        for distance in DISTANCES:
            for attack_type in ("laser_sail", "fusion", "information"):
                with self.subTest(distance=distance, attack=attack_type):
                    first, second = World(distance, "L"), World(distance, "LA")
                    first.leak(attack_type)
                    second.leak(attack_type)
                    self.assertTrue(second.system.has_detected_earth)
                    light_year = second.program.current_year + distance
                    # Writing to a star that is already coming for us must not give it away.
                    first.send()
                    second.send()
                    self.assert_same(first, second, "after a message")
                    while first.program.current_year + 25 < light_year:
                        first.advance()
                        second.advance()
                        self.assert_same(first, second, f"year {first.program.current_year}")


class ReferencesAreComparedTest(unittest.TestCase):
    """The comparison above is only as good as what `World.public()` puts into it."""

    def test_the_references_of_what_the_player_reads_are_in_the_comparison(self):
        world = World(20.0, "LB")
        world.send()
        public = world.public()
        self.assertEqual(public["message_ref"]["key"], "message.send.sent")
        self.assertEqual(public["message_ref"]["params"]["system"], NAME)
        self.assertEqual(public["briefing_ref"]["key"], textkeys.JOIN_KEY)
        self.assertEqual(public["view"]["systems"][0]["description_key"], "dossier.stage")
        self.assertEqual(public["view"]["generation_log"][0]["summary_key"], "log.send_message")
        world.advance()
        kinds = {kind: reference for kind, _text, reference, _data in world.public()["events"]}
        self.assertEqual(kinds["generation_start"]["key"], "event.generation_start")

    def test_a_reference_that_differs_is_a_difference(self):
        first, second = World(20.0, "L"), World(20.0, "LA")
        first.send()
        second.send()
        one, other = first.public(), second.public()
        self.assertEqual(differences(one, other), [])
        other["message_ref"]["params"]["generation"] += 1
        other["view"]["systems"][0]["description_params"]["stage"] = "INTERSTELLAR"
        found = differences(one, other)
        self.assertEqual(len(found), 2)
        self.assertTrue(any(line.startswith("message_ref.params.generation") for line in found), found)
        self.assertTrue(any("description_params.stage" in line for line in found), found)


class DemoTwoWorldsTest(TwoWorldsTest):
    """The same four comparisons inside the demo scenario, where `view_state()["demo"]` exists."""

    def setUp(self):
        World.scenario = "first_300_years"
        self.addCleanup(setattr, World, "scenario", None)

    def test_the_demo_block_is_there_to_be_compared(self):
        world = World(20.0, "LA")
        world.send()
        block = world.public()["view"]["demo"]
        self.assertEqual(block["scenario"], "first_300_years")
        self.assertEqual({item["kind"] for item in block["still_in_flight"]},
                         {"message", "reply_window", "all_clear"})


class LightDoesArriveTest(unittest.TestCase):
    """The other half: once the light is here the player is told, with time to act on it."""

    def test_a_fleet_is_seen_when_its_launch_light_arrives(self):
        for distance in DISTANCES:
            for strategy, deception in (("LA", 0.0), ("LBA", 0.3), ("LBA", 0.8)):
                with self.subTest(distance=distance, strategy=strategy, deception=deception):
                    world = World(distance, strategy, deception=deception)
                    world.send()
                    light_year = world.program.current_year + 2 * distance
                    world.program.drain_events()
                    while world.program.current_year < light_year:
                        world.advance()
                    public = world.public()
                    self.assertEqual([t["source"] for t in public["view"]["threats"]], [NAME])
                    self.assertGreaterEqual(public["view"]["threats"][0]["eta"], 1)
                    self.assertIn("attack_warning", [e[0] for e in public["events"]])

    def test_a_leakage_fleet_leaves_a_generation_to_prepare(self):
        for distance in DISTANCES:
            for attack_type in ("laser_sail", "fusion"):
                with self.subTest(distance=distance, attack=attack_type):
                    world = World(distance, "LA")
                    world.leak(attack_type)
                    light_year = world.program.current_year + distance
                    while world.program.current_year < light_year:
                        world.advance()
                    threats = world.public()["view"]["threats"]
                    self.assertEqual(len(threats), 1)
                    self.assertGreaterEqual(threats[0]["eta"], 1)


class KnownLeaksTest(unittest.TestCase):
    """Open leaks. When one is closed its test passes, and this file has to be updated."""

    def _seen_fleet(self, strategy, deception):
        world = World(20.0, strategy, deception=deception)
        world.send()
        while not world.program.pending_attack_warnings:
            world.advance()
        world.program.calculate_ap()
        with mock.patch(RANDOM, return_value=0.99):
            world.program.defend_diplomacy(0)
        return world.program.message

    @unittest.expectedFailure
    def test_a_peace_offer_is_not_answered_the_moment_it_is_sent(self):
        self.assertEqual(self._seen_fleet("LA", 0.0), self._seen_fleet("LBA", 0.3))

    @unittest.expectedFailure
    def test_the_report_of_a_running_game_does_not_name_strategies(self):
        reports = []
        for strategy in ("LR", "LB"):
            world = World(20.0, strategy)
            world.system.received_messages.append("Hello")
            reports.append(build_summary(world.program))
        self.assertEqual(*reports)


if __name__ == "__main__":
    unittest.main()
