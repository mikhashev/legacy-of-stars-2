"""
L3, the engine half of the language contract (DEMO_PLAN 5.7 and section 6).

    python tools/i18n/check_engine.py             the demo scenario: three scripted profiles, each with both
                                                  answers of 1977, and 200 games of random legal actions;
                                                  then the late game, staged: every crisis with every
                                                  answer, the arks, the answer of the Wow! source
    python tools/i18n/check_engine.py --runs 20   fewer random games (while working)
    python tools/i18n/check_engine.py --seed 7    an ordinary game of that seed instead of the scenario

Exit 0 when every rule holds, 1 when one does not, 2 when the check cannot run (a tree without
the demo scenario and no --seed).

Every string in every `view_state`, every event and every action result of those games is
looked at.  Each one must be accounted for by a rule of `RULES` below:

  - a code or a name (an action id, an event kind, a star's name), which is not prose; where the
    front-end shows such a code through the catalogue, the catalogue must have its string;
  - prose with its reference beside it: `<field>_key` and `<field>_params`, or `template_id` and
    `params` for a bank text, or a parallel list of ids or references.  The key must have a
    string in every language, and the reference must carry every parameter those strings read;
  - a letter: the player's own words, shown as written.  The games here sign their letters, so
    a letter field holding anything else is the engine's English and needs a reference;
  - a field of `tools/i18n/allow.json`.  `"unreached"` fields are English no game here can reach,
    and the check fails if one of them was non-empty, without a reference, in any of these games
    (where such a field does carry a reference it is judged like any other prose).  `"replaced"` fields
    are always sent but never shown: the interface has its own text in their place (the
    browser's layout check proves no engine sentence is on screen).  An event's `text` needs no
    key when its kind is listed under `events_from_data`: the interface draws it from `kind`
    and `data`.

A string at a path no rule knows fails the check: a new field is prose until someone says what
it is.
"""
import argparse
import fnmatch
import importlib.util
import json
import logging
import os
import random
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
os.environ.setdefault("LOS_OFFLINE", "1")

_spec = importlib.util.spec_from_file_location("los_i18n_check", Path(__file__).with_name("check.py"))
l1 = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(l1)

LANGS = l1.LANGS
ALLOW = Path(__file__).with_name("allow.json")
PROFILES = ("observer", "balanced", "talker")
OPENINGS = ("silent", "reply")
DEFENSES = ("emergency", "evacuate", "diplomacy")
RANDOM_RUNS = 200
#: What the games here put in every letter they write, so a letter can be told from engine text.
SIGNATURE = "[signed: the L3 player]"
#: The one letter the scripted profiles of scripts/auto_playtest.py write. It is their own text,
#: typed in as a player would type it, and the engine carries it as written.
SCRIPTED_LETTER = "Greetings from Earth. We seek peaceful contact."

# A path names where a string stands:  state.systems[].description   event:crisis.text
# result:send_message.message.  `[]` is any list item, `*` in a pattern any run of characters.
# The first rule that matches decides.
CODE, NAME, REF, TEMPLATE, PARALLEL, BY, LETTER, EVENT_TEXT = (
    "code", "name", "ref", "template", "parallel", "by", "letter", "event_text")

RULES: List[Tuple[str, str, Any]] = [
    # --- references themselves, and what travels inside them
    ("*_key", CODE, None),
    ("*.template_id", CODE, None),
    ("*.key", CODE, None),

    # --- codes: never shown as they are
    ("event:*.kind", CODE, None),
    ("state.actions[].id", CODE, None),
    ("state.actions[].needs[]", CODE, None),
    ("state.generation_log[].action", CODE, None),
    ("state.systems[].messages_sent[].fate", CODE, None),
    ("state.systems[].spectral_type", CODE, None),
    ("state.systems[].status", CODE, None),
    ("state.systems[].mood", CODE, None),
    ("state.technologies.*[].id", CODE, "tech.{v}.name"),
    ("state.technologies.*[].category", CODE, None),
    ("state.technologies.*[].prerequisites[]", CODE, "tech.{v}.name"),
    ("state.technologies.researched[]", CODE, "tech.{v}.name"),
    ("state.threats[].attack_type", CODE, "attack.{v}"),
    ("state.threats[].enemy_stage", CODE, "stage.{lv}"),
    ("state.director.trait_ids[]", CODE, "trait.{v}"),
    ("state.active_doctrine_ids[]", CODE, "doctrine.{v}"),
    ("state.achievement_ids[]", CODE, "achievement.{v}"),
    ("state.threats[].actions_taken_ids[]", CODE, None),
    ("state.pending_event.id", CODE, None),
    ("state.discoveries[].id", CODE, "discovery.{v}.title"),
    ("state.discoveries[].status", CODE, None),
    ("state.demo.scenario", CODE, None),
    ("state.world", CODE, None),
    ("state.demo.still_in_flight[].kind", CODE, None),
    ("state.wow.*", CODE, None),
    ("state.genesis.worlds[].outcome", CODE, None),
    ("event:*.data.attack_type", CODE, None),
    ("event:*.data.change", CODE, None),
    ("event:*.data.event_id", CODE, None),
    ("event:*.data.kind", CODE, None),
    ("event:achievement.data.id", CODE, "achievement.{v}"),
    ("event:*.data.id", CODE, None),
    ("event:*.data.outcome", CODE, None),
    ("event:*.data.cause", CODE, None),
    ("event:*.data.saved_by", CODE, None),
    ("event:*.data.actions_taken_ids[]", CODE, None),
    ("event:*.data.observed_stage", CODE, "stage.{lv}"),
    ("event:*.data.fate", CODE, None),
    ("event:genesis.data.stage", CODE, None),               # the sentence beside it names the stage
    ("event:*.data.stage", CODE, "stage.{lv}"),
    ("event:*.data.tech_id", CODE, "tech.{v}.name"),
    ("event:*.data.severity", CODE, None),
    ("result:*.needs.kind", CODE, None),
    ("result:*.needs.tech_id", CODE, "tech.{v}.name"),
    ("result:*.data.action", CODE, None),

    # --- names: a star or a person, shown through `star.*` or as written
    ("state.systems[].name", NAME, None),
    ("state.threats[].source", NAME, None),
    ("state.genesis.targets[]", NAME, None),
    ("state.genesis.worlds[].system_name", NAME, None),
    ("state.swan_song_targets[]", NAME, None),
    ("state.demo.still_in_flight[].system", NAME, None),
    ("state.director.name", NAME, None),
    ("event:*.data.system", NAME, None),
    ("event:*.data.source", NAME, None),
    ("event:*.data.director", NAME, None),
    ("event:*.data.contacts[]", NAME, None),

    # --- prose with a reference beside it
    ("event:*.data.text", TEMPLATE, None),
    ("event:achievement.data.name", BY, ("id", None)),
    ("event:*.text", EVENT_TEXT, None),
    ("state.systems[].responses[]", PARALLEL, ("response_refs", "template")),
    ("state.active_effects[]", PARALLEL, ("effect_keys", "ref")),
    ("state.director.traits[]", PARALLEL, ("trait_ids", "trait.{v}")),
    ("state.active_doctrines[]", PARALLEL, ("active_doctrine_ids", "doctrine.{v}")),
    ("state.achievements[]", PARALLEL, ("achievement_ids", "achievement.{v}")),
    ("state.threats[].actions_taken[]", PARALLEL, ("actions_taken_ids", None)),
    ("state.actions[].label", BY, ("id", None)),
    ("state.threats[].type_label", BY, ("attack_type", "attack.{v}")),
    ("state.technologies.*[].name", BY, ("id", "tech.{v}.name")),
    ("state.technologies.*[].description", BY, ("id", "tech.{v}.description")),
    ("result:*.needs.name", BY, ("tech_id", "doctrine.{v}.name")),
    ("result:*.needs.description", BY, ("tech_id", "doctrine.{v}.description")),
    ("result:*.needs.options[].name", CODE, None),          # checked with its doctrine, below
    ("result:*.needs.options[].description", CODE, None),
    ("result:compose_director_message.data.draft", TEMPLATE, None),

    # --- letters
    ("state.systems[].messages_sent[].text", LETTER, None),
    ("state.wow_reply_message", LETTER, None),
    ("result:*.data.message", LETTER, None),
    ("result:*.data.message_full", LETTER, None),
    ("result:*.data.excerpt", LETTER, None),
    ("event:*.data.message", LETTER, None),
    ("event:*.data.excerpt", LETTER, None),

    # --- every other string is prose and needs `<field>_key` beside it
    ("*", REF, None),
]


def _match(pattern: str, path: str) -> bool:
    # fnmatch reads `[` as a character class; a path's `[]` is turned into a plain mark first.
    return fnmatch.fnmatchcase(path.replace("[]", "#"), pattern.replace("[]", "#"))


def _has_letter(value: str) -> bool:
    return any(ch.isalpha() for ch in value)


class Catalogue:
    """Every string of every language, parsed once."""

    def __init__(self, root: Path):
        problems = l1.Problems()
        loaded = l1.load_catalogue(root, problems)
        self.problems = list(problems.items)
        self.messages: Dict[str, Dict[str, Any]] = {lang: {} for lang in LANGS}
        for lang in LANGS:
            for key, (text, _where) in loaded.strings[lang].items():
                try:
                    self.messages[lang][key] = l1.parse_message(text)
                except ValueError:
                    self.problems.append(f'"{key}" ({lang}) does not parse')

    def missing(self, key: str) -> List[str]:
        return [lang for lang in LANGS if key not in self.messages[lang]]

    def unfed(self, key: str, params: Dict[str, Any]) -> List[str]:
        """Parameters some language's string reads and the reference does not carry."""
        wanted = set()
        for lang in LANGS:
            message = self.messages[lang].get(key)
            if message is not None:
                wanted |= message.params
        return sorted(wanted - set(params))


class Checker:
    def __init__(self, catalogue: Catalogue, allow: Dict[str, Any]):
        self.catalogue = catalogue
        self.allowed = [(entry["path"], entry.get("reason", "unreached")) for entry in allow.get("fields", [])]
        #: Event kinds the interface draws from `kind` and `data` with strings of its own.
        self.events_from_data = set(allow.get("events_from_data", []))
        self.failures: Dict[str, List[str]] = defaultdict(list)     # what is wrong -> examples
        self.counts: Counter = Counter()
        self.replaced: Counter = Counter()
        self.unused_allow = {path for path, _reason in self.allowed}

    # ------------------------------------------------------------------ what went wrong
    def fail(self, what: str, example: str = "") -> None:
        examples = self.failures[what]
        example = " ".join(example.split())            # one line, whatever the text held
        if example and example not in examples and len(examples) < 3:
            examples.append(example)
        self.counts["failures"] += 1

    # ------------------------------------------------------------------ references
    def reference(self, where: str, key: Any, params: Any) -> None:
        """A key with its parameters: the string exists everywhere and nothing it reads is missing."""
        self.counts["references"] += 1
        if not isinstance(key, str) or not key:
            self.fail(f"{where}: a reference without a key")
            return
        params = params if isinstance(params, dict) else {}
        if key == "text.join":
            for part in params.get("parts") or []:
                if isinstance(part, dict) and "key" in part:
                    self.reference(where, part["key"], part.get("params"))
                elif isinstance(part, str) and _has_letter(part) and SIGNATURE not in part:
                    self.fail(f"{where}: a part of a joined text has no reference", part[:70])
            return
        missing = self.catalogue.missing(key)
        if missing:
            self.fail(f'"{key}" has no {" or ".join(missing)} string', where)
            return
        unfed = self.catalogue.unfed(key, params)
        if unfed:
            self.fail(f'"{key}" reads {", ".join(unfed)} and the reference does not carry it', where)
        for value in params.values():
            self._nested(where, value)

    def _nested(self, where: str, value: Any) -> None:
        if isinstance(value, dict) and "key" in value:
            self.reference(where, value["key"], value.get("params"))
        elif isinstance(value, list):
            for item in value:
                self._nested(where, item)

    def code(self, where: str, template: Optional[str], value: str) -> None:
        if template is None or not value:
            return
        key = template.format(v=value, lv=value.lower())
        missing = self.catalogue.missing(key)
        if missing:
            self.fail(f'"{key}" has no {" or ".join(missing)} string', f"{where} = {value!r}")

    @staticmethod
    def _has_reference(path: str, holder: Any, name: Any) -> bool:
        if not isinstance(holder, dict):
            return False
        if path.startswith("event:") and path.count(".") == 1 and name == "text":
            return isinstance(holder.get("text_key"), str)
        return isinstance(holder.get(f"{name}_key"), str) or isinstance(holder.get("template_id"), str)

    # ------------------------------------------------------------------ one string
    def string(self, path: str, value: str, holder: Any, name: Any, parent: Any) -> None:
        """`holder[name]` is the string; `parent` is the object the holder (if a list) hangs on."""
        self.counts["strings"] += 1
        for pattern, reason in self.allowed:
            if _match(pattern, path):
                self.unused_allow.discard(pattern)
                if reason == "replaced":
                    self.replaced[pattern] += 1
                    return
                if self._has_reference(path, holder, name):
                    break                         # the reachable cases of this field carry a key: judge it as any prose
                if value:
                    self.fail(f"{pattern} is on the allow-list as unreached and was not empty", value[:70])
                return
        kind, arg = next((kind, arg) for pattern, kind, arg in RULES if _match(pattern, path))
        if kind == EVENT_TEXT and path.count(".") != 1:
            kind = REF                              # a `text` deeper inside an event's data is a field like any other
        if kind == CODE:
            self.code(path, arg, value)
        elif kind == NAME or not value:
            return
        elif kind == REF:
            field = str(name)
            if isinstance(holder, dict) and isinstance(holder.get(f"{field}_key"), str):
                self.reference(path, holder[f"{field}_key"], holder.get(f"{field}_params"))
            elif _has_letter(value):
                self.fail(f"{path} has no {field}_key beside it", value[:70])
        elif kind == TEMPLATE:
            if isinstance(holder, dict) and isinstance(holder.get("template_id"), str):
                self.reference(path, holder["template_id"], holder.get("params"))
            else:
                self.fail(f"{path} has no template_id beside it", value[:70])
        elif kind == PARALLEL:
            other_name, how = arg
            other = parent.get(other_name) if isinstance(parent, dict) else None
            if not isinstance(other, list) or len(other) != len(holder):
                self.fail(f"{path} has no {other_name} of the same length beside it", value[:70])
                return
            twin = other[name]
            if how == "template":
                if isinstance(twin, dict) and isinstance(twin.get("template_id"), str):
                    self.reference(path, twin["template_id"], twin.get("params"))
                elif twin is not None or _has_letter(value):
                    # `null` is right for a text a model wrote: it has no template.
                    self.fail(f"{path}: its entry in {other_name} is not a template reference", value[:70])
            elif how == "ref":
                if isinstance(twin, dict) and isinstance(twin.get("key"), str):
                    self.reference(path, twin["key"], twin.get("params"))
                else:
                    self.fail(f"{path}: its entry in {other_name} is not a reference", value[:70])
            elif not isinstance(twin, str) or not twin:
                self.fail(f"{path}: its entry in {other_name} is not an id", value[:70])
            else:
                self.code(path, how, twin)
        elif kind == BY:
            id_field, template = arg
            ident = holder.get(id_field) if isinstance(holder, dict) else None
            if not isinstance(ident, (str, int)) or ident == "":
                self.fail(f"{path} has no {id_field} to be shown by", value[:70])
            else:
                self.code(path, template, str(ident))
        elif kind == LETTER:
            if SIGNATURE in value or value == SCRIPTED_LETTER:
                return
            if isinstance(holder, dict) and isinstance(holder.get("template_id"), str):
                self.reference(path, holder["template_id"], holder.get("params"))
            elif isinstance(holder, dict) and isinstance(holder.get(f"{name}_key"), str):
                self.reference(path, holder[f"{name}_key"], holder.get(f"{name}_params"))
            elif _has_letter(value):
                self.fail(f"{path} holds text the player did not write and has no reference", value[:70])
        elif kind == EVENT_TEXT:
            if isinstance(holder.get("text_key"), str):
                self.reference(path, holder["text_key"], holder.get("text_params"))
            elif _has_letter(value) and holder.get("kind") not in self.events_from_data:
                self.fail(f"{path} has no text_key, and allow.json does not list its kind among the "
                          f"events the interface draws from kind and data", value[:70])

    # ------------------------------------------------------------------ walking
    def walk(self, node: Any, path: str, holder: Any = None, name: Any = None, parent: Any = None) -> None:
        if isinstance(node, dict):
            for key, value in node.items():
                # A reference's own parameters are data for `t()`: names, numbers, the player's words.
                if key == "params" or key.endswith("_params") or key in ("response_refs", "effect_keys"):
                    continue
                self.walk(value, f"{path}.{key}", node, key, holder)
        elif isinstance(node, list):
            for index, value in enumerate(node):
                self.walk(value, f"{path}[]", node, index, holder)
        elif isinstance(node, str):
            self.string(path, node, holder, name, parent)

    def view(self, state: Optional[Dict[str, Any]]) -> None:
        if state is None:
            return
        self.counts["views"] += 1
        self.walk(state, "state")

    def event(self, event: Dict[str, Any]) -> None:
        self.counts["events"] += 1
        self.walk(event, f"event:{event.get('kind', '?')}")

    def result(self, action: str, result: Dict[str, Any]) -> None:
        self.counts["results"] += 1
        rest = {key: value for key, value in result.items() if key not in ("state", "events")}
        self.walk(rest, f"result:{action}")
        needs = result.get("needs")
        if isinstance(needs, dict) and needs.get("kind") == "doctrine":
            for index, _option in enumerate(needs.get("options") or []):
                for part in ("name", "description"):
                    self.code(f"result:{action}.needs.options[].{part}",
                              "doctrine.{v}.option." + str(index) + "." + part, str(needs.get("tech_id")))
        for event in result.get("events") or []:
            self.event(event)
        self.view(result.get("state"))

    # ------------------------------------------------------------------ the verdict
    def report(self) -> Tuple[List[str], str]:
        lines = [f"{what}" + (f"   e.g. {'; '.join(examples)}" if examples else "")
                 for what, examples in sorted(self.failures.items())]
        lines += [f"catalogue: {problem}" for problem in self.catalogue.problems]
        summary = (f"{self.counts['views']} view states, {self.counts['events']} events, "
                   f"{self.counts['results']} action results; {self.counts['strings']} strings, "
                   f"{self.counts['references']} references; allow-list: {len(self.allowed)} fields, "
                   f"{sum(self.replaced.values())} uses of replaced ones, "
                   f"{len(self.unused_allow)} never met")
        return lines, summary


# ---------------------------------------------------------------------------- the games
def _serialize(event: Any) -> Dict[str, Any]:
    from src.web_api import _serialize_event

    return _serialize_event(event)


def play_profile(checker: Checker, profile: str, opening: str, seed: Optional[int]) -> None:
    """A scripted game, watched at every handover (the engine's own view and events)."""
    from scripts.auto_playtest import AutoPlayer

    if seed is None:
        from src import demo_scenario

        program = demo_scenario.new_program(offline=True, data_dir=ROOT / "data")
        end = program.scenario_last_generation + 1
        player = AutoPlayer(1, profile, seed=None, max_gen=end, program=program)
    else:
        end = 13
        player = AutoPlayer(1, profile, seed=seed, max_gen=end)
        program = player.program
    for event in program.drain_events():
        checker.event(_serialize(event))
    if opening == "reply":
        program.wow_signal.reply(f"Hello. {SIGNATURE}")
    else:
        program.wow_signal.stay_silent()
    checker.view(program.view_state())
    while not program.game_over and program.generation < end:
        player.resolve_pending_event()
        player.make_decisions()
        program.advance_generation()
        for event in program.drain_events():
            checker.event(_serialize(event))
        checker.view(program.view_state())


def play_random(checker: Checker, run: int, seed: Optional[int]) -> None:
    """A game of random legal actions through the web facade: every result is looked at."""
    from src.web_api import GameSession

    rng = random.Random(f"l3:{seed}:{run}")
    session = GameSession(data_dir=ROOT / "data")
    if seed is None:
        state = json.loads(session.new_game(scenario="first_300_years"))
        end = state["demo"]["last_generation"] + 1
    else:
        state = json.loads(session.new_game(seed=seed))
        end = 13
    checker.view(state)

    def do(action: str, **params: Any) -> Dict[str, Any]:
        nonlocal state
        result = json.loads(session.perform(action, json.dumps(params)))
        checker.result(action, result)
        if result.get("state") is not None:
            state = result["state"]
        return result

    def letter() -> str:
        return rng.choice(("", f"We are here. {SIGNATURE}"))

    if rng.random() < 0.5:
        do("compose_director_message")
    if rng.random() < 0.2:
        do("help")                                # sent whatever the interface shows in its place
    do("wow_reply", text=letter()) if rng.random() < 0.5 else do("wow_silent")
    while state["generation"] < end and not state["game_over"]:
        offered = {spec["id"] for spec in state["actions"]}
        if state["pending_event"] is not None:
            do("respond_event", choice=rng.randrange(len(state["pending_event"]["choices"])))
            continue
        if "advance_generation" not in offered:
            break
        names = [system["name"] for system in state["systems"]]
        for _ in range(rng.randrange(0, 7)):
            choice = rng.choice(sorted(offered - {"advance_generation", "respond_event"}))
            if choice == "send_message":
                do(choice, system=rng.choice(names), text=letter())
            elif choice in ("focus_research", "listen_swan_song", "genesis_seed"):
                pool = {"listen_swan_song": state["swan_song_targets"],
                        "genesis_seed": state["genesis"]["targets"]}.get(choice) or names
                do(choice, system=rng.choice(pool))
            elif choice == "research_tech":
                available = state["technologies"]["available"]
                if available:
                    tech = rng.choice(available)
                    result = do(choice, tech=tech["id"])
                    if result["needs"]:
                        do("choose_doctrine", tech=tech["id"],
                           choice=rng.randrange(len(result["needs"]["options"])))
            elif choice == "defend":
                if state["threats"]:
                    do(choice, threat=rng.randrange(len(state["threats"])), defense=rng.choice(DEFENSES))
            elif choice not in ("undo", "demo_replay"):
                do(choice)
            if state["game_over"] or state["pending_event"] is not None:
                break
            offered = {spec["id"] for spec in state["actions"]}
        if state["pending_event"] is None and not state["game_over"]:
            # A refused action is a result with a message too.
            if rng.random() < 0.2:
                do("send_message", system="No Such Star", text="")
            do("advance_generation")
    do("summary")


def play_late(checker: Checker) -> None:
    """What lies past the demo's last generation, staged on fresh games.

    Chance and centuries are skipped, never the code that writes: each scene puts the game into
    the state in which the engine itself composes the text, and looks at all of it.
    """
    from unittest import mock

    from src import discoveries
    from src.civ_timeline import CivilizationStage
    from src.web_api import GameSession

    dice = "src.legacy_of_stars_v3.random.random"       # the one `random` module, as every caller sees it

    def fresh(reply: Optional[str] = None) -> Any:
        session = GameSession(data_dir=ROOT / "data")
        session.new_game(seed=71)
        session.perform("wow_silent" if reply is None else "wow_reply", json.dumps({"text": reply or ""}))
        return session

    def do(session: Any, action: str, **params: Any) -> None:
        checker.result(action, json.loads(session.perform(action, json.dumps(params))))

    def watch(session: Any) -> None:
        for event in session.program.drain_events():
            checker.event(_serialize(event))
        # Through a save too: a text that is kept has to come back with its reference.
        for game in (session.save(), None):
            checker.view(json.loads(session.load(game) if game else session.state()))

    # Every crisis with every answer; the mirror civilization as a friend and as an enemy.
    session = fresh()
    do(session, "respond_event", choice=0)
    for event_id, event in session.program.philosophical_events.events.items():
        for choice in range(len(event.choices)):
            for roll in (0.0, 0.99):
                session = fresh()
                program = session.program
                for other in program.philosophical_events.events.values():
                    other.has_triggered = other.id != event_id
                crisis = program.philosophical_events.events[event_id]
                crisis.trigger_condition = None
                crisis.chance = 1.0
                program.generation = crisis.trigger_gen_range[0]
                with mock.patch.object(program, "self_destruct_risk", 0.0), mock.patch(dice, return_value=0.05):
                    pending = program.philosophical_events.check_and_trigger(program)
                    crisis.has_triggered = False
                    program.advance_generation() if pending else None
                if program.pending_philosophical_event is None:
                    checker.fail(f"the crisis {event_id} could not be staged")
                    continue
                watch(session)
                with mock.patch(dice, return_value=roll):
                    do(session, "respond_event", choice=choice)
                watch(session)

    # A probe sent to what an entry of the register describes: under way, and its report.
    for name in discoveries.questions():
        session = fresh()
        program = session.program
        program.probes.append({"discovery": name, "distance_ly": 60, "report_gen": program.generation + 1})
        watch(session)
        do(session, "advance_generation")
        watch(session)

    # The arks: every refusal, a launch, every stage of a colony, and both of its choices.
    for roll in (0.0, 0.99):
        session = fresh(reply=f"We are here. {SIGNATURE}")
        program = session.program
        star = next(s for s in program.star_systems.values() if s.spectral_type.startswith(("G", "K", "M")))
        star._clear_civilization()
        do(session, "genesis_seed", system=star.name)                          # locked
        program.genesis.unlocked = True
        watch(session)
        program = session.program                                              # loaded anew by watch()
        star = program.star_systems[star.name]
        do(session, "genesis_seed", system="No Such Star")
        do(session, "genesis_seed", system=program.wow_signal.wow_source_system.name)
        star.knowledge, spectral_type = 0, star.spectral_type
        star.spectral_type = "B8V"
        do(session, "genesis_seed", system=star.name)                          # no planet
        star.spectral_type = spectral_type
        do(session, "genesis_seed", system=star.name)                          # not studied
        star.knowledge = 50
        home = next(s for s in program.star_systems.values()
                    if s.has_civilization and s.spectral_type.startswith(("G", "K", "M")))
        home.knowledge = 50
        do(session, "genesis_seed", system=home.name)                          # inhabited
        for points, funding, actions in ((0, 80, 2), (1000, 0, 2), (1000, 80, 0), (1000, 80, 2), (1000, 80, 2)):
            program.research_points, program.funding, program.action_points = points, funding, actions
            do(session, "genesis_seed", system=star.name)                      # too poor, launched, one a turn
        program.genesis.seeds_this_gen = 0
        do(session, "genesis_seed", system=star.name)                          # already seeded
        watch(session)
        world = session.program.genesis.seeded_worlds[star.name]
        last = world.arrival_gen + 42
        while session.program.generation < last:
            session.program.generation += 1
            with mock.patch(dice, return_value=roll):
                session.program.genesis.advance_generation(session.program)
            watch(session)
        outcome = session.program.genesis.seeded_worlds[star.name].outcome
        if outcome != ("hostile" if roll < 0.5 else "ally"):
            checker.fail("the colony of an ark never chose a side", str(outcome))

    # What the Wow! source answers, to our standard letter and to the player's own.
    for letter in ("", f"We are here. {SIGNATURE}"):
        for strategy, outcome in ((None, "silence"), ("LB", "friendly"), ("LA", "hostile")):
            session = fresh(reply=letter)
            session.load(session.save())
            program = session.program
            source = program.wow_signal.wow_source_system
            source._clear_civilization()
            if strategy is not None:
                source.has_civilization, source.timeline, source.is_extinct = True, None, False
                source.true_strategy = strategy
                source.civilization_stage = CivilizationStage.DIGITAL
                source.civilization_type = "biological_pure"
            program.generation = program.wow_signal.wow_response_gen
            program.wow_signal.resolve_response()
            if program.wow_signal.outcome != outcome:
                checker.fail(f"the Wow! source could not be staged as {outcome}", str(program.wow_signal.outcome))
            watch(session)


def has_scenario() -> bool:
    return (ROOT / "src" / "demo_scenario.py").exists()


def check(seed: Optional[int], runs: int, catalogue: Optional[Catalogue] = None) -> Tuple[List[str], str]:
    logging.disable(logging.CRITICAL)             # the engine narrates every game it plays
    allow = json.loads(ALLOW.read_text(encoding="utf-8"))
    checker = Checker(catalogue or Catalogue(ROOT), allow)
    for opening in OPENINGS:
        for profile in PROFILES:
            play_profile(checker, profile, opening, seed)
    for run in range(runs):
        play_random(checker, run, seed)
    play_late(checker)
    logging.disable(logging.NOTSET)
    return checker.report()


def main(argv: Optional[Iterable[str]] = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="backslashreplace")
    parser = argparse.ArgumentParser(description="L3: every engine text has its reference.")
    parser.add_argument("--seed", type=int, default=None,
                        help="check an ordinary game of this seed instead of the demo scenario")
    parser.add_argument("--runs", type=int, default=RANDOM_RUNS, help="games of random legal actions")
    args = parser.parse_args(list(argv) if argv is not None else None)
    if args.seed is None and not has_scenario():
        print("L3 CANNOT RUN: this tree has no demo scenario (src/demo_scenario.py). "
              "Use --seed N to check an ordinary game.")
        return 2
    problems, summary = check(args.seed, args.runs)
    for problem in problems:
        print(f"L3: {problem}")
    if problems:
        print(f"L3 FAILED: {len(problems)} kind(s) of problem; {summary}")
        return 1
    print(f"L3 OK: {summary}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
