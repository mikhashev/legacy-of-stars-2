"""The draws the TypeScript core is held to are the ones this Python makes."""
import json
import unittest

from scripts import timeline_table
from tests import core_reference


class CoreReferenceTest(unittest.TestCase):
    def test_the_recording_is_what_python_draws(self):
        recorded = json.loads(core_reference.RECORDING.read_text(encoding="utf-8"))
        self.assertEqual(recorded, json.loads(core_reference.text()))

    def test_the_histories_are_what_python_rolls(self):
        self.assertEqual(timeline_table.SMALL.read_text(encoding="utf-8"), timeline_table.text(timeline_table.FEW),
                         "run scripts/timeline_table.py")


if __name__ == "__main__":
    unittest.main()
