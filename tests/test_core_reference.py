"""The draws the TypeScript core is held to are the ones this Python makes."""
import json
import unittest

from scripts import star_table, threats_table, timeline_table, words_table
from tests import core_reference


class CoreReferenceTest(unittest.TestCase):
    def test_the_recording_is_what_python_draws(self):
        recorded = json.loads(core_reference.RECORDING.read_text(encoding="utf-8"))
        self.assertEqual(recorded, json.loads(core_reference.text()))

    def test_the_histories_are_what_python_rolls(self):
        self.assertEqual(timeline_table.SMALL.read_text(encoding="utf-8"), timeline_table.text(timeline_table.FEW),
                         "run scripts/timeline_table.py")

    def test_the_stars_are_what_python_makes(self):
        self.assertEqual(star_table.SMALL.read_text(encoding="utf-8"), star_table.text(star_table.SEEDS), "run scripts/star_table.py")

    def test_the_words_are_what_python_writes(self):
        self.assertEqual(words_table.SMALL.read_text(encoding="utf-8"), words_table.text(words_table.FEW), "run scripts/words_table.py")

    def test_the_threats_are_what_python_sees(self):
        self.assertEqual(threats_table.SMALL.read_text(encoding="utf-8"), threats_table.text(threats_table.FEW), "run scripts/threats_table.py")


if __name__ == "__main__":
    unittest.main()
