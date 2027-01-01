"""`src/textkeys.py`: the English is untouched and the reference travels beside it."""
import copy
import json
import pickle
import unittest

from src import textkeys


class TextTest(unittest.TestCase):
    def test_the_text_is_the_english_string_byte_for_byte(self):
        english = "Sent message to Proxima Centauri"
        value = textkeys.text("log.sent_message", english, system="Proxima Centauri")
        self.assertEqual(value, english)
        self.assertEqual(value.encode("utf-8"), english.encode("utf-8"))
        self.assertEqual(hash(value), hash(english))
        self.assertEqual(json.dumps({"summary": value}), json.dumps({"summary": english}))
        self.assertEqual(f"{value}!", english + "!")
        self.assertEqual(value.key, "log.sent_message")
        self.assertEqual(value.params, {"system": "Proxima Centauri"})

    def test_fields_writes_the_reference_beside_the_english(self):
        value = textkeys.text("dossier.silent", "Silent for 3 years.", years=3)
        self.assertEqual(textkeys.fields("summary", value), {
            "summary": "Silent for 3 years.",
            "summary_key": "dossier.silent",
            "summary_params": {"years": 3},
        })

    def test_a_plain_or_empty_string_gets_no_reference(self):
        self.assertEqual(textkeys.fields("summary", "plain"), {"summary": "plain"})
        self.assertEqual(textkeys.fields("summary", textkeys.text("k", "")), {"summary": ""})
        self.assertEqual(textkeys.fields("summary", None), {"summary": ""})
        self.assertIsNone(textkeys.ref("plain"))

    def test_a_string_operation_drops_the_reference(self):
        value = textkeys.text("k", "English")
        self.assertIsNone(textkeys.ref(value + "!"))
        self.assertIsNone(textkeys.ref(value.strip()))

    def test_join_keeps_the_english_and_every_part(self):
        first = textkeys.text("a", "First line.", n=1)
        joined = textkeys.join([first, "Ada Lovelace", textkeys.text("b", "Last.")])
        self.assertEqual(joined, "First line.\nAda Lovelace\nLast.")
        self.assertEqual(textkeys.ref(joined), {
            "key": textkeys.JOIN_KEY,
            "params": {"parts": [{"key": "a", "params": {"n": 1}}, "Ada Lovelace",
                                 {"key": "b", "params": {}}], "sep": "\n"},
        })
        self.assertEqual(textkeys.join([first, first], sep=" "), "First line. First line.")

    def test_a_text_parameter_becomes_a_nested_reference(self):
        inner = textkeys.text("stage.digital", "digital era")
        outer = textkeys.text("dossier.summary", "digital era, cautious", stage=inner, items=[inner, 2])
        self.assertEqual(outer.params["stage"], {"key": "stage.digital", "params": {}})
        self.assertEqual(outer.params["items"], [{"key": "stage.digital", "params": {}}, 2])
        json.dumps(textkeys.ref(outer))

    def test_a_parameter_that_json_cannot_carry_is_refused(self):
        with self.assertRaises(TypeError):
            textkeys.text("k", "English", value=object())
        with self.assertRaises(TypeError):
            textkeys.text("k", 3)
        with self.assertRaises(ValueError):
            textkeys.text("", "English")

    def test_a_bank_text_is_a_template_id_and_parameters(self):
        reply = textkeys.text("bank.reply.017", "We hear you, Earth.", system="Tau Ceti")
        self.assertEqual(textkeys.template_fields(reply),
                         {"template_id": "bank.reply.017", "params": {"system": "Tau Ceti"}})
        self.assertEqual(textkeys.template_fields("the player's own words"), {})

    def test_copy_pickle_and_restore_keep_the_reference(self):
        value = textkeys.text("k", "English", n=1)
        for clone in (copy.copy(value), copy.deepcopy(value), pickle.loads(pickle.dumps(value))):
            self.assertEqual(clone, "English")
            self.assertEqual(textkeys.ref(clone), {"key": "k", "params": {"n": 1}})
        saved = json.loads(json.dumps({"text": value, "ref": textkeys.ref(value)}))
        self.assertIsNone(textkeys.ref(saved["text"]))
        back = textkeys.restore(saved["text"], saved["ref"])
        self.assertEqual(back, "English")
        self.assertEqual(textkeys.ref(back), {"key": "k", "params": {"n": 1}})
        self.assertEqual(textkeys.restore("English", None), "English")

    def test_recording_lists_the_keys_used_inside_the_block(self):
        textkeys.text("before", "x")
        with textkeys.recording() as seen:
            textkeys.text("one", "x")
            textkeys.text("two", "y")
        textkeys.text("after", "x")
        self.assertEqual(seen, {"one", "two"})


if __name__ == "__main__":
    unittest.main()
