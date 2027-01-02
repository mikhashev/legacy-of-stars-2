"""
Attack Early Warning System: warnings, defensive actions, resolution and diplomacy.
"""
import json
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
os.environ.setdefault("LOS_OFFLINE", "1")

from src.attack_warning import ATTACK_TYPE_LABELS, AttackWarning  # noqa: E402
from src.legacy_of_stars_v3 import CivilizationStage, ContactProgram  # noqa: E402
from tests.light import see_launches  # noqa: E402

RANDOM = "src.legacy_of_stars_v3.random.random"


class AttackWarningTest(unittest.TestCase):
    def setUp(self):
        self.p = ContactProgram(seed=31, offline=True)
        for system in self.p.star_systems.values():
            system.timeline = None   # hand-written systems are static: the fields are the truth
            system.has_civilization = False
            system.true_strategy = None
        self.hostile = next(iter(self.p.star_systems.values()))
        self.hostile.has_civilization = True
        self.hostile.is_extinct = False
        self.hostile.true_strategy = "LA"
        self.hostile.civilization_stage = CivilizationStage.DIGITAL
        self.hostile.deception_level = 0.0
        self.hostile.distance = 10.0
        self.p.action_points = 3
        self.p.max_action_points = 3

    def test_message_creates_warning_with_preparation_time(self):
        arrival = self.p.attack_arrival_generation(self.hostile)
        self.p.send_message(self.hostile.name, "Hello!")
        self.assertEqual(self.p.pending_attack_warnings, [])
        self.assertNotIn("HOSTILE", self.p.message)
        see_launches(self.p)
        self.assertEqual(len(self.p.pending_attack_warnings), 1)
        warning = self.p.pending_attack_warnings[0]
        self.assertIs(warning.source, self.hostile)
        self.assertEqual(warning.arrival_gen, arrival)
        self.assertGreaterEqual(warning.get_etas_remaining(self.p.generation), 2)
        self.assertEqual(warning.type_label, ATTACK_TYPE_LABELS["fleet"])
        self.assertTrue(any("HOSTILE LAUNCH DETECTED" in e.text for e in self.p.drain_events()))
        self.assertIn("defend", [a.id for a in self.p.available_actions()])

    def test_emergency_defense_requires_all_ap_and_halves_damage(self):
        self.p.send_message(self.hostile.name, "Hello!")  # 1 AP spent
        see_launches(self.p)
        self.p.defend_emergency(0)
        self.assertIn("requires ALL action points", self.p.message)
        self.p.calculate_ap()
        self.p.defend_emergency(0)
        warning = self.p.pending_attack_warnings[0]
        self.assertIn("Emergency Defense Protocol", warning.defensive_actions_taken)
        self.assertAlmostEqual(warning.defense_multiplier, 0.5)
        self.assertEqual(warning.get_defense_percentage(), 50)
        self.assertEqual(self.p.action_points, 0)
        self.p.calculate_ap()
        self.p.defend_emergency(0)
        self.assertIn("already activated", self.p.message)

    def test_evacuation_costs_one_action_point_and_stacks(self):
        self.p.send_message(self.hostile.name, "Hello!")
        see_launches(self.p)
        ap = self.p.action_points
        self.p.defend_evacuate(0)
        warning = self.p.pending_attack_warnings[0]
        self.assertEqual(self.p.action_points, ap - 1)
        self.assertAlmostEqual(warning.defense_multiplier, 0.7)
        self.p.calculate_ap()
        self.p.defend_emergency(0)
        self.assertAlmostEqual(warning.defense_multiplier, 0.35)
        self.assertEqual(warning.get_defense_percentage(), 65)

    def test_attack_resolves_on_arrival_and_warning_is_removed(self):
        self.p.send_message(self.hostile.name, "Hello!")
        see_launches(self.p)
        warning = self.p.pending_attack_warnings[0]
        self.p.calculate_ap()
        self.p.defend_evacuate(0)
        self.p.public_support = 90
        self.p.funding = 90
        with mock.patch(RANDOM, return_value=0.99):
            while self.p.generation < warning.arrival_gen and not self.p.game_over:
                self.p.advance_generation()
        self.assertFalse(self.p.game_over)
        self.assertNotIn(warning, self.p.pending_attack_warnings)
        self.assertEqual(self.p.stats["attacks_landed"], 1)
        self.assertEqual(self.p.stats["attacks_survived"], 1)
        # DIGITAL (2) vs tech level 1 -> "advanced" attack: 40 support x 0.7 evacuation = 28
        self.assertLess(self.p.public_support, 90 - 20)
        texts = [e.text for e in self.p.drain_events()]
        self.assertTrue(any("ATTACK FROM" in t for t in texts))

    def test_diplomacy_can_turn_back_a_low_deception_trap(self):
        self.hostile.true_strategy = "LBA"
        self.hostile.deception_level = 0.3
        self.p.send_message(self.hostile.name, "Peace!")
        see_launches(self.p)
        self.assertEqual(len(self.p.pending_attack_warnings), 1)
        self.p.calculate_ap()
        with mock.patch(RANDOM, return_value=0.0):
            self.p.defend_diplomacy(0)
        self.assertEqual(len(self.p.pending_attack_warnings), 1)        # the offer has only just left
        self.assertNotIn("Diplomatic Breakthrough", self.p.achievements)
        answer = self.p.generation + self.hostile.get_round_trip_time()
        support = self.p.public_support
        for self.p.generation in range(self.p.generation, answer + 1):
            self.assertEqual(len(self.p.pending_attack_warnings), 1)
            self.p._deliver_peace_answers()
        self.assertEqual(self.p.pending_attack_warnings, [])
        self.assertEqual(self.p.public_support, min(100, support + 30))
        self.assertTrue(any("DIPLOMATIC BREAKTHROUGH" in e.text for e in self.p.drain_events()))
        self.assertEqual(self.p.fermi_evidence["cooperation_evidence"], 1)
        self.assertIn("Diplomatic Breakthrough", self.p.achievements)

    def test_diplomacy_never_works_on_a_pure_aggressor(self):
        self.p.send_message(self.hostile.name, "Peace!")
        see_launches(self.p)
        self.p.calculate_ap()
        with mock.patch(RANDOM, return_value=0.0):
            self.p.defend_diplomacy(0)
        self.assertIn("Diplomatic Contact", self.p.pending_attack_warnings[0].defensive_actions_taken)
        self.p.drain_events()
        self.p.generation += self.hostile.get_round_trip_time()
        self.p._deliver_peace_answers()
        self.p._deliver_peace_answers()                                 # said once
        self.assertEqual(len(self.p.pending_attack_warnings), 1)
        self.assertEqual(["It has not turned" in e.text for e in self.p.drain_events()], [True])

    def _tracked(self, distance, eta):
        self.hostile.distance = distance
        self.hostile.true_strategy, self.hostile.deception_level = "LBA", 0.3
        self.p.pending_attack_warnings = [AttackWarning(self.hostile, self.p.generation + eta, self.p.generation)]
        self.p.calculate_ap()
        with mock.patch(RANDOM, return_value=0.0):
            self.p.defend_diplomacy(0)
        return self.p.pending_attack_warnings[0]

    def test_an_offer_that_could_not_overtake_the_fleet_is_refused_for_free(self):
        before = self._tracked(50.0, 3)                                 # light there and back: 4 generations
        self.assertIsNone(before.peace_offer)
        self.assertEqual(before.defensive_actions_taken, [])
        self.assertEqual(self.p.action_points, self.p.max_action_points)
        self.assertIn("Too late for an offer of peace", self.p.message)

    def test_a_fleet_turned_at_the_last_moment_does_not_strike(self):
        self.assertIsNotNone(self._tracked(50.0, 4).peace_offer)
        with mock.patch(RANDOM, return_value=0.99):
            for _ in range(4):
                self.p.advance_generation()
        self.assertEqual((self.p.pending_attack_warnings, self.p.stats["attacks_landed"]), ([], 0))

    def test_an_offer_on_its_way_survives_a_save(self):
        offer = self._tracked(50.0, 9).peace_offer
        self.assertTrue(offer["accepted"])
        data = json.loads(json.dumps(self.p.to_dict()))
        self.assertEqual(ContactProgram.from_dict(data, offline=True).pending_attack_warnings[0].peace_offer, offer)
        del data["pending_attack_warnings"][0]["peace_offer"]           # a save of an older version
        self.assertIsNone(ContactProgram.from_dict(data, offline=True).pending_attack_warnings[0].peace_offer)

    def test_too_late_to_defend_after_arrival(self):
        warning = AttackWarning(self.hostile, self.p.generation, self.p.generation)
        self.p.pending_attack_warnings.append(warning)
        self.p.defend_evacuate(0)
        self.assertIn("Too late", self.p.message)
        self.p.defend_emergency(5)
        self.assertIn("Invalid warning index", self.p.message)


if __name__ == "__main__":
    unittest.main()
