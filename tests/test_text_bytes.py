"""The engine's English, byte for byte, against the recording made before any text had a key.

DEMO_PLAN 5.7: the engine keeps composing its English exactly as it did and emits the key and
parameters beside it. `tests/text_bytes.py` plays seeds 1-20 for 12 generations through the web
facade and hashes every string of every `ViewState`, `GameEvent` and `PerformResult`; fields
added to the contract since the recording are left out, and nothing else is.
"""
import json
import unittest

from tests.text_bytes import ADDED_KEYS, RECORDING, SEEDS, digest, play


class TextBytesTest(unittest.TestCase):
    def test_every_english_string_is_byte_identical_to_the_recording(self):
        recorded = json.loads(RECORDING.read_text(encoding="utf-8"))
        self.assertEqual(sorted(recorded, key=int), [str(seed) for seed in SEEDS])
        for seed in SEEDS:
            with self.subTest(seed=seed):
                expected = recorded[str(seed)]
                played = [[label, digest(payload)] for label, payload in play(seed)]
                differing = [f"payload {index} ({mine[0]}): {mine[1]} != recorded {theirs[0]} {theirs[1]}"
                             for index, (mine, theirs) in enumerate(zip(played, expected)) if mine != theirs]
                self.assertEqual(differing[:3], [],
                                 "English moved; `python tests/text_bytes.py --dump` on both commits shows where")
                self.assertEqual(len(played), len(expected))

    def test_the_hash_sees_one_changed_byte_and_ignores_only_added_fields(self):
        label, payload = next(iter(play(1)))
        self.assertEqual(label, "new_game")
        reference = digest(payload)

        changed = json.loads(json.dumps(payload))
        changed["director"]["name"] += " "
        self.assertNotEqual(digest(changed), reference)

        moved = json.loads(json.dumps(payload))
        moved["systems"][0]["description"], moved["systems"][1]["description"] = "a", "b"
        swapped = json.loads(json.dumps(moved))
        swapped["systems"][0]["description"], swapped["systems"][1]["description"] = "b", "a"
        self.assertNotEqual(digest(moved), digest(swapped))

        added = json.loads(json.dumps(payload))
        added["systems"][0]["description_key"] = "dossier.none"
        added["systems"][0]["description_params"] = {"system": "x"}
        added["director"]["trait_ids"] = ["bold"]
        self.assertEqual(digest(added), reference)
        self.assertIn("trait_ids", ADDED_KEYS)

        unlisted = json.loads(json.dumps(payload))
        unlisted["systems"][0]["note"] = "a new English sentence"
        self.assertNotEqual(digest(unlisted), reference)


if __name__ == "__main__":
    unittest.main()
