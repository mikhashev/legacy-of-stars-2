"""The dates of DEMO_PLAN 5.3: a message's all-clear year, and when a fleet left, when the light
of that reached us and where it must be now.

They are arithmetic of things the player already has - a send generation, a distance, a launch
that has been seen - so they are checked here against that arithmetic and, in
`tests/test_two_worlds.py`, against a world that differs in one hidden fact.
"""
import json
import math
import os
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
os.environ.setdefault("LOS_OFFLINE", "1")

from src import save_manager  # noqa: E402
from src.attack_warning import ATTACK_SPEED_C, ATTACK_TYPE_LABELS  # noqa: E402
from src.legacy_of_stars_v3 import ContactProgram  # noqa: E402
from tests.test_two_worlds import NAME, NEIGHBOURS, START_GENERATION, World  # noqa: E402

#: Distances chosen for the rounding: just over and exactly on half a year, where rounding each
#: leg of the trip up separately would put the launch light after the generation that shows it.
DISTANCES = (1.0, 4.2, 4.37, 12.1, 12.4, 12.5, 12.6, 20.0, 24.9, 25.0, 25.1, 37.0, 37.2, 37.5, 62.5, 80.0, 87.5)
SEND_YEAR = 1977 + (START_GENERATION - 1) * 25


def message(view):
    return view["systems"][0]["messages_sent"][-1]


class AllClearYearTest(unittest.TestCase):
    def test_it_is_on_every_message_whatever_its_fate(self):
        fates = set()
        for distance in DISTANCES:
            for name, (strategy, options) in list(NEIGHBOURS.items()) + [("nobody there", (None, {}))]:
                with self.subTest(distance=distance, neighbour=name):
                    world = World(distance, strategy, **options)
                    world.send()
                    fleet_generations = max(2, math.ceil(11 * distance / 25))
                    expected = SEND_YEAR + 25 * fleet_generations
                    for _ in range(2 * fleet_generations + 2):
                        sent = message(world.program.view_state())
                        fates.add(sent["fate"])
                        self.assertEqual(sent["all_clear_year"], expected)
                        self.assertIsInstance(sent["all_clear_year"], int)
                        if world.program.game_over:
                            break
                        world.advance()
        self.assertEqual(fates, {"in_flight", "replied", "nobody", "unanswered"})

    def test_it_is_never_earlier_than_eleven_light_times(self):
        for distance in DISTANCES:
            world = World(distance, "L")
            world.send()
            self.assertGreaterEqual(message(world.program.view_state())["all_clear_year"],
                                    SEND_YEAR + 11 * distance)

    def test_a_fleet_answering_the_message_has_landed_by_then(self):
        for distance in DISTANCES:
            for strategy, deception in (("LA", 0.0), ("LBA", 0.3), ("LBA", 0.8)):
                with self.subTest(distance=distance, strategy=strategy, deception=deception):
                    world = World(distance, strategy, deception=deception)
                    world.send()
                    all_clear = message(world.program.view_state())["all_clear_year"]
                    launch = world.program.pending_launches[0]
                    landing_year = 1977 + (launch["arrival_gen"] - 1) * 25
                    # Held back one generation only where the engine keeps a strike behind its
                    # own launch light (the nearest stars).
                    self.assertLessEqual(landing_year, max(all_clear, 1977 + launch["detect_gen"] * 25))


class LaunchYearTest(unittest.TestCase):
    def _seen_fleet(self, distance, strategy, deception):
        world = World(distance, strategy, deception=deception)
        world.send()
        hidden = dict(world.program.pending_launches[0])
        while not world.program.pending_attack_warnings:
            self.assertEqual(world.program.view_state()["threats"], [])
            world.advance()
        return world, hidden

    def test_a_fleet_answering_a_message_is_dated_when_it_is_scheduled(self):
        for distance in DISTANCES:
            for strategy, deception in (("LA", 0.0), ("LBA", 0.3), ("LBA", 0.8)):
                with self.subTest(distance=distance, strategy=strategy, deception=deception):
                    world, hidden = self._seen_fleet(distance, strategy, deception)
                    program = world.program
                    threat = program.view_state()["threats"][0]
                    self.assertEqual(threat["launch_year"], hidden["launch_year"])
                    self.assertEqual(program.pending_attack_warnings[0].launch_year, hidden["launch_year"])
                    # Within a year of the moment our message is read, and its light is back
                    # with the reply: 2 x distance after we sent, rounded up.
                    self.assertLess(abs(threat["launch_year"] - (SEND_YEAR + distance)), 1)
                    self.assertEqual(threat["launch_seen_year"], SEND_YEAR + math.ceil(2 * distance))
                    self.assertEqual(threat["launch_seen_year"] - threat["launch_year"], math.ceil(distance))
                    self.assertGreaterEqual(threat["launch_seen_year"] - threat["launch_year"], distance)
                    self.assertLessEqual(threat["launch_seen_year"], program.current_year)
                    self.assertGreater(threat["launch_seen_year"], program.current_year - 25)

    def test_a_fleet_provoked_by_leakage_is_dated_the_year_it_noticed_us(self):
        for distance in DISTANCES:
            for attack_type, listed_as in (("laser_sail", "laser_sail_probe"), ("fusion", "fusion_strike")):
                with self.subTest(distance=distance, attack=attack_type):
                    world = World(distance, "LA")
                    world.leak(attack_type)
                    noticed = world.program.current_year
                    while not world.program.pending_attack_warnings:
                        self.assertEqual(world.program.view_state()["threats"], [])
                        world.advance()
                    threat = world.program.view_state()["threats"][0]
                    self.assertEqual(threat["attack_type"], listed_as)
                    self.assertEqual(threat["launch_year"], noticed)
                    self.assertEqual(threat["launch_seen_year"], noticed + math.ceil(distance))
                    self.assertLessEqual(threat["launch_seen_year"], world.program.current_year)

    def test_the_inferred_distance_is_the_arithmetic_and_never_negative(self):
        for distance in DISTANCES:
            for attack_type in ("laser_sail", "fusion"):
                with self.subTest(distance=distance, attack=attack_type):
                    world = World(distance, "LA")
                    world.leak(attack_type)
                    while not world.program.pending_attack_warnings:
                        world.advance()
                    previous = None
                    for _ in range(12):
                        threats = world.program.view_state()["threats"]
                        if not threats or world.program.game_over:
                            break
                        threat = threats[0]
                        speed = ATTACK_SPEED_C[threat["attack_type"]]
                        years = world.program.current_year - threat["launch_year"]
                        self.assertAlmostEqual(threat["inferred_distance_ly"],
                                               max(0.0, distance - speed * years), delta=0.0501)
                        self.assertGreaterEqual(threat["inferred_distance_ly"], 0)
                        self.assertEqual(threat["inferred_distance_ly"], round(threat["inferred_distance_ly"], 1))
                        self.assertLessEqual(threat["inferred_distance_ly"], threat["source_distance"])
                        if previous is not None:
                            self.assertLessEqual(threat["inferred_distance_ly"], previous)
                        previous = threat["inferred_distance_ly"]
                        world.advance()

    def test_a_fleet_that_lands_has_all_but_arrived_by_the_arithmetic(self):
        for distance in DISTANCES:
            world = World(distance, "LA")
            world.send()
            while not world.program.pending_attack_warnings:
                world.advance()
            warning = world.program.pending_attack_warnings[0]
            while world.program.generation < warning.arrival_gen - 1:
                world.advance()
            world.program.generation = warning.arrival_gen      # the year it lands, before the strike
            self.assertLessEqual(world.program.inferred_distance_ly(warning), 0.1)

    def test_every_kind_of_attack_has_a_speed(self):
        self.assertEqual(set(ATTACK_SPEED_C), set(ATTACK_TYPE_LABELS))
        self.assertTrue(all(0 < speed < 1 for speed in ATTACK_SPEED_C.values()))

    def test_the_year_survives_a_save_hidden_and_seen(self):
        world = World(20.0, "LA")
        world.send()
        hidden = world.program.pending_launches[0]["launch_year"]
        self.assertIsInstance(hidden, int)
        restored = save_manager.deserialize(save_manager.serialize(world.program), offline=True)
        self.assertEqual(restored.pending_launches[0]["launch_year"], hidden)
        self.assertNotIn(str(hidden), json.dumps(restored.view_state()["threats"]))

        while not world.program.pending_attack_warnings:
            world.advance()
        restored = save_manager.deserialize(save_manager.serialize(world.program), offline=True)
        self.assertEqual(restored.view_state()["threats"], world.program.view_state()["threats"])
        self.assertEqual(restored.view_state()["threats"][0]["launch_year"], hidden)

    def test_an_older_save_derives_the_year_from_the_arrival_and_the_speed(self):
        for distance in DISTANCES:
            for strategy, leak in (("LA", None), ("LA", "laser_sail"), ("LA", "fusion")):
                with self.subTest(distance=distance, leak=leak):
                    world = World(distance, strategy)
                    if leak:
                        world.leak(leak)
                    else:
                        world.send()
                    while not world.program.pending_attack_warnings:
                        world.advance()
                    recorded = world.program.view_state()["threats"][0]
                    data = world.program.to_dict()
                    for entry in data["pending_attack_warnings"]:
                        del entry["launch_year"]               # as a save from before the field
                    older = ContactProgram.from_dict(data, offline=True)
                    threat = older.view_state()["threats"][0]
                    self.assertIsInstance(threat["launch_year"], int)
                    self.assertEqual(threat["launch_seen_year"] - threat["launch_year"], math.ceil(distance))
                    self.assertLessEqual(threat["launch_seen_year"], older.current_year)
                    self.assertGreaterEqual(threat["inferred_distance_ly"], 0)
                    # Such a save can only bound the year: within a generation of the recorded
                    # one, and early enough to land on time at the fleet's speed.
                    self.assertLess(abs(threat["launch_year"] - recorded["launch_year"]), 25)
                    speed = ATTACK_SPEED_C[threat["attack_type"]]
                    self.assertGreaterEqual((threat["arrival_year"] - threat["launch_year"]) * speed,
                                            distance - 1e-9)

    def test_a_hidden_launch_in_an_older_save_still_loads(self):
        world = World(20.0, "LA")
        world.send()
        data = world.program.to_dict()
        for entry in data["pending_launches"]:
            del entry["launch_year"]
        older = ContactProgram.from_dict(data, offline=True)
        self.assertIsNone(older.pending_launches[0]["launch_year"])
        older.generation = older.pending_launches[0]["detect_gen"]
        older._reveal_launches()
        threat = older.view_state()["threats"][0]
        self.assertLessEqual(threat["launch_seen_year"], older.current_year)

    def test_the_three_fields_are_on_listed_threats_only(self):
        world = World(20.0, "LA")
        world.send()
        text = json.dumps(world.program.view_state())
        for field in ("launch_year", "launch_seen_year", "inferred_distance_ly"):
            self.assertNotIn(field, text)
        while not world.program.pending_attack_warnings:
            world.advance()
        threat = world.program.view_state()["threats"][0]
        self.assertEqual(threat["source"], NAME)
        for field in ("launch_year", "launch_seen_year", "inferred_distance_ly"):
            self.assertIn(field, threat)


if __name__ == "__main__":
    unittest.main()
