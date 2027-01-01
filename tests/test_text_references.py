"""Text references (DEMO_PLAN 5.7): the key and parameters beside every English text.

`tests/test_text_bytes.py` holds the English still. This file is about the reference beside it:
that it exists wherever the demo can show a text, that it is a function of the words (two
texts that read the same never differ in their reference, or the reference would say more
than the words do), and that a bank text keeps its `template_id` through the queue, the
handover, a save and an undo.
"""
import json
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
os.environ.setdefault("LOS_OFFLINE", "1")

from scripts import find_demo_seed  # noqa: E402
from scripts.record_demo_play import Guide  # noqa: E402
from src import demo_scenario, textkeys  # noqa: E402
from src.content import ContentBank  # noqa: E402
from src.web_api import GameSession  # noqa: E402
from tests import text_bytes  # noqa: E402
from tests.test_two_worlds import NAME, World  # noqa: E402

#: English fields that carry `<field>_key` and `<field>_params` beside them.
KEYED_FIELDS = ("description", "summary", "message", "game_over_reason", "cost", "integration_status",
                "year_context", "locked", "reason", "explanation", "text")
#: Fields of that name which are not engine prose: the player's own letter, a reply (a bank
#: text, referenced by `template_id`), the words of the WOW reply.
NOT_PROSE = {("messages_sent", "text"), ("data", "text"), ("data", "message")}
#: Actions whose message is on the allow-list or replaced by interface text.
UNREFERENCED_ACTIONS = {"summary", "help", "compose_director_message"}


def payloads_of_the_demo():
    """(label, payload) of the reference line, the three profiles' worth of random games and
    the recorded seeds: what the checks below read."""
    guide = Guide()
    session = guide.session
    original = session.perform
    seen = []

    def perform(action, params="{}"):
        result = original(action, params)
        seen.append((action, json.loads(result)))
        return result
    session.perform = perform
    guide.play()
    yield from seen
    for seed in (1, 2, 3, 5, 8, 13):
        yield from text_bytes.play(seed)


def walk(value, parent=None, path=()):
    """Every dict in a payload, with the key it sits under."""
    if isinstance(value, dict):
        yield parent, value
        for key, item in value.items():
            yield from walk(item, key, path + (key,))
    elif isinstance(value, list):
        for item in value:
            yield from walk(item, parent, path)


class ReferencesExistTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.payloads = list(payloads_of_the_demo())

    def test_every_composed_text_on_the_demo_paths_has_its_reference(self):
        missing = set()
        for action, payload in self.payloads:
            for parent, node in walk(payload):
                kind = node.get("kind") if isinstance(node.get("data"), dict) else None
                for field in KEYED_FIELDS:
                    value = node.get(field)
                    if not isinstance(value, str) or not value or (parent, field) in NOT_PROSE:
                        continue
                    if field == "text" and kind is None:
                        continue                                  # not an event
                    if field == "message" and parent is None and (
                            action in UNREFERENCED_ACTIONS or not node.get("state") or "undo" not in node):
                        continue
                    if field == "description" and parent in ("available", "needs", "options", "pending_event",
                                                             "choices"):
                        continue                                  # rendered from an id (5.7, row 6)
                    if f"{field}_key" not in node or f"{field}_params" not in node:
                        missing.add((action, parent, kind, field, value[:60]))
        # What is left: the facade's protocol errors, which a player of the built game cannot
        # raise (an unknown action or technology, a malformed parameter).
        self.assertEqual({item for item in missing if "no_such_technology" not in item[4]
                          and "unknown technology" not in item[4]}, set())

    def test_the_parallel_id_lists_are_aligned(self):
        seen = set()
        for _action, payload in self.payloads:
            for _parent, node in walk(payload):
                for words, ids in (("traits", "trait_ids"), ("active_doctrines", "active_doctrine_ids"),
                                   ("achievements", "achievement_ids"), ("actions_taken", "actions_taken_ids"),
                                   ("active_effects", "effect_keys")):
                    if words in node and isinstance(node[words], list):
                        self.assertEqual(len(node[ids]), len(node[words]), (words, node))
                        self.assertNotIn(None, node[ids])
                        seen.add(words)
                if "responses" in node and "response_refs" in node:
                    self.assertEqual(len(node["response_refs"]), len(node["responses"]))
        self.assertLessEqual({"traits", "achievements", "actions_taken", "active_effects"}, seen)

    def test_two_texts_that_read_the_same_have_the_same_reference(self):
        """A reference may say only what the English beside it says (5.7, two worlds)."""
        references = {}
        for _action, payload in self.payloads:
            for _parent, node in walk(payload):
                for field in KEYED_FIELDS:
                    if isinstance(node.get(field), str) and f"{field}_key" in node:
                        reference = json.dumps([node[f"{field}_key"], node[f"{field}_params"]], sort_keys=True)
                        references.setdefault((field, node[field]), set()).add(reference)
        self.assertGreater(len(references), 300)
        ambiguous = {key: found for key, found in references.items() if len(found) > 1}
        self.assertEqual(ambiguous, {})

    def test_a_reference_is_plain_json(self):
        for _action, payload in self.payloads[:200]:
            self.assertEqual(json.loads(json.dumps(payload)), payload)


class SameWordsSameReferenceTest(unittest.TestCase):
    """The places where two hidden states are described in the same words."""

    def test_an_empty_sky_and_a_civilization_not_yet_seen_share_their_references(self):
        empty = World(20.0, None)
        unborn = World(20.0, "LB")
        unborn.system.timeline.origin_year = 2100           # the light we see predates them
        unborn.system.timeline.initial = unborn.system.timeline.initial.__class__(
            **{**unborn.system.timeline.initial.__dict__})
        for world in (empty, unborn):
            world.program._observe_system(world.system)
        year = empty.program.current_year
        first, second = empty.system.describe_civilization(year), unborn.system.describe_civilization(year)
        if first == second:                                   # the engine words them alike
            self.assertEqual(textkeys.ref(first), textkeys.ref(second))
        one, other = empty.system.observation_summary(year), unborn.system.observation_summary(year)
        if one == other:
            self.assertEqual(textkeys.ref(one), textkeys.ref(other))
        self.assertEqual(textkeys.ref(first)["key"], "dossier.no_signs")
        self.assertEqual(textkeys.ref(one)["key"], "dossier.obs.no_signals")

    def test_every_answer_to_a_message_is_worded_and_referenced_alike(self):
        references = set()
        for strategy, options in (("L", {}), ("LB", {"roll": 0.0}), ("LB", {"roll": 0.99}), ("LR", {"roll": 0.0}),
                                  ("LA", {}), ("LBA", {"deception": 0.3}), ("LBA", {"deception": 0.8})):
            world = World(20.0, strategy, **options)
            world.send()
            references.add(json.dumps([str(world.program.message), textkeys.ref(world.program.message)],
                                      sort_keys=True))
        self.assertEqual(len(references), 1)


class _KeyedBank(ContentBank):
    """The bank as WP-L's `content.py` returns it: the same words, carrying a `template_id`."""

    def alien_reply(self, strategy, civ_type, ctx=None):
        return textkeys.text("bank.reply.t01", super().alien_reply(strategy, civ_type, ctx),
                             system=(ctx or {}).get("system"))

    def director_message(self, ctx=None):
        return textkeys.text("bank.director.t01", super().director_message(ctx), **(ctx or {}))


class BankTextTest(unittest.TestCase):
    def session(self):
        session = GameSession(data_dir=ROOT / "data")
        session.new_game(seed=7)
        self.keyed(session)
        return session

    @staticmethod
    def keyed(session):
        session.program.content = _KeyedBank(ROOT / "data" / "templates")
        session.program.swan_song_manager.content = session.program.content

    def answering_star(self, session):
        """Make the first star a friend that answers, as the fixtures do."""
        from scripts.make_web_fixtures import _force_living_civilization
        from src.legacy_of_stars_v3 import CivilizationStage
        system = next(iter(session.program.star_systems.values()))
        _force_living_civilization(system, CivilizationStage.DIGITAL, "LB")
        system.timeline = None
        return system

    def test_a_reply_keeps_its_template_id_from_the_queue_to_the_dossier(self):
        session = self.session()
        system = self.answering_star(session)
        with mock.patch("src.legacy_of_stars_v3.random.random", return_value=0.0):
            session.perform("send_message", json.dumps({"system": system.name, "text": "Hello"}))
        self.assertEqual(len(system.pending_responses), 1)
        queued = system.pending_responses[0][0]
        self.assertEqual(textkeys.ref(queued), {"key": "bank.reply.t01", "params": {"system": system.name}})

        # A save in between: the reference is beside the words, and comes back with them.
        restored = GameSession(data_dir=ROOT / "data")
        restored.load(session.save())
        self.keyed(restored)
        self.assertEqual(textkeys.ref(restored.program.star_systems[system.name].pending_responses[0][0]),
                         textkeys.ref(queued))

        for game in (session, restored):
            result = None
            for _ in range(system.get_round_trip_time()):
                result = json.loads(game.perform("advance_generation"))
            received = [e for e in result["events"] if e["kind"] == "response_received"]
            self.assertEqual(len(received), 1)
            event = received[0]
            self.assertEqual(event["data"]["template_id"], "bank.reply.t01")
            self.assertEqual(event["data"]["params"], {"system": system.name})
            self.assertEqual(event["data"]["text"], str(queued))
            self.assertEqual(event["text_key"], "event.response_received")
            self.assertEqual(event["text_params"]["reply"], {"key": "bank.reply.t01",
                                                            "params": {"system": system.name}})
            dossier = next(s for s in result["state"]["systems"] if s["name"] == system.name)
            self.assertEqual(dossier["responses"], [str(queued)])
            self.assertEqual(dossier["response_refs"], [{"template_id": "bank.reply.t01",
                                                         "params": {"system": system.name}}])
            # ... and through one more save, now as a received reply.
            again = GameSession(data_dir=ROOT / "data")
            view = json.loads(again.load(game.save()))
            self.assertEqual(next(s for s in view["systems"] if s["name"] == system.name)["response_refs"],
                             dossier["response_refs"])

    def test_undo_keeps_the_reference_of_a_queued_reply(self):
        session = self.session()
        system = self.answering_star(session)
        with mock.patch("src.legacy_of_stars_v3.random.random", return_value=0.0):
            session.perform("send_message", json.dumps({"system": system.name, "text": "Hello"}))
        session.perform("public_outreach")
        self.assertTrue(json.loads(session.perform("undo"))["ok"])
        queued = session.program.star_systems[system.name].pending_responses[0][0]
        self.assertEqual(textkeys.ref(queued)["key"], "bank.reply.t01")

    def test_a_reply_without_a_template_leaves_response_refs_out(self):
        session = self.session()
        system = self.answering_star(session)
        system.received_messages.append("words a live model wrote")
        dossier = next(s for s in json.loads(session.state())["systems"] if s["name"] == system.name)
        self.assertEqual(dossier["responses"], ["words a live model wrote"])
        self.assertNotIn("response_refs", dossier)

    def test_the_directors_draft_and_the_standard_reply_are_bank_texts(self):
        session = self.session()
        draft = json.loads(session.perform("compose_director_message"))
        self.assertEqual(draft["data"]["template_id"], "bank.director.t01")
        self.assertEqual(draft["message_key"], "bank.director.t01")
        self.assertEqual(draft["data"]["draft"], draft["message"])

        standard = json.loads(session.perform("wow_reply", json.dumps({"text": ""})))
        self.assertEqual(standard["data"]["template_id"], "wow.standard_reply")
        self.assertEqual(standard["data"]["params"], {})
        self.assertEqual(standard["message_key"], "message.wow.replied")
        self.assertTrue(standard["message_params"]["standard"])

        own = self.session()
        written = json.loads(own.perform("wow_reply", json.dumps({"text": "We are here."})))
        self.assertNotIn("template_id", written["data"])
        self.assertFalse(written["message_params"]["standard"])
        self.assertEqual(written["message_params"]["excerpt"], "We are here.")


class StoredTextTest(unittest.TestCase):
    """Texts a save holds as words come back with their references."""

    def test_the_log_the_observations_and_the_game_over_reason_survive_a_save(self):
        session = GameSession(data_dir=ROOT / "data")
        session.new_game(seed=3)
        session.perform("wow_silent")
        name = json.loads(session.state())["systems"][0]["name"]
        session.perform("focus_research", json.dumps({"system": name}))
        session.program._end_game(
            textkeys.text("gameover.defunded", "The contact program was defunded: public support collapsed."),
            "over")
        before = json.loads(session.state())
        after = json.loads(GameSession(data_dir=ROOT / "data").load(session.save()))
        self.assertEqual(after["generation_log"], before["generation_log"])
        self.assertEqual(after["generation_log"][0]["summary_key"], "log.focus_research")
        self.assertEqual(after["generation_log"][0]["cost_key"], "cost.ap")
        self.assertEqual(after["systems"][0]["observations"], before["systems"][0]["observations"])
        self.assertIn("summary_key", after["systems"][0]["observations"][0])
        self.assertEqual(after["game_over_reason_key"], "gameover.defunded")
        refused = json.loads(session.perform("public_outreach"))
        self.assertEqual(refused["message_key"], "message.game_over")
        self.assertEqual(refused["message_params"]["reason"], {"key": "gameover.defunded", "params": {}})

    def test_undo_names_what_it_undid_by_reference(self):
        session = GameSession(data_dir=ROOT / "data")
        session.new_game(seed=3)
        session.perform("wow_silent")
        session.perform("public_outreach")
        undone = json.loads(session.perform("undo"))
        self.assertEqual(undone["message"], "Undone: Ran a public outreach campaign.")
        self.assertEqual(undone["message_key"], "message.undo.done")
        self.assertEqual(undone["message_params"]["what"], {"key": "log.public_outreach", "params": {}})

    def test_an_observation_from_an_older_save_is_not_recorded_twice(self):
        world = World(20.0, "LB", knowledge=5)        # two studies leave the summary as it was
        program, system = world.program, world.system
        program.action_points = 2
        program.focus_research(NAME)
        self.assertEqual(len(system.observations), 1)
        for field in ("summary_key", "summary_params"):
            del system.observations[0][field]                 # as a save from before references
        program.focus_research(NAME)
        self.assertEqual(len(system.observations), 1)


if __name__ == "__main__":
    unittest.main()
