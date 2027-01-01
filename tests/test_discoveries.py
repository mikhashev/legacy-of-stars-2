"""The register of discoveries (`data/discoveries.json`): what an entry must say, and what it does."""
import json
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src import discoveries, save_manager  # noqa: E402
from src.legacy_of_stars_v3 import ContactProgram  # noqa: E402

ENTRY = "naked_singularity"


def generation_of(year):
    return (year - 1977) // 25 + 1


class RegisterTest(unittest.TestCase):
    def test_every_entry_says_where_when_and_how_sure(self):
        texts = {lang: json.loads((ROOT / "data" / "i18n" / f"{lang}.json").read_text(encoding="utf-8"))
                 for lang in ("en", "ru")}
        for name, entry in discoveries.register().items():
            with self.subTest(entry=name):
                self.assertIn(entry["status"], discoveries.STATUSES)
                self.assertIsInstance(entry["year"], int)
                self.assertTrue(entry["sources"])
                for source in entry["sources"]:
                    self.assertTrue(source["cite"].strip())
                    self.assertTrue(source["url"].startswith("https://"))
                parts = ["title", "claim", "limits", "game"]
                sends = any("probe" in c["effects"] for c in entry.get("question", {}).get("choices", []))
                if sends:
                    parts.append("report")
                for lang, words in texts.items():
                    for part in parts:
                        self.assertTrue(words.get(f"discovery.{name}.{part}", "").strip(), f"{lang} {part}")

    def test_a_question_waits_for_a_technology_that_exists(self):
        technologies = ContactProgram(seed=1, offline=True).technologies
        for name, entry in discoveries.register().items():
            needed = entry.get("question", {}).get("needs_technology")
            self.assertTrue(needed is None or needed in technologies, f"{name}: {needed}")

    def test_nothing_is_known_before_it_is_published(self):
        game = ContactProgram(seed=1, offline=True)
        for generation in range(1, 6):
            game.generation = generation
            shown = {entry["id"] for entry in game.view_state()["discoveries"]}
            year = 1977 + (generation - 1) * 25
            self.assertEqual(shown, {n for n, e in discoveries.register().items() if e["year"] <= year})
        self.assertGreater(len(shown), 1)


class InAGameTest(unittest.TestCase):
    def setUp(self):
        self.game = ContactProgram(seed=1, offline=True)
        self.game.generation = 60
        self.game.technologies["laser_sail_propulsion"].researched = True
        self.event = self.game.philosophical_events.events[ENTRY]
        for event in self.game.philosophical_events.events.values():
            event.has_triggered = event is not self.event

    def ask(self):
        with mock.patch("src.philosophical_events.random.random", return_value=0.0):
            return self.game.philosophical_events.check_and_trigger(self.game)

    def test_the_question_is_asked_once_and_needs_its_technology(self):
        self.game.technologies["laser_sail_propulsion"].researched = False
        self.assertIsNone(self.ask())
        self.game.technologies["laser_sail_propulsion"].researched = True
        self.assertIs(self.ask(), self.event)
        self.assertIsNone(self.ask())

    def test_a_refuted_entry_acts_in_old_games_and_not_in_new_ones(self):
        register = json.loads(json.dumps(discoveries.register()))
        register[ENTRY]["status"] = "refuted"
        saved = save_manager.serialize(self.game)
        with mock.patch.object(discoveries, "register", lambda: register):
            old = save_manager.deserialize(saved)
            self.assertIn(ENTRY, old.discoveries)
            new = ContactProgram(seed=1, offline=True)
            self.assertNotIn(ENTRY, new.discoveries)
            new.generation = 60
            row = next(e for e in new.view_state()["discoveries"] if e["id"] == ENTRY)
            self.assertEqual((row["status"], row["in_force"]), ("refuted", False))
            self.assertFalse(new.philosophical_events.events[ENTRY].trigger_condition(new))

    def test_a_save_from_before_the_register_loads_and_goes_on_without_it(self):
        saved = json.loads(save_manager.serialize(self.game))
        del saved["program"]["discoveries"], saved["program"]["probes"]
        del saved["program"]["philosophical_events"]["events"][ENTRY]
        old = save_manager.deserialize(json.dumps(saved))
        self.assertEqual(old.discoveries, [])
        self.game = old
        self.assertFalse(old.philosophical_events.events[ENTRY].trigger_condition(old))

    def test_a_probe_reports_by_the_proved_date_and_not_a_generation_sooner(self):
        self.game.research_points = 500
        self.game.pending_philosophical_event = self.event
        self.assertTrue(self.game.handle_philosophical_event_choice(1))
        # 60 light-years: 14 generations of flight at 0.175c, 3 for the light to come back.
        due = 60 + 14 + 3
        self.assertEqual(self.game.probes[0]["report_gen"], due)
        row = next(e for e in self.game.view_state()["discoveries"] if e["id"] == ENTRY)
        self.assertEqual(row["probe_report_year"], 1977 + (due - 1) * 25)
        self.game = save_manager.deserialize(save_manager.serialize(self.game))
        self.game.drain_events()
        self.game.generation = due - 1
        self.game._deliver_probe_reports()
        self.assertEqual(self.game.drain_events(), [])
        self.game.generation = due
        self.game._deliver_probe_reports()
        self.assertEqual([str(e.text) for e in self.game.drain_events()], [str(discoveries.report(ENTRY))])
        self.assertEqual(self.game.probes, [])


if __name__ == "__main__":
    unittest.main()
