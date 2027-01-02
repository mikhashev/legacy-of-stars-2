"""
Passive leakage (v1.1): the time-based leakage front, loudness, inverse-square detection
and information attacks that travel at the speed of light.
"""
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
os.environ.setdefault("LOS_OFFLINE", "1")

from src.legacy_of_stars_v3 import CivilizationStage, ContactProgram  # noqa: E402
from src.passive_leakage import BASE_DETECTION, PassiveLeakageSystem  # noqa: E402
from tests.light import see_launches  # noqa: E402

RANDOM = "src.legacy_of_stars_v3.random.random"


class LeakageFrontTest(unittest.TestCase):
    def setUp(self):
        self.leakage = PassiveLeakageSystem()

    def test_front_expands_one_light_year_per_year_from_1935(self):
        self.assertEqual(self.leakage.leakage_front(1977), 42.0)
        self.assertEqual(self.leakage.leakage_front(2027), 92.0)
        self.assertEqual(self.leakage.leakage_front(1900), 0.0)

    def test_broadcast_radius_is_the_front_and_ignores_technology(self):
        self.assertEqual(self.leakage.leakage_front(1977), 42.0)

    def test_loudness_peaks_until_2000_then_falls_to_a_floor(self):
        self.assertEqual(self.leakage.loudness(1990), 1.0)
        self.assertEqual(self.leakage.loudness(2000), 1.0)
        self.assertAlmostEqual(self.leakage.loudness(2037.5), 0.7)
        self.assertAlmostEqual(self.leakage.loudness(2075), 0.4)
        self.assertAlmostEqual(self.leakage.loudness(2100), 0.4)


class DarkForestProtocolTest(unittest.TestCase):
    def _activated(self, support):
        p = ContactProgram(seed=4, offline=True)
        p.public_support = support
        p._apply_tech_special_effect(p.technologies["dark_forest_protocol"])
        return p

    def test_total_silence_costs_fifty_support_but_never_goes_negative(self):
        for before, after in ((80, 30), (50, 0), (30, 0)):
            p = self._activated(before)
            self.assertEqual(p.public_support, after)
            self.assertEqual(p.view_state()["status"]["public_support"], after)
            self.assertEqual(p.leakage_multiplier, 0.0)

    def test_the_multiplier_follows_the_mitigation_technologies(self):
        p = ContactProgram(seed=4, offline=True)
        leakage = PassiveLeakageSystem()
        self.assertEqual(leakage.get_leakage_multiplier(p.technologies), 1.0)
        p.technologies["directional_transmission"].researched = True
        p.technologies["radio_silence_protocol"].researched = True
        self.assertAlmostEqual(leakage.get_leakage_multiplier(p.technologies), 0.35)
        p.technologies["dark_forest_protocol"].researched = True
        self.assertEqual(leakage.get_leakage_multiplier(p.technologies), 0.0)


class DetectionProbabilityTest(unittest.TestCase):
    def setUp(self):
        self.leakage = PassiveLeakageSystem()

    def test_reference_distance_gives_the_base_chance(self):
        p = self.leakage.calculate_detection_probability(10.0, 1990, 1.0)
        self.assertAlmostEqual(p, BASE_DETECTION)
        self.assertAlmostEqual(self.leakage.calculate_detection_probability(10.0, 2100, 0.5),
                               BASE_DETECTION * 0.4 * 0.5)

    def test_inverse_square_falls_off_and_is_capped_nearby(self):
        near = self.leakage.calculate_detection_probability(10.0, 1990, 1.0)
        far = self.leakage.calculate_detection_probability(20.0, 1990, 1.0)
        closer = self.leakage.calculate_detection_probability(5.0, 1990, 1.0)
        self.assertAlmostEqual(far, near / 4)
        self.assertAlmostEqual(closer, near)  # capped at 1.0, nobody hears us louder than full

    def test_silence_means_no_detection(self):
        self.assertEqual(self.leakage.calculate_detection_probability(4.2, 1990, 0.0), 0.0)


class TravelTimeTest(unittest.TestCase):
    def test_travel_time_rounds_up(self):
        leakage = PassiveLeakageSystem()
        # 10 LY at 0.175c is 57.1 years: three generations, not two.
        self.assertEqual(leakage.calculate_travel_time(10.0, "laser_sail"), 3)
        self.assertEqual(leakage.calculate_travel_time(10.0, "fusion"), 4)
        self.assertEqual(leakage.calculate_travel_time(0.5, "laser_sail"), 1)
        with self.assertRaises(ValueError):
            leakage.calculate_travel_time(10.0, "fleet")


def hostile_program(distance: float, seed: int = 4):
    """A silent galaxy with a single hostile listener at a chosen distance."""
    p = ContactProgram(seed=seed, offline=True)
    for system in p.star_systems.values():
        system.timeline = None    # hand-written systems are static: the fields are the truth
        system.has_civilization = False
        system.true_strategy = None
    target = next(iter(p.star_systems.values()))
    target.has_civilization = True
    target.is_extinct = False
    target.true_strategy = "LA"
    target.distance = distance
    target.civilization_stage = CivilizationStage.DIGITAL
    target.deception_level = 0.0
    p.public_support = 100
    p.funding = 100
    p.undiscovered = []  # no new systems to discover mid-test
    return p, target


class DelayedInformationAttackTest(unittest.TestCase):
    def test_information_attack_arrives_one_light_time_later(self):
        p, target = hostile_program(40.0)
        with mock.patch(RANDOM, return_value=0.0), \
                mock.patch.object(p.leakage_system, "determine_attack_type", return_value="information"):
            p.advance_generation()

        detection_gen = p.generation
        # Our leakage already reached them (front check); only their signal's 40 LY remain.
        round_trip = 2
        self.assertTrue(target.has_detected_earth)
        self.assertEqual(p.stats["passive_detections"], 1)
        # Nothing has happened to us yet: a signal cannot be seen coming.
        self.assertEqual(p.stats["info_attacks"], 0)
        self.assertEqual(p.pending_info_attacks, [[target.name, detection_gen + round_trip]])
        self.assertFalse(any(e.kind == "info_attack" for e in p.drain_events()))

        with mock.patch(RANDOM, return_value=0.99):
            while p.pending_info_attacks and p.generation < detection_gen + round_trip:
                p.advance_generation()
                if p.generation < detection_gen + round_trip:
                    self.assertEqual(p.stats["info_attacks"], 0)

        self.assertEqual(p.generation, detection_gen + round_trip)
        self.assertEqual(p.stats["info_attacks"], 1)
        self.assertEqual(p.pending_info_attacks, [])
        self.assertTrue(any(e.kind == "info_attack" for e in p.drain_events()))

    def test_physical_attacks_wait_for_our_leakage_to_reach_them(self):
        p, target = hostile_program(40.0)
        with mock.patch(RANDOM, return_value=0.0), \
                mock.patch.object(p.leakage_system, "determine_attack_type", return_value="laser_sail"):
            p.advance_generation()
        launched = p.generation
        see_launches(p)
        warning = p.pending_attack_warnings[0]
        # Our leakage already reached them; 228.6 years of flight is 10 generations.
        self.assertEqual(warning.arrival_gen, launched + 10)

    def test_pending_attacks_survive_a_save(self):
        p, target = hostile_program(40.0)
        p.pending_info_attacks.append([target.name, p.generation + 4])
        reloaded = ContactProgram.from_dict(p.to_dict(), offline=True)
        self.assertEqual(reloaded.pending_info_attacks, [[target.name, p.generation + 4]])
        self.assertEqual(ContactProgram.from_dict({}, offline=True).pending_info_attacks, [])


class SilenceTravelsTest(unittest.TestCase):
    def setUp(self):
        self.program = ContactProgram(seed=4, offline=True)
        self.program.generation = 7                                                       # 2127

    def _heard(self, distance, generation):
        self.program.generation = generation
        return self.program.leakage_heard_from(distance)

    def test_each_change_reaches_a_listener_in_its_own_year(self):
        p = self.program
        p._apply_tech_special_effect(p.technologies["radio_silence_protocol"])
        p.generation = 8
        p._apply_tech_special_effect(p.technologies["dark_forest_protocol"])
        self.assertEqual([self._heard(40.0, g) for g in range(7, 12)], [1.0, 1.0, 0.5, 0.0, 0.0])
        self.assertEqual([self._heard(50.0, g) for g in range(7, 12)], [1.0, 1.0, 0.5, 0.0, 0.0])
        self.assertEqual([self._heard(50.1, g) for g in range(7, 12)], [1.0, 1.0, 1.0, 0.5, 0.0])

    def test_loudness_is_that_of_the_year_the_radio_left(self):
        leakage = self.program.leakage_system
        self.assertEqual(leakage.calculate_detection_probability(10.0, 2010, 1.0), BASE_DETECTION)
        self.assertLess(leakage.calculate_detection_probability(10.0, 2011, 1.0), BASE_DETECTION)

    def test_the_programme_says_how_far_it_is_heard(self):
        p = self.program
        self.assertNotIn("light-years", " ".join(p.active_effects()))
        p._apply_tech_special_effect(p.technologies["radio_silence_protocol"])
        p.generation = 9
        self.assertIn("The latest change in our leakage is heard out to 50 light-years", p.active_effects())

    def test_the_history_survives_a_save(self):
        p = self.program
        p._apply_tech_special_effect(p.technologies["radio_silence_protocol"])
        loaded = ContactProgram.from_dict(p.to_dict(), offline=True)
        self.assertEqual(loaded.leakage_history, [[1935, 1.0], [2127, 0.5]])
        self.assertEqual(loaded.leakage_heard_from(40.0), 1.0)

    def test_a_save_without_a_history_keeps_its_silence_for_everybody(self):
        p = self.program
        p.leakage_multiplier = 0.5
        data = p.to_dict()
        del data["leakage_history"]
        loaded = ContactProgram.from_dict(data, offline=True)
        self.assertEqual(loaded.leakage_heard_from(80.0), 0.5)
        loaded._apply_tech_special_effect(loaded.technologies["dark_forest_protocol"])
        self.assertEqual(loaded.leakage_heard_from(80.0), 0.5)
        loaded.generation += 4
        self.assertEqual(loaded.leakage_heard_from(80.0), 0.0)


class FrontGatesDetectionTest(unittest.TestCase):
    def test_nobody_without_radio_overhears_it(self):
        for stage, heard in ((CivilizationStage.PRE_RADIO, 0), (CivilizationStage.EARLY_RADIO, 1)):
            p, target = hostile_program(distance=5.0)
            target.civilization_stage = stage
            with mock.patch(RANDOM, return_value=0.0):
                p._process_passive_leakage()
            self.assertEqual(p.stats["passive_detections"], heard, stage)

    def test_a_system_beyond_the_front_is_never_detected(self):
        p, target = hostile_program(100.0)  # front in 1977 is only 42 LY
        with mock.patch(RANDOM, return_value=0.0):
            p.advance_generation()
        self.assertFalse(target.has_detected_earth)
        self.assertEqual(p.stats["passive_detections"], 0)
        self.assertEqual(p.pending_info_attacks, [])


class UnlistedListenersTest(unittest.TestCase):
    """Radio does not ask whether a star is on our list."""
    NAME = "Tau Ceti"

    def _program(self, **more):
        p, target = hostile_program(5.0)
        target.true_strategy = "L"
        p.star_systems.pop(self.NAME, None)
        p.undiscovered = [self.NAME]
        for entry in p._pending_catalog_entries():
            system = p.unlisted_system(entry)
            system.timeline = None
            system.has_civilization = False
        hunter = p.unlisted_system(p._catalog_entry(self.NAME))
        for field, value in {"has_civilization": True, "is_extinct": False, "true_strategy": "LA",
                             "civilization_stage": CivilizationStage.DIGITAL, **more}.items():
            setattr(hunter, field, value)
        return p, hunter

    def _overheard(self, p, answer="information"):
        p.leakage_system.determine_attack_type = lambda *a: answer
        with mock.patch(RANDOM, return_value=0.0):
            p._process_passive_leakage()

    def test_a_star_not_on_our_list_overhears_us(self):
        p, hunter = self._program()
        self._overheard(p)
        self.assertEqual(p.stats["passive_detections"], 1)
        self.assertTrue(hunter.has_detected_earth)
        self.assertNotIn(self.NAME, p.star_systems)      # nothing on Earth can know of it yet
        self._overheard(p)
        self.assertEqual(p.stats["passive_detections"], 1)

    def test_the_star_is_listed_when_what_it_sent_arrives(self):
        for answer, arrive in (("information", "_deliver_pending_info_attacks"), ("laser_sail", "_reveal_launches")):
            p, hunter = self._program()
            self._overheard(p, answer)
            getattr(p, arrive)()
            self.assertNotIn(self.NAME, p.star_systems, answer)
            p.generation += 1                            # 11.9 light-years: the light needs one generation
            getattr(p, arrive)()
            self.assertIs(p.star_systems[self.NAME], hunter)
            self.assertNotIn(self.NAME, p.undiscovered)

    def test_found_before_its_weapon_arrives_it_does_not_strike_twice_even_after_a_load(self):
        for answer in ("information", "laser_sail"):
            p, _ = self._program()
            self._overheard(p, answer)
            again = ContactProgram.from_dict(p.to_dict(), offline=True)
            self.assertTrue(again.add_star_system(again._catalog_entry(self.NAME)).has_detected_earth, answer)

    def test_loaded_on_the_way_what_it_sent_still_tells_that_it_has_found_us(self):
        """An undo is a load too."""
        for answer, arrive in (("information", "_deliver_pending_info_attacks"), ("laser_sail", "_reveal_launches")):
            p, _ = self._program()
            self._overheard(p, answer)
            again = ContactProgram.from_dict(p.to_dict(), offline=True)
            again.generation += 1
            getattr(again, arrive)()
            self.assertTrue(again.star_systems[self.NAME].has_detected_earth, answer)

    def test_who_lives_there_does_not_depend_on_when_the_star_is_found(self):
        p = ContactProgram(seed=4, offline=True)
        now = [p.unlisted_system(entry).to_dict() for entry in p._pending_catalog_entries()]
        for _ in range(3):
            p.advance_generation()
        later = ContactProgram.from_dict(p.to_dict(), offline=True)
        for before in now:
            if before["name"] in later.undiscovered:
                same = later.unlisted_system(later._catalog_entry(before["name"])).to_dict()
                self.assertEqual({**same, "has_detected_earth": False}, before)


if __name__ == "__main__":
    unittest.main()
