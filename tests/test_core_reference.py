"""The draws the TypeScript core is held to are the ones this Python makes."""
import gzip
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from scripts import record_parity, star_table, threats_table, timeline_table, words_table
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

    def test_the_game_is_what_python_plays(self):
        with tempfile.TemporaryDirectory() as folder:
            script = record_parity.ROOT / "scripts" / "record_parity.py"
            subprocess.run([sys.executable, str(script), "--only", record_parity.SMALL_GAME, "--out", folder], check=True, capture_output=True)
            kept, played = (gzip.decompress((Path(where) / f"{record_parity.SMALL_GAME}.jsonl.gz").read_bytes()).decode("utf-8").splitlines()
                            for where in (record_parity.SMALL, folder))
        self.assertTrue(kept == played, "run scripts/record_parity.py --small")


if __name__ == "__main__":
    unittest.main()
