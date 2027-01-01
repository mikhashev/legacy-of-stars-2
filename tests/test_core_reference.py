"""The draws the TypeScript core is held to are the ones this Python makes."""
import json
import unittest

from tests import core_reference


class CoreReferenceTest(unittest.TestCase):
    def test_the_recording_is_what_python_draws(self):
        recorded = json.loads(core_reference.RECORDING.read_text(encoding="utf-8"))
        self.assertEqual(recorded, json.loads(core_reference.text()))


if __name__ == "__main__":
    unittest.main()
