"""The three worlds: how many neighbours each has, and that a game stays in the one it began in."""
import json
import unittest

from src import worlds
from src.civ_timeline import CivilizationStage
from src.legacy_of_stars_v3 import ContactProgram, StarSystem, load_star_catalog, set_world
from src.web_api import GameSession


def neighbours(world: str, skies: int = 60):
    """Living civilizations of whole catalogues rolled in this world."""
    ContactProgram(seed=7, offline=True, world=world)
    stars = (StarSystem(star["name"], star["distance"], star.get("spectral_type"))
             for _ in range(skies) for star in load_star_catalog())
    return [star for star in stars if star.has_civilization and not star.is_extinct]


class WorldsTest(unittest.TestCase):
    def tearDown(self):
        set_world(worlds.CROWDED)

    def test_each_world_has_the_neighbours_it_names(self):
        for world, low, high in (("crowded", 14, 20), ("ancient", 14, 20), ("rare", 0.9, 2.2)):
            with self.subTest(world):
                self.assertTrue(low < len(neighbours(world)) / 60 < high)

    def test_the_neighbours_of_the_ancient_world_are_far_ahead(self):
        found = neighbours("ancient")
        ahead = sum(star.civilization_stage is CivilizationStage.POST_BIOLOGICAL for star in found)
        self.assertGreater(ahead / len(found), 0.9)

    def test_a_game_keeps_its_world_in_the_view_and_in_a_save(self):
        session = GameSession()
        view = json.loads(session.new_game(seed=3, world="rare"))
        self.assertEqual((view["world"], view["contacts_goal"]), ("rare", 1))
        save = session.save()
        session.new_game(seed=3)
        again = json.loads(session.load(save))
        self.assertEqual(again["world"], "rare")

    def test_a_save_without_a_world_is_a_game_of_the_crowded_one(self):
        session = GameSession()
        session.new_game(seed=3)
        save = json.loads(session.save())
        del save["program"]["world"]
        self.assertEqual(json.loads(session.load(json.dumps(save)))["world"], "crowded")

    def test_the_demo_is_played_in_the_crowded_world(self):
        view = json.loads(GameSession().new_game(scenario="first_300_years", world="rare"))
        self.assertEqual(view["world"], "crowded")

    def test_a_colony_is_no_stranger_where_one_answer_wins(self):
        for world, counted in (("rare", 0), ("crowded", 1)):
            with self.subTest(world):
                program = ContactProgram(seed=3, offline=True, world=world)
                colony = next(iter(program.star_systems.values()))
                colony.has_civilization, colony.is_extinct, colony.is_seeded = True, False, True
                colony.received_messages = ["Greetings from your children."]
                self.assertEqual(len(program.contacted_systems()), counted)


if __name__ == "__main__":
    unittest.main()
