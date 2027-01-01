"""
The text-provider seam and the bank behind it (DEMO_PLAN 5.6, 5.7, 8.8).

- With the bank as provider every text is byte-identical to the recording made before the seam
  (`tools/i18n/recordings/bank.json`, made on the commit before `src/text_provider.py` existed).
- Every bank text carries a `template_id` that resolves in English and in Russian and whose
  parameters are the ones those strings read.
- A `template_id` names nothing the bank files are grouped by.
- The request to a provider never reaches `view_state`.
"""
import importlib.util
import json
import logging
import os
import random
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
os.environ.setdefault("LOS_OFFLINE", "1")

from src import content, textkeys  # noqa: E402
from src.content import TEMPLATES_DIR, ContentBank  # noqa: E402
from src.swan_song_messages import SwanSongCategory  # noqa: E402
from src.text_provider import REPLY, TextRequest  # noqa: E402


def _tool(name: str):
    spec = importlib.util.spec_from_file_location(f"los_i18n_{name}", ROOT / "tools" / "i18n" / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


record_bank = _tool("record_bank")
l1 = _tool("check")

BANKS = ("alien_replies", "swan_songs", "wow_responses", "special_messages")
LANGS = ("en", "ru")


def _table(name: str, lang: str) -> dict:
    return json.loads((TEMPLATES_DIR / f"{name}.{lang}.json").read_text(encoding="utf-8"))


def _all_texts(lang: str) -> dict:
    merged: dict = {}
    for path in sorted(TEMPLATES_DIR.glob(f"*.{lang}.json")):
        merged.update(json.loads(path.read_text(encoding="utf-8")))
    return merged


def _index(name: str) -> dict:
    return json.loads((TEMPLATES_DIR / f"{name}.json").read_text(encoding="utf-8"))


def _ids_and_groups(node, ids: list, groups: set) -> None:
    """Every template id an index file lists, and every name it groups them under."""
    if isinstance(node, list):
        ids.extend(node)
    elif isinstance(node, dict):
        for key, value in node.items():
            if key.startswith("_"):
                continue
            groups.add(key)
            _ids_and_groups(value, ids, groups)


def _references(value):
    """`(key, params)` for a text and for every reference nested in its parameters."""
    reference = textkeys.ref(value) if isinstance(value, str) else value
    if isinstance(reference, list):
        for item in reference:
            yield from _references(item)
        return
    if not isinstance(reference, dict) or "key" not in reference:
        return
    if reference["key"] != textkeys.JOIN_KEY:
        # A join has no string of its own: both sides put its parts together.
        yield reference["key"], reference.get("params") or {}
    for param in (reference.get("params") or {}).values():
        if isinstance(param, (dict, list)):
            yield from _references(param)


class RecordingTest(unittest.TestCase):
    """One run of the recording's games serves every assertion that needs the engine's texts."""

    @classmethod
    def setUpClass(cls):
        logging.disable(logging.CRITICAL)
        cls.results = []
        cls.current = {"sweep": record_bank.sweep(), "games": record_bank.games(cls.results.append)}
        logging.disable(logging.NOTSET)

    def test_english_is_byte_identical_to_the_recording_made_before_the_seam(self):
        self.assertEqual(record_bank.differences(record_bank.load_recording(), self.current), [])

    def test_the_recording_reaches_replies_and_the_draft(self):
        # Guards the test itself: a recording with no reply in it would prove nothing.
        calls = [call["function"] for game in self.current["games"] for call in game["calls"]]
        self.assertGreater(calls.count("alien_reply"), 100)
        self.assertEqual(calls.count("director_message"), 60)
        self.assertEqual(len(self.results), len(calls))

    def test_every_text_the_engine_received_resolves_in_both_languages(self):
        catalogue = {lang: {**json.loads((ROOT / "data" / "i18n" / f"{lang}.json").read_text(encoding="utf-8")),
                            **_all_texts(lang)} for lang in LANGS}
        self.assertTrue(self.results)
        for text in self.results:
            self.assertIsInstance(text, textkeys.Text)
            # A swan song with an analysis under it is two bank texts joined.
            joined = text.key == textkeys.JOIN_KEY
            for key in [part["key"] for part in text.params["parts"]] if joined else [text.key]:
                self.assertRegex(key, r"^bank\.[0-9a-f]{6}$")
            for key, params in _references(text):
                for lang in LANGS:
                    self.assertIn(key, catalogue[lang], f"{key} has no {lang} text")
                    wanted = l1.parse_message(catalogue[lang][key]).params
                    self.assertEqual(wanted - set(params), set(),
                                     f"{key} ({lang}) reads a parameter the reference does not carry")
                    self.assertEqual(set(params) - wanted, set(),
                                     f"{key} carries a parameter its {lang} text does not show")


class TemplateIdTest(unittest.TestCase):
    def setUp(self):
        self.ids, self.groups = [], set()
        for name in BANKS:
            _ids_and_groups(_index(name), self.ids, self.groups)

    def test_every_bank_text_has_an_id_that_resolves_in_both_languages(self):
        self.assertEqual(len(self.ids), 68)
        for lang in LANGS:
            texts = _all_texts(lang)
            for template_id in self.ids:
                self.assertIn(template_id, texts, f"{template_id} has no {lang} text")

    def test_no_table_holds_a_text_no_bank_file_lists(self):
        fallbacks = {content.GENERIC_REPLY_ID, content.GENERIC_SWAN_SONG_ID,
                     content.GENERIC_WOW_REPLY_ID, content.GENERIC_DIRECTOR_DRAFT_ID}
        for lang in LANGS:
            self.assertEqual(set(_all_texts(lang)) - set(self.ids), fallbacks, lang)

    def test_an_id_names_nothing_the_bank_is_grouped_by(self):
        hidden = {group.lower() for group in self.groups}
        hidden |= {category.value for category in SwanSongCategory}
        hidden |= {"lb", "lr", "lba", "la", "lq"}
        self.assertTrue({"lb", "lr", "lba", "biological_pure", "warning", "plea", "mirror_hostile"} <= hidden)
        fallbacks = [content.GENERIC_REPLY_ID, content.GENERIC_SWAN_SONG_ID,
                     content.GENERIC_WOW_REPLY_ID, content.GENERIC_DIRECTOR_DRAFT_ID]
        for template_id in self.ids + fallbacks:
            # Six hex digits after a fixed prefix: no room for a word, and none of these fits.
            self.assertRegex(template_id, r"^bank\.[0-9a-f]{6}$")
            for word in hidden:
                self.assertNotIn(word, template_id.split(".", 1)[1])

    def test_ids_do_not_run_in_the_order_of_their_groups(self):
        # Ids numbered group by group would give the group away by range; these are hashes.
        replies = _index("alien_replies")
        first, last = [], []
        _ids_and_groups(replies["LB"], first, set())
        _ids_and_groups(replies["LBA"], last, set())
        self.assertFalse(max(first) < min(last) or max(last) < min(first))

    def test_the_fallback_texts_in_code_are_the_ones_in_the_table(self):
        english = _table("fallbacks", "en")
        for template_id, constant in ((content.GENERIC_REPLY_ID, content.GENERIC_REPLY),
                                      (content.GENERIC_SWAN_SONG_ID, content.GENERIC_SWAN_SONG),
                                      (content.GENERIC_WOW_REPLY_ID, content.GENERIC_WOW_REPLY),
                                      (content.GENERIC_DIRECTOR_DRAFT_ID, content.GENERIC_DIRECTOR_DRAFT)):
            ctx = {"system": "Vega", "existence_duration": "900 years"}
            self.assertEqual(ContentBank.fill(english[template_id], ctx), ContentBank.fill(constant, ctx))

    def test_a_missing_bank_still_answers_with_a_reference(self):
        logging.disable(logging.CRITICAL)
        try:
            text = ContentBank(templates_dir=Path("no-such-dir")).alien_reply("LB", None, {"system": "Vega"})
        finally:
            logging.disable(logging.NOTSET)
        self.assertEqual(textkeys.template_fields(text),
                         {"template_id": content.GENERIC_REPLY_ID, "params": {"system": "Vega"}})


class ReferenceTest(unittest.TestCase):
    CTX = {"system": "Tau Ceti", "earth_excerpt": "Hello", "tech_tier": 2, "stage": "Digital", "year": 2027,
           "distance": "11.9", "director": "Dr. Ada Lovelace", "traits": "bold, patient",
           "existence_duration": "12 thousand years", "existence_years": 12000, "extinct_years_ago": 900,
           "original_excerpt": "Greetings"}

    def test_a_reference_carries_only_what_its_text_shows(self):
        bank = ContentBank()
        english = _table("alien_replies", "en")
        random.seed(5)
        for strategy in ("LB", "LR", "LBA"):
            for civ_type in ("biological_pure", "digital_ascended", "hybrid_integrated", None):
                for _ in range(8):
                    text = bank.alien_reply(strategy, civ_type, self.CTX)
                    shown = l1.parse_message(english[text.key]).params
                    self.assertEqual(set(text.params), shown)
                    # The civilization's stage is in every request and in no text.
                    self.assertNotIn("stage", text.params)
                    self.assertNotIn(strategy, json.dumps(text.params))

    def test_values_a_language_must_decline_travel_as_parts(self):
        bank = ContentBank()
        random.seed(1)
        seen = {}
        for _ in range(60):
            for text in (bank.swan_song("archive", None, self.CTX), bank.director_message(self.CTX),
                         bank.alien_reply("LB", None, self.CTX)):
                seen.update(text.params)
        # The number the phrase states, from the engine; the phrase itself is never parsed.
        self.assertEqual(seen["existence_duration"], {"key": "bank.duration.years", "params": {"n": 12000}})
        # Not `traits`: in the contract that name is the director's, with `trait_ids` beside it.
        self.assertNotIn("traits", seen)
        self.assertEqual(seen["program_traits"], [{"key": "bank.trait.bold", "params": {}},
                                                  {"key": "bank.trait.patient", "params": {}}])
        self.assertEqual(seen["distance"], 11.9)
        self.assertEqual(seen["system"], "Tau Ceti")
        # "Dr." has a key; nobody in the catalogue is called Ada or Lovelace, so they stay as written.
        self.assertEqual(seen["director"], {"key": textkeys.JOIN_KEY, "params": {
            "parts": [{"key": "person.dr", "params": {}}, "Ada", "Lovelace"], "sep": " "}})

    def test_a_directors_name_travels_token_by_token(self):
        bank = ContentBank()
        random.seed(4)
        text = bank.director_message({"director": "Dr. Charlotte Brown", "traits": "bold", "year": 1977})
        self.assertIn("Dr. Charlotte Brown", text)
        self.assertEqual(text.params["director"]["params"]["parts"],
                         [{"key": "person.dr", "params": {}}, {"key": "person.charlotte", "params": {}},
                          {"key": "person.brown", "params": {}}])
        # A name the catalogue knows nothing of is a plain string, as before.
        other = bank.director_message({"director": "Jerry Ehman", "traits": "bold", "year": 1977})
        self.assertEqual(other.params["director"], "Jerry Ehman")

    def test_a_duration_without_its_number_travels_as_written(self):
        ctx = {key: value for key, value in self.CTX.items() if key != "existence_years"}
        random.seed(1)
        text = ContentBank().swan_song("archive", None, ctx)
        self.assertEqual(text.params["existence_duration"], "12 thousand years")

    def test_the_engine_sends_the_number_its_phrase_states(self):
        from src.swan_song_messages import SwanSong

        for age, phrase, years in ((575.0, "575 years", 575), (9999.9, "9999 years", 9999),
                                   (12345.0, "12 thousand years", 12000)):
            context = SwanSong("Ross 128", "archive", 100, age)._context()
            self.assertEqual((context["existence_duration"], context["existence_years"]), (phrase, years))

    def test_a_swan_song_with_its_analysis_is_a_join_of_two_references(self):
        bank = ContentBank()
        random.seed(2)
        text = bank.swan_song("plea", "failed_transition", self.CTX)
        fields = textkeys.template_fields(text)
        self.assertEqual(fields["template_id"], textkeys.JOIN_KEY)
        self.assertEqual(fields["params"]["sep"], "\n\n")
        self.assertEqual([re.fullmatch(r"bank\.[0-9a-f]{6}", part["key"]) is not None
                          for part in fields["params"]["parts"]], [True, True])
        self.assertIn("\n\n[Analysis", text)

    def test_a_message_nobody_wrote_has_no_reference(self):
        text = ContentBank().special("no_such_message", {"system": "Vega"})
        self.assertEqual(text, "Vega: no such message")
        self.assertEqual(textkeys.template_fields(text), {})

    def test_english_shows_a_glossary_term_as_its_text(self):
        self.assertEqual(ContentBank.fill("one [[astronomical_unit|astronomical unit]] from {system, star}",
                                          {"system": "Vega"}), "one astronomical unit from Vega")


class SpyProvider:
    """A provider that writes nothing itself: it notes each request and lets the bank answer."""

    def __init__(self, bank: ContentBank):
        self.bank = bank
        self.requests = []

    def compose(self, request: TextRequest) -> str:
        self.requests.append(request)
        return self.bank.compose(request)


class SeamTest(unittest.TestCase):
    def test_another_provider_is_asked_instead_of_the_bank(self):
        class Fixed:
            def compose(self, request):
                return f"{request.kind}/{request.intent}/{request.voice}/{request.context['system']}"

        bank = ContentBank(provider=Fixed())
        self.assertEqual(bank.alien_reply("LB", "digital_ascended", {"system": "Vega"}),
                         "reply/LB/digital_ascended/Vega")
        self.assertEqual(bank.swan_song("plea", None, {"system": "Vega"}), "swan_song/plea/None/Vega")
        self.assertEqual(bank.mirror_reply(True, {"system": "Vega"}), "special/mirror_hostile/None/Vega")

    def test_the_request_never_appears_in_view_state(self):
        from scripts.auto_playtest import AutoPlayer

        logging.disable(logging.CRITICAL)
        try:
            # Seed 3 as `talker` is in the recording with replies; the spy must see them asked for.
            player = AutoPlayer(1, "talker", seed=3, max_gen=record_bank.HANDOVERS + 1)
            program = player.program
            spy = SpyProvider(program.content)
            program.content.provider = spy
            events = []
            while not program.game_over and program.generation < player.max_gen:
                player.resolve_pending_event()
                player.make_decisions()
                program.advance_generation()
                events.extend(program.drain_events())
            view = program.view_state()
        finally:
            logging.disable(logging.NOTSET)
        replies = [request for request in spy.requests if request.kind == REPLY]
        self.assertTrue(replies, "the game asked for no reply: pick a seed that does")
        self.assertTrue(any(system.get("responses") for system in view["systems"]))

        shown = json.dumps([view, [[event.kind, event.text, event.data] for event in events]],
                           ensure_ascii=False, default=str)
        # Not the request, and none of the names its hidden parts go by.
        self.assertNotIn("TextRequest", shown)
        for name in ('"intent"', '"voice"', '"request"'):
            self.assertNotIn(name, shown)
        # Not the decision itself either: no strategy code stands anywhere as a value.
        for request in replies:
            self.assertIn(request.intent, ("LB", "LR", "LBA"))
            self.assertNotIn(json.dumps(request.intent), shown)


if __name__ == "__main__":
    unittest.main()
