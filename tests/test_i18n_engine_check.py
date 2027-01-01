"""`tools/i18n/check_engine.py` (L3) on payloads built for the purpose: each rule must fire.

The real engine is not judged here. L3 on it is a command of its own
(`python tools/i18n/check_engine.py`), green only on the tree where the engine's keys and the
catalogue have met.
"""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("los_i18n_check_engine", ROOT / "tools" / "i18n" / "check_engine.py")
l3 = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(l3)

UI = 'const strings: Record<string, string> = {\n};\n\nexport default strings;\n'
EN = {
    "dossier.silent": "Silent for {years, plural, one {# year} other {# years}}.",
    "event.reply": "A reply from {system, star}.",
    "bank.aaaaaa": "We heard you at {system, star}.",
    "effect.quiet": "Leakage reduced by {percent}%.",
    "trait.bold": "Bold",
    "attack.fleet": "hostile fleet",
    "stage.digital": "digital",
    "tech.radio.name": "Radio",
    "tech.radio.description": "A radio.",
    "result.sent": "Sent to {system, star}.",
}
RU = {
    "dossier.silent": "Молчит {years, plural, one {# год} few {# года} many {# лет} other {# года}}.",
    "event.reply": "Ответ от звезды {system, star}.",
    "bank.aaaaaa": "Мы услышали вас у звезды {system, star}.",
    "effect.quiet": "Утечка снижена на {percent} %.",
    "trait.bold": "Смелость",
    "attack.fleet": "вражеский флот",
    "stage.digital": "цифровая",
    "tech.radio.name": "Радио",
    "tech.radio.description": "Радио.",
    "result.sent": "Отправлено к звезде {system, star}.",
}
ALLOW = {"fields": [{"path": "state.pending_event.name", "reason": "unreached"},
                    {"path": "result:help.message", "reason": "replaced"}],
         "events_from_data": ["generation_start"]}


def good_state() -> dict:
    return {
        "generation": 3,
        "director": {"name": "Dr. Ada Lovelace", "traits": ["Bold"], "trait_ids": ["bold"]},
        "active_effects": ["Leakage reduced by 30%"],
        "effect_keys": [{"key": "effect.quiet", "params": {"percent": 30}}],
        "pending_event": None,
        "systems": [{
            "name": "Tau Ceti", "spectral_type": "G8V",
            "description": "Silent for 5 years.", "description_key": "dossier.silent",
            "description_params": {"years": 5},
            "responses": ["We heard you at Tau Ceti."],
            "response_refs": [{"template_id": "bank.aaaaaa", "params": {"system": "Tau Ceti"}}],
            "messages_sent": [{"text": f"Hello. {l3.SIGNATURE}", "fate": "replied"}, {"text": "", "fate": "in_flight"}],
        }],
        "threats": [{"source": "Tau Ceti", "attack_type": "fleet", "type_label": "hostile fleet",
                     "enemy_stage": "DIGITAL"}],
        "technologies": {"available": [{"id": "radio", "name": "Radio", "description": "A radio."}],
                         "researched": ["radio"]},
    }


def good_events() -> list:
    return [
        {"kind": "generation_start", "text": "Generation 3 begins", "data": {}},
        {"kind": "response_received", "text": "A reply from Tau Ceti.", "text_key": "event.reply",
         "text_params": {"system": "Tau Ceti"},
         "data": {"system": "Tau Ceti", "text": "We heard you at Tau Ceti.", "template_id": "bank.aaaaaa",
                  "params": {"system": "Tau Ceti"}}},
    ]


def good_result() -> dict:
    return {"ok": True, "message": "Sent to Tau Ceti.", "message_key": "result.sent",
            "message_params": {"system": "Tau Ceti"}, "needs": None, "events": good_events(),
            "state": good_state()}


class EngineCheckTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder = tempfile.TemporaryDirectory()
        root = Path(cls.folder.name)
        (root / "data" / "i18n").mkdir(parents=True)
        (root / "web" / "src" / "i18n").mkdir(parents=True)
        (root / "data" / "i18n" / "en.json").write_text(json.dumps(EN), encoding="utf-8")
        (root / "data" / "i18n" / "ru.json").write_text(json.dumps(RU, ensure_ascii=False), encoding="utf-8")
        for name in ("ui.en.ts", "ui.ru.ts"):
            (root / "web" / "src" / "i18n" / name).write_text(UI, encoding="utf-8")
        cls.catalogue = l3.Catalogue(root)

    @classmethod
    def tearDownClass(cls):
        cls.folder.cleanup()

    def problems(self, *, state=None, events=(), result=None, action="send_message", allow=None):
        checker = l3.Checker(self.catalogue, allow or ALLOW)
        if state is not None:
            checker.view(state)
        for event in events:
            checker.event(event)
        if result is not None:
            checker.result(action, result)
        return checker.report()[0]

    def assertOne(self, problems, fragment):
        self.assertEqual(len(problems), 1, problems)
        self.assertIn(fragment, problems[0])

    def test_a_payload_with_every_reference_passes(self):
        self.assertEqual(self.catalogue.problems, [])
        self.assertEqual(self.problems(state=good_state(), events=good_events(), result=good_result()), [])

    def test_prose_without_its_key_is_found(self):
        state = good_state()
        del state["systems"][0]["description_key"]
        self.assertOne(self.problems(state=state), "state.systems[].description has no description_key")

    def test_a_field_nobody_has_classified_is_prose(self):
        state = good_state()
        state["systems"][0]["rumour"] = "They say it is inhabited."
        self.assertOne(self.problems(state=state), "state.systems[].rumour has no rumour_key")

    def test_a_key_with_no_russian_string_is_found(self):
        state = good_state()
        state["systems"][0]["description_key"] = "dossier.unknown"
        self.assertOne(self.problems(state=state), '"dossier.unknown" has no en or ru string')

    def test_a_parameter_the_string_reads_must_be_carried(self):
        state = good_state()
        state["systems"][0]["description_params"] = {}
        self.assertOne(self.problems(state=state), '"dossier.silent" reads years')

    def test_a_reply_without_its_template_reference_is_found(self):
        state = good_state()
        state["systems"][0]["response_refs"] = []
        self.assertOne(self.problems(state=state), "has no response_refs of the same length")
        events = good_events()
        del events[1]["data"]["template_id"]
        self.assertOne(self.problems(events=events), "event:response_received.data.text has no template_id")

    def test_a_reply_a_model_wrote_may_have_no_template(self):
        state = good_state()
        state["systems"][0]["response_refs"] = [None]
        self.assertOne(self.problems(state=state), "is not a template reference")
        state["systems"][0]["responses"] = [""]
        self.assertEqual(self.problems(state=state), [])

    def test_trait_names_need_ids_and_the_ids_need_strings(self):
        state = good_state()
        state["director"]["trait_ids"] = []
        self.assertOne(self.problems(state=state), "state.director.traits[] has no trait_ids")
        state["director"]["trait_ids"] = ["reckless"]
        problems = self.problems(state=state)
        self.assertTrue(problems and all('"trait.reckless" has no en or ru string' in p for p in problems), problems)

    def test_a_code_shown_through_the_catalogue_needs_its_string(self):
        state = good_state()
        state["threats"][0]["attack_type"] = "swarm"
        problems = self.problems(state=state)
        self.assertTrue(problems and all('"attack.swarm"' in p for p in problems), problems)

    def test_an_event_needs_a_key_unless_the_interface_draws_its_kind(self):
        events = good_events()
        del events[1]["text_key"]
        self.assertOne(self.problems(events=events), "event:response_received.text has no text_key")
        self.assertEqual(self.problems(events=[{"kind": "generation_start", "text": "Generation 3", "data": {}}]), [])

    def test_an_unreached_field_must_stay_empty_and_a_replaced_one_may_speak(self):
        state = good_state()
        state["pending_event"] = {"id": "ai", "name": "The AI Question"}
        self.assertOne(self.problems(state=state), "state.pending_event.name is on the allow-list as unreached")
        help_result = {"ok": True, "message": "LEGACY OF STARS - how to play", "needs": None, "events": [], "state": None}
        self.assertEqual(self.problems(result=help_result, action="help"), [])
        self.assertOne(self.problems(result=help_result, action="summary"), "result:summary.message has no message_key")

    def test_a_letter_is_the_players_or_has_a_reference(self):
        state = good_state()
        state["systems"][0]["messages_sent"][1]["text"] = "Greetings from Earth. We are humanity."
        self.assertOne(self.problems(state=state), "holds text the player did not write")
        # The scripted profiles type one letter of their own; it is a player's text like any other.
        state["systems"][0]["messages_sent"][1]["text"] = l3.SCRIPTED_LETTER
        self.assertEqual(self.problems(state=state), [])
        state["systems"][0]["messages_sent"][1]["text"] = "Greetings from Earth. We are humanity."
        state["systems"][0]["messages_sent"][1]["text_key"] = "result.sent"
        state["systems"][0]["messages_sent"][1]["text_params"] = {"system": "Tau Ceti"}
        self.assertEqual(self.problems(state=state), [])

    def test_a_joined_text_needs_a_reference_for_every_part(self):
        events = good_events()
        events[1]["data"]["template_id"] = "text.join"
        events[1]["data"]["params"] = {"sep": "\n\n", "parts": [
            {"key": "bank.aaaaaa", "params": {"system": "Tau Ceti"}}, "An analysis in English."]}
        self.assertOne(self.problems(events=events), "a part of a joined text has no reference")
        events[1]["data"]["params"]["parts"][1] = {"key": "bank.aaaaaa", "params": {}}
        self.assertOne(self.problems(events=events), '"bank.aaaaaa" reads system')

    def test_a_nested_reference_is_checked_too(self):
        result = good_result()
        result["message_params"] = {"system": {"key": "star.nowhere", "params": {}}}
        self.assertOne(self.problems(result=result), '"star.nowhere" has no en or ru string')

    def test_the_tool_refuses_to_pass_without_a_scenario_or_a_seed(self):
        if l3.has_scenario():
            self.skipTest("this tree has the demo scenario")
        self.assertEqual(l3.main([]), 2)


if __name__ == "__main__":
    unittest.main()
