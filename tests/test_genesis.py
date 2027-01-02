"""
Genesis Project basics (the outcomes are covered in test_mechanics).
"""
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
os.environ.setdefault("LOS_OFFLINE", "1")

from src import textkeys  # noqa: E402
from src.genesis_project import GenesisProject, SeededWorld, ark_arrival_generation  # noqa: E402
from src.legacy_of_stars_v3 import ContactProgram, StarSystem, habitability_weight  # noqa: E402
from tests.light import see_launches  # noqa: E402


class GenesisProjectTest(unittest.TestCase):
    def setUp(self):
        self.program = ContactProgram(seed=71, offline=True)

    def test_locked_by_default(self):
        self.assertFalse(self.program.genesis.unlocked)
        self.assertEqual(self.program.genesis.seeds_this_gen, 0)
        self.assertNotIn("genesis_seed", [a.id for a in self.program.available_actions()])
        system = next(iter(self.program.star_systems.values()))
        success, msg = self.program.genesis.seed_world(self.program, system)
        self.assertFalse(success)
        self.assertIn("not yet researched", msg)
        self.assertEqual(self.program.genesis.get_summary(), "Genesis Project: Locked")

    def test_a_greeting_in_flight_is_saved_with_its_reference_and_never_shown(self):
        words = textkeys.text("event.test.greeting", "We remember the ark.")
        world = SeededWorld("Tau Ceti", 3, 4)
        world.pending_greeting, world.greeting_arrival_gen = words, 50
        loaded = SeededWorld.from_dict(world.to_dict())
        self.assertEqual(loaded.pending_greeting, words)
        self.assertEqual(textkeys.ref(loaded.pending_greeting), textkeys.ref(words))
        self.assertEqual([key for key in loaded.public_dict() if "greeting" in key], [])

    def test_seeding_an_unstudied_system_is_refused_before_the_civilization_check(self):
        """The refusal order is the point: a sterile-or-not answer for an unstudied system
        would be free reconnaissance, so knowledge is checked first, for every target alike."""
        genesis = self.program.genesis
        genesis.unlocked = True
        self.program.research_points, self.program.funding, self.program.action_points = 1000, 80, 2
        for system in self.program.star_systems.values():
            if habitability_weight(system.spectral_type) <= 0 or system.is_wow_source:
                continue
            system.knowledge = 19
            ok, msg = genesis.seed_world(self.program, system)
            self.assertFalse(ok)
            self.assertEqual(msg, "Study the system first: 20% knowledge is needed before launching an ark.")
        self.assertEqual(genesis.seeded_worlds, {})

    def test_genesis_targets_lists_only_studied_systems(self):
        program = self.program
        for system in program.star_systems.values():
            system.knowledge = 0
        self.assertEqual(program.genesis_targets(), [])
        target = next(s for s in program.star_systems.values()
                      if not s.has_civilization and not s.is_seeded and not s.is_wow_source
                      and habitability_weight(s.spectral_type) > 0)
        target.knowledge = 20
        self.assertEqual(program.genesis_targets(), [target.name])

    def test_seeding_checks_resources(self):
        genesis = self.program.genesis
        genesis.unlocked = True
        sterile = next(s for s in self.program.star_systems.values() if not s.has_civilization)
        sterile.knowledge = 20  # studied far enough to know nobody lives there
        self.program.research_points = 10
        self.assertIn("Research Points", genesis.seed_world(self.program, sterile)[1])
        self.program.research_points = 1000
        self.program.funding = 10
        self.assertIn("Funding", genesis.seed_world(self.program, sterile)[1])
        self.program.funding = 60
        self.program.action_points = 0
        self.assertIn("Action Points", genesis.seed_world(self.program, sterile)[1])
        self.program.action_points = 1
        ok, msg = genesis.seed_world(self.program, sterile)
        self.assertTrue(ok, msg)
        arrival = ark_arrival_generation(self.program.generation, sterile.distance)
        self.assertEqual(genesis.seeded_worlds[sterile.name].arrival_gen, arrival)
        self.assertIn(f"Generation {arrival}", msg)
        self.assertIn(sterile.name, genesis.get_summary())
        self.assertIn("In transit", genesis.get_summary())

    def test_seeding_an_evolved_star_is_refused(self):
        genesis = self.program.genesis
        genesis.unlocked = True
        self.program.research_points, self.program.funding, self.program.action_points = 1000, 80, 2
        for spectral_type in ("K0III", "DZ8"):
            system = StarSystem(f"Dead {spectral_type}", 12.0, spectral_type)
            self.program.star_systems[system.name] = system
            ok, msg = genesis.seed_world(self.program, system)
            self.assertFalse(ok)
            self.assertEqual(msg, f"No habitable planet: {spectral_type} star.")
        self.assertEqual(genesis.seeded_worlds, {})

    def test_arrival_generation_uses_the_speed_of_an_ark_that_stops(self):
        # 12 light-years at 0.05c are 240 years, ten generations of flight; 4.2 are 84, four.
        self.assertEqual(ark_arrival_generation(10, 12.0), 20)
        self.assertEqual(ark_arrival_generation(1, 4.2), 5)

    def test_a_hostile_worlds_fleet_keeps_to_a_tenth_of_light_speed(self):
        """4.9 light-years are 49 years at 0.1c, two generations; it used to arrive after one."""
        game = self.program
        name, system = next(iter(game.star_systems.items()))
        system.distance = 4.9
        world = SeededWorld(name, 1)
        with patch("src.genesis_project.random.random", return_value=0.0):
            game.genesis._resolve(world, game)
        sent = game.generation
        see_launches(game)
        fleet = [w for w in game.pending_attack_warnings if w.attack_type == "genesis_fleet"][0]
        self.assertEqual(fleet.arrival_gen - sent - game.warning_time_bonus, 2)

    def test_world_evolution_stages(self):
        genesis = GenesisProject()
        genesis.unlocked = True
        world = SeededWorld("Vega", 10, arrival_gen=14)
        genesis.seeded_worlds["Vega"] = world
        self.program.star_systems["Vega"] = StarSystem("Vega", 37.0)
        # The ark lands in Gen 14, and the light of that is two generations on its way, as is the
        # light of every step after it: founded / self-sustaining / industrial.
        for generation, stage in ((14, 0), (15, 0), (16, 1), (25, 1), (26, 2), (40, 2), (41, 3)):
            self.program.generation = generation
            genesis.advance_generation(self.program)
            self.assertEqual(world.evolution_stage, stage, generation)
        self.assertEqual(world.stage_name, "Industrial")
        events = [e.kind for e in self.program.drain_events()]
        self.assertEqual(events.count("genesis"), 3)

    def test_round_trip(self):
        genesis = GenesisProject()
        genesis.unlocked = True
        genesis.seeded_worlds["Vega"] = SeededWorld("Vega", 12, arrival_gen=16)
        genesis.seeded_worlds["Vega"].evolution_stage = 2
        restored = GenesisProject.from_dict(genesis.to_dict())
        self.assertTrue(restored.unlocked)
        self.assertEqual(restored.seeded_worlds["Vega"].evolution_stage, 2)
        self.assertEqual(restored.seeded_worlds["Vega"].arrival_gen, 16)
        self.assertEqual(restored.to_dict(), genesis.to_dict())

    def test_a_greeting_in_flight_survives_a_round_trip(self):
        genesis = GenesisProject()
        world = genesis.seeded_worlds["Vega"] = SeededWorld("Vega", 12, arrival_gen=16)
        world.evolution_stage, world.resolved, world.outcome = 4, True, "ally"
        world.pending_greeting, world.greeting_arrival_gen = "Hello, parents.", 58
        restored = GenesisProject.from_dict(genesis.to_dict())
        self.assertEqual(restored.seeded_worlds["Vega"].pending_greeting, "Hello, parents.")
        self.assertEqual(restored.seeded_worlds["Vega"].greeting_arrival_gen, 58)
        self.assertEqual(restored.to_dict(), genesis.to_dict())

    def test_old_save_without_a_greeting_has_none_in_flight(self):
        world = SeededWorld.from_dict({"system_name": "Vega", "seed_gen": 12, "arrival_gen": 16,
                                       "evolution_stage": 4, "resolved": True, "outcome": "ally"})
        self.assertIsNone(world.pending_greeting)
        self.assertIsNone(world.greeting_arrival_gen)
        self.assertNotIn("pending_greeting", world.to_dict())

    def test_old_save_without_arrival_defaults_to_the_seed_generation(self):
        world = SeededWorld.from_dict({"system_name": "Vega", "seed_gen": 12, "evolution_stage": 1})
        self.assertEqual(world.arrival_gen, 12)


if __name__ == "__main__":
    unittest.main()
