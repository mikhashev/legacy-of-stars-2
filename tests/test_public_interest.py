"""Public support follows discoveries: silence costs, enthusiasm fades, talks wear out, promises bind."""
import json
import os
import unittest
from unittest import mock

os.environ.setdefault("LOS_OFFLINE", "1")

from src.legacy_of_stars_v3 import ContactProgram  # noqa: E402
from src.web_api import GameSession  # noqa: E402

CALM = mock.patch("src.legacy_of_stars_v3.random.random", return_value=0.99)


def program(support=50.0):
    p = ContactProgram(seed=1, offline=True)
    p.wow_signal.decided = True
    p.public_support = support
    return p


class PublicInterestTest(unittest.TestCase):
    def setUp(self):
        CALM.start()
        self.addCleanup(CALM.stop)

    def _judge(self, p):
        """The public's own verdict on a generation, without everything else a handover does."""
        p.generation += 1
        return p._process_public_interest()

    def test_each_generation_without_a_discovery_costs_more_up_to_a_ceiling(self):
        p = program()
        self.assertEqual([self._judge(p) for _ in range(5)], [3, 6, 9, 9, 9])
        p._note_news()
        self.assertEqual(self._judge(p), 0)
        self.assertEqual(self._judge(p), 3)

    def test_what_is_announced_is_what_is_lost(self):
        for support in (30, 50, 80, 100):
            p = program(support)
            for _ in range(3):
                shown = p.view_state()["public_interest"]
                self.assertAlmostEqual(self._judge(p), shown["quiet_loss"] + shown["fade_loss"], places=6)
        # And while the rules go out of force: nothing is announced that is not taken.
        p = program(80)
        p.generation = 18
        while p.generation < 42:
            shown = p.view_state()["public_interest"]
            with self.subTest(generation=p.generation):
                self.assertAlmostEqual(self._judge(p), shown["quiet_loss"] + shown["fade_loss"], delta=0.05)

    def test_a_study_is_news_only_when_the_dossier_gains_a_part(self):
        p = program()
        system = next(iter(p.star_systems.values()))
        for before, gain_is_news in ((0, False), (19, True), (25, False), (39, True), (79, True), (90, False)):
            system.knowledge, p.news_this_generation, p.action_points = before, 0, 5
            p.focus_research(system.name)
            self.assertEqual(p.news_this_generation > 0, gain_is_news, before)

    def test_a_study_is_news_whoever_is_or_is_not_there(self):
        for inhabited in (True, False):
            p = program()
            system = next(iter(p.star_systems.values()))
            system.has_civilization, system.knowledge = inhabited, 19
            p.focus_research(system.name)
            self.assertTrue(p.public_interest()["news"], inhabited)

    def test_talks_in_a_row_bring_half_as_much_and_a_pause_restores_them(self):
        p = program(0)
        full = p._outreach_gain()
        gains = []
        for _ in range(5):
            gains.append(p._outreach_gain() / full)
            p.action_points = 1
            p.public_outreach()
        self.assertEqual(gains, [1, 0.5, 0.25, 0.125, 0.125])
        self._judge(p)
        self.assertEqual(p.talks_in_a_row, 5)       # talked in the generation that ended
        self._judge(p)
        self.assertEqual(p.talks_in_a_row, 0)

    def test_a_promise_kept_costs_nothing_and_runs_its_term(self):
        p = program(20)
        terms = p.pledge_terms()
        before = p.public_support
        p.public_outreach(pledge=True)
        self.assertEqual(int(p.public_support - before), terms["support_gain"])
        self.assertIsNone(p.pledge_terms())
        p._note_news()
        self._judge(p)
        p._note_news()
        self.assertEqual(p.public_interest()["pledge"], {"year": terms["year"], "found": 2, "needed": 2})
        self.assertIsNone(p.pledge_terms())
        self.assertLess(self._judge(p), p.PLEDGE_LOSS)
        self.assertIsNotNone(p.pledge_terms())

    def test_a_promise_broken_costs_what_was_said(self):
        p = program(20)
        loss = p.pledge_terms()["loss"]
        p.public_outreach(pledge=True)
        p._note_news()
        p.public_support = 50
        self.assertEqual(self._judge(p), 0)
        p._note_news()
        p.pledge_found = 1
        self.assertEqual(self._judge(p), loss)

    def test_from_generation_thirty_the_integration_crisis_presses_alone(self):
        p = program(100)
        p.generation = 30
        self.assertEqual(p.public_interest()["quiet_loss"], 0)
        self.assertEqual(self._judge(p), 0)

    def test_the_rules_weaken_evenly_and_a_talk_never_jumps(self):
        p = program(100)
        p.talks_in_a_row = 3
        gains, losses = [], []
        for p.generation in range(18, 33):
            gains.append(p._outreach_gain())
            losses.append(p.quiet_loss(3, p.generation))
        self.assertEqual(losses[:3], [9, 9, 9])
        self.assertEqual(losses[-3:], [0, 0, 0])
        self.assertEqual(losses, sorted(losses, reverse=True))
        self.assertEqual(gains, sorted(gains))
        # A tenth of the way each generation: the whole way at once was a talk eight times stronger.
        self.assertLessEqual(max(b - a for a, b in zip(gains, gains[1:])), gains[-1] / 10)

    def test_a_promise_survives_a_save_and_an_undo(self):
        session = GameSession()
        session.new_game(seed=1)
        session.perform("wow_silent")
        before = json.loads(session.state())["public_interest"]
        made = json.loads(session.perform("public_outreach", json.dumps({"pledge": True})))
        self.assertTrue(made["ok"])
        self.assertEqual(made["state"]["public_interest"]["pledge"]["found"], 0)
        again = json.loads(session.perform("public_outreach", json.dumps({"pledge": True})))
        self.assertFalse(again["ok"])
        self.assertEqual(again["state"]["status"]["action_points"], made["state"]["status"]["action_points"])
        other = GameSession()
        other.load(session.save())
        self.assertEqual(json.loads(other.state())["public_interest"], made["state"]["public_interest"])
        undone = json.loads(session.perform("undo"))
        self.assertEqual(undone["state"]["public_interest"], before)


if __name__ == "__main__":
    unittest.main()
