"""The demo scenario "The First Three Hundred Years" (DEMO_PLAN 3.4, 5.3, 8.3).

What the seed search promises about the committed seed, what the scenario adds to an ordinary
game, and the debug replay of its reference line of play.
"""
import json
import os
import sys
import unittest
import unittest.mock
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
os.environ.setdefault("LOS_OFFLINE", "1")

from scripts import find_demo_seed  # noqa: E402
from scripts.record_demo_play import Guide  # noqa: E402
from src import demo_scenario, save_manager  # noqa: E402
from src.legacy_of_stars_v3 import ContactProgram  # noqa: E402
from src.web_api import GameSession  # noqa: E402
from src.wow_signal_event import WOW_SOURCE_NAME  # noqa: E402

SCENARIO = demo_scenario.SCENARIO_ID
SPEC = demo_scenario.load(SCENARIO, ROOT / "data")
SEED = SPEC["seed"]
LAST = SPEC["last_generation"]
RANDOM_RUNS = 200


def expected_still_in_flight(view):
    """The end card's list, written out a second time from the definition in DEMO_PLAN 3.3/5.3.

    Deliberately not `demo_scenario.still_in_flight`: it reads a `ViewState` with its `demo`
    block removed, so a list that agrees with it can hold nothing the rest of the view lacks.
    """
    assert "demo" not in view
    year_of = lambda generation: view["start_year"] + (generation - 1) * 25  # noqa: E731
    items = set()
    for system in view["systems"]:
        for sent in system["messages_sent"]:
            if sent["arrival_gen"] > view["generation"]:
                items.add((year_of(sent["arrival_gen"]), 0, system["name"]))
            if sent["fate"] == "in_flight":
                items.add((sent["expected_reply_year"], 1, system["name"]))
            # A listed fleet from the same star takes the all-clear's place.
            fleet_listed = any(threat["source"] == system["name"] for threat in view["threats"])
            if sent["all_clear_year"] > view["year"] and sent["fate"] != "nobody" and not fleet_listed:
                items.add((sent["all_clear_year"], 2, system["name"]))
    for threat in view["threats"]:
        items.add((threat["arrival_year"], 3, threat["source"]))
    for world in view["genesis"]["worlds"]:
        if world["arrival_gen"] > view["generation"] and not world["is_destroyed"]:
            items.add((year_of(world["arrival_gen"]), 4, world["system_name"]))
    if (view["wow"]["replied"] and view["wow"]["outcome"] is None and view["generation"] < 73
            and WOW_SOURCE_NAME in [system["name"] for system in view["systems"]]):
        items.add((year_of(73), 5, WOW_SOURCE_NAME))
    kinds = ("message", "reply_window", "all_clear", "fleet", "ark", "wow_reply")
    return [{"kind": kinds[kind], "system": system, "year": year} for year, kind, system in sorted(items)]


class SeedConditionsTest(unittest.TestCase):
    """S0-S4 on the committed seed, with the three scripted profiles and both 1977 answers."""

    @classmethod
    def setUpClass(cls):
        cls.result = find_demo_seed.examine(SEED)
        cls.games = {(game["profile"], game["opening"]): game for game in cls.result["games"]}

    def test_all_six_games_were_played(self):
        self.assertEqual(set(self.games), {(profile, opening) for profile in find_demo_seed.PROFILES
                                           for opening in find_demo_seed.OPENINGS})

    def test_s0_alpha_centauri_is_on_the_list_at_generation_1(self):
        self.assertEqual(self.result["failed"]["S0"], [])
        view = json.loads(GameSession(data_dir=ROOT / "data").new_game(scenario=SCENARIO))
        self.assertEqual(view["generation"], 1)
        self.assertIn("Alpha Centauri", [system["name"] for system in view["systems"]])

    def test_s1_balanced_and_talker_hear_a_first_reply_by_generation_7(self):
        self.assertEqual(self.result["failed"]["S1"], [])
        for (profile, opening), game in self.games.items():
            if profile in ("balanced", "talker"):
                with self.subTest(profile=profile, opening=opening):
                    self.assertIsNotNone(game["first_reply"])
                    self.assertLessEqual(game["first_reply"], 7)

    def test_s2_every_profile_first_sees_a_threat_in_generations_3_to_10(self):
        self.assertEqual(self.result["failed"]["S2"], [])
        for key, game in self.games.items():
            with self.subTest(game=key):
                self.assertIsNotNone(game["first_threat"])
                self.assertTrue(3 <= game["first_threat"] <= 10, game["first_threat"])

    def test_s3_every_profile_reaches_generation_13_alive(self):
        self.assertEqual(self.result["failed"]["S3"], [])
        for key, game in self.games.items():
            with self.subTest(game=key):
                self.assertEqual(game["generation"], LAST + 1)
                self.assertFalse(game["game_over"])

    def test_s4_the_end_card_is_never_empty_and_never_the_1977_reply_alone(self):
        self.assertEqual(self.result["failed"]["S4"], [])
        for key, game in self.games.items():
            with self.subTest(game=key):
                self.assertGreaterEqual(game["beyond_wow"], 1)
                self.assertGreaterEqual(game["still_in_flight"], game["beyond_wow"])
        # The 1977 reply is on the card of every game that sent one, and of no other.
        for (profile, opening), game in self.games.items():
            self.assertEqual(game["still_in_flight"] - game["beyond_wow"], 1 if opening == "reply" else 0)

    def test_the_committed_seed_passes_s0_to_s4(self):
        self.assertTrue(self.result["passes"], self.result["failed"])
        self.assertEqual(self.result["passes_opening"], {"silent": True, "reply": True})

    def test_s4_is_judged_on_the_end_card_not_on_messages_in_flight(self):
        game = dict(self.games[("observer", "silent")])
        self.assertEqual(find_demo_seed.judge([game])["S4"], [])
        # An end card that holds only the 1977 reply does not count...
        self.assertEqual(find_demo_seed.judge([{**game, "still_in_flight": 1, "beyond_wow": 0}])["S4"],
                         ["observer/silent"])
        # ...and a message still in flight is no longer what is asked.
        self.assertEqual(find_demo_seed.judge([{**game, "in_flight": 0}])["S4"], [])


class ScenarioTest(unittest.TestCase):
    def setUp(self):
        self.session = GameSession(data_dir=ROOT / "data")

    def perform(self, action, **params):
        return json.loads(self.session.perform(action, json.dumps(params)))

    def study(self):
        """A quiet turn: every point on the star nearest to the next level of knowledge."""
        for _ in range(self.session.program.action_points):
            systems = self.session.program.star_systems.values()
            star = min((s for s in systems if s.knowledge < 80), key=lambda s: (20 - s.knowledge % 20, s.distance))
            self.perform("focus_research", system=star.name)

    def test_a_programme_that_only_waits_is_closed_before_the_end(self):
        self.session.new_game(scenario=SCENARIO)
        self.perform("wow_silent")
        for _ in range(LAST):
            view = self.perform("advance_generation")["state"]
            if view["game_over"]:
                break
            if view["pending_event"] is not None:
                self.perform("respond_event", choice=0)
        self.assertTrue(view["game_over"])
        self.assertGreaterEqual(view["generation"], 5)      # long enough to read the warnings

    def test_the_scenario_brings_its_own_seed_and_its_block(self):
        view = json.loads(self.session.new_game(scenario=SCENARIO))
        self.assertEqual(self.session.program.seed, SEED)
        self.assertEqual(view["demo"], {"scenario": "first_300_years", "last_generation": 12,
                                        "ended": False, "still_in_flight": []})
        again = json.loads(GameSession(data_dir=ROOT / "data").new_game(scenario=SCENARIO))
        self.assertEqual(view, again)

    def test_an_ordinary_game_has_no_block(self):
        self.assertIsNone(json.loads(self.session.new_game(seed=SEED))["demo"])

    def test_an_unknown_scenario_is_refused(self):
        with self.assertRaises(demo_scenario.ScenarioError):
            self.session.new_game(scenario="the_next_ten_thousand_years")

    def test_the_far_stars_are_on_the_starting_list_and_are_not_discoveries(self):
        view = json.loads(self.session.new_game(scenario=SCENARIO))
        names = [system["name"] for system in view["systems"]]
        self.assertEqual(names[5:], SPEC["starting_stars"])
        self.assertEqual(len(names), 5 + len(SPEC["starting_stars"]))
        distances = {system["name"]: system["distance"] for system in view["systems"]}
        self.assertTrue(any(distances[name] > 25 for name in SPEC["starting_stars"]))
        self.assertEqual(view["stats"]["systems_discovered"], 0)
        self.assertEqual(view["catalog"]["known"] + view["catalog"]["undiscovered"], view["catalog"]["total"])
        for name in SPEC["starting_stars"]:
            self.assertNotIn(name, self.session.program.undiscovered)

    def test_the_demo_ends_when_generation_13_is_reached(self):
        self.session.new_game(scenario=SCENARIO)
        self.perform("wow_silent")
        result = None
        for generation in range(1, LAST + 1):
            self.assertFalse(self.session.program.demo_ended)
            self.assertIn("advance_generation", [a["id"] for a in json.loads(self.session.state())["actions"]])
            self.study()
            result = self.perform("advance_generation")
            if result["state"]["pending_event"] is not None:
                self.perform("respond_event", choice=0)
            self.assertTrue(result["ok"], result["message"])
        view = result["state"]
        self.assertEqual(view["generation"], LAST + 1)
        self.assertEqual(view["year"], 2277)
        self.assertTrue(view["demo"]["ended"])
        self.assertFalse(view["game_over"])
        self.assertEqual(view["actions"], [])

        for action, params in (("advance_generation", {}), ("public_outreach", {}), ("undo", {}),
                               ("send_message", {"system": "Alpha Centauri", "text": ""})):
            refused = self.perform(action, **params)
            self.assertFalse(refused["ok"])
            self.assertIn("the demo has ended", refused["message"])
            self.assertEqual(refused["state"]["generation"], LAST + 1)
        for action in ("summary", "help"):
            self.assertTrue(self.perform(action)["ok"])
        # The engine itself stops too, whoever calls it.
        self.session.program.advance_generation()
        self.assertEqual(self.session.program.generation, LAST + 1)

    def test_a_save_made_at_generation_5_keeps_the_demo_block(self):
        guide = Guide()
        guide.do("wow_reply", text="")
        while guide.state["generation"] < 5:
            guide.play_generation()
        saved = guide.session.save()
        self.assertEqual(json.loads(saved)["program"]["scenario"], {"id": SCENARIO, "last_generation": LAST})
        restored = json.loads(GameSession(data_dir=ROOT / "data").load(saved))
        self.assertEqual(restored["generation"], 5)
        self.assertEqual(restored["demo"], guide.state["demo"])
        self.assertEqual(restored["demo"]["scenario"], SCENARIO)
        self.assertTrue(restored["demo"]["still_in_flight"])

    def test_a_save_without_a_scenario_loads(self):
        ordinary = ContactProgram(seed=7, offline=True)
        text = save_manager.serialize(ordinary)
        self.assertIsNone(json.loads(text)["program"]["scenario"])
        self.assertIsNone(json.loads(self.session.load(text))["demo"])
        older = json.loads(text)
        del older["program"]["scenario"]                      # a save from before scenarios existed
        self.assertIsNone(json.loads(self.session.load(json.dumps(older)))["demo"])

    def test_still_in_flight_is_a_function_of_the_rest_of_the_view(self):
        kinds = set()
        for seed in (SEED, 331, 2639):
            guide = Guide(seed=seed)
            guide.do("wow_reply", text="")
            while guide.state["generation"] <= LAST and not guide.state["game_over"]:
                guide.play_generation()
                view = dict(guide.state)
                block = view.pop("demo")
                self.assertEqual(block["still_in_flight"], expected_still_in_flight(view))
                years = [item["year"] for item in block["still_in_flight"]]
                self.assertEqual(years, sorted(years))
                names = {system["name"] for system in view["systems"]}
                for item in block["still_in_flight"]:
                    self.assertEqual(set(item), {"kind", "system", "year"})
                    self.assertIn(item["kind"], demo_scenario.KINDS)
                    self.assertIn(item["system"], names)
                    self.assertIsInstance(item["year"], int)
                    self.assertGreater(item["year"], view["year"] - 25)
                    kinds.add(item["kind"])
        self.assertLessEqual({"message", "reply_window", "all_clear", "fleet", "wow_reply"}, kinds)

    def test_an_ark_in_transit_is_listed(self):
        self.session.new_game(scenario=SCENARIO)
        program = self.session.program
        program.genesis.unlocked = True
        program.research_points, program.funding = 10_000, 100.0
        target = next(s for s in program.star_systems.values() if not s.has_civilization and s.distance < 20)
        target.knowledge = 20
        program.action_points = 5
        ok, message = program.genesis.seed_world(program, target)
        self.assertTrue(ok, message)
        view = json.loads(self.session.state())
        block = view.pop("demo")
        self.assertIn("ark", [item["kind"] for item in block["still_in_flight"]])
        self.assertEqual(block["still_in_flight"], expected_still_in_flight(view))

    def test_random_legal_actions_always_have_a_way_forward(self):
        """200 games of random legal actions: before generation 13 the game is never stuck
        (advance_generation offered, or an event to answer, or the game over)."""
        reached_the_end = 0
        for run in range(RANDOM_RUNS):
            game = find_demo_seed.random_game(SEED, run)
            self.assertFalse(game["stuck"], f"run {run} was left with no way forward")
            self.assertTrue(game["game_over"] or game["generation"] == LAST + 1, f"run {run}: {game}")
            self.assertEqual(game["ended"], game["generation"] == LAST + 1)
            reached_the_end += game["ended"]
        self.assertGreater(reached_the_end, RANDOM_RUNS // 2)


class ReplayTest(unittest.TestCase):
    def setUp(self):
        self.session = GameSession(data_dir=ROOT / "data")

    def replay(self, generation):
        return json.loads(self.session.perform("demo_replay", json.dumps({"generation": generation})))

    def test_the_stored_line_is_what_the_guide_plays(self):
        self.assertEqual(SPEC["reference_play"], Guide().play())
        self.assertEqual(len(SPEC["reference_play"]["generations"]), LAST)

    def test_every_generation_is_one_call_away_with_or_without_a_game(self):
        for generation in range(1, LAST + 2):
            with self.subTest(generation=generation):
                result = self.replay(generation)
                self.assertTrue(result["ok"], result["message"])
                self.assertEqual(result["events"], [])
                self.assertEqual(result["undo"], {"available": False, "depth": 0})
                view = result["state"]
                self.assertEqual(view["generation"], generation)
                self.assertEqual(view["demo"]["scenario"], SCENARIO)
                self.assertEqual(view["demo"]["ended"], generation == LAST + 1)
                self.assertTrue(view["wow"]["decided"])
                self.assertEqual(view["generation_log"], [])
                self.assertEqual(self.replay(generation)["state"], view)          # deterministic
        self.assertTrue(self.replay(LAST + 1)["state"]["demo"]["still_in_flight"])

    def test_it_replaces_whatever_game_was_in_progress(self):
        self.session.new_game(seed=5)
        self.session.perform("wow_silent")
        self.session.perform("public_outreach")
        view = self.replay(9)["state"]
        self.assertEqual((view["generation"], view["year"]), (9, 2177))
        self.assertEqual(view, json.loads(GameSession(data_dir=ROOT / "data").perform(
            "demo_replay", json.dumps({"generation": 9})))["state"])
        self.assertFalse(json.loads(self.session.perform("undo"))["ok"])

    def test_a_generation_outside_the_demo_is_refused(self):
        for generation in (0, LAST + 2, "nine", None):
            with self.subTest(generation=generation):
                result = self.replay(generation)
                self.assertFalse(result["ok"])
                self.assertIsNone(result["state"])

    def test_a_line_that_no_longer_replays_leaves_the_session_as_it_was(self):
        self.session.new_game(seed=5)
        self.session.perform("wow_silent")
        before = json.loads(self.session.state())
        broken = json.loads(json.dumps(SPEC))
        broken["reference_play"]["generations"][0].insert(
            0, {"action": "send_message", "params": {"system": "Nowhere", "text": ""}})
        with unittest.mock.patch.object(demo_scenario, "load", return_value=broken):
            result = self.replay(3)
        self.assertFalse(result["ok"])
        self.assertIn("no longer replays", result["message"])
        self.assertEqual(result["state"], before)
        self.assertEqual(json.loads(self.session.state()), before)

    def test_a_profile_handed_a_scenario_game_stops_where_the_scenario_does(self):
        from scripts.auto_playtest import AutoPlayer
        program = demo_scenario.new_program(offline=True, data_dir=ROOT / "data")
        program.wow_signal.stay_silent()
        summary = AutoPlayer(1, "balanced", seed=SEED, max_gen=200, program=program).run()
        self.assertEqual(summary["generations"], LAST + 1)

    def test_the_line_shows_what_the_demo_is_built_to_show(self):
        """DEMO_PLAN 3.2: a first reply, a sky change, launch light, a strike, a far letter in flight."""
        guide = Guide()
        guide.play()
        first = {}
        for generation, kind, data in guide.events:
            first.setdefault(kind, generation)
        self.assertLessEqual(first["response_received"], 7)
        self.assertTrue(3 <= first["attack_warning"] <= 10)
        self.assertIn("sky_change", first)
        self.assertIn("attack_resolved", first)
        self.assertIn("system_discovered", first)
        self.assertFalse(guide.state["game_over"])
        kinds = {item["kind"] for item in guide.state["demo"]["still_in_flight"]}
        self.assertLessEqual({"message", "reply_window", "all_clear", "fleet", "wow_reply"}, kinds)


if __name__ == "__main__":
    unittest.main()
