"""Games the Python engine plays and writes down, for the TypeScript core to repeat (BACKLOG 2, step 1).

A game is a start and a list of actions. After every action the recording keeps everything the
engine can be asked for: the result, the view, the whole save, every number drawn from the shared
random stream with the chance it was held against, and the state that stream was left in. `web/tests/parity/` reads the files.

    python scripts/record_parity.py            # every game, into web/tests/parity/recorded/
    python scripts/record_parity.py --list     # the games and their names

The situations play alone does not come to are staged in `parity_scenes.py`. Whatever line, branch or
text of the engine still stays out of every game (`parity_paths.py` watches) has to stand in
`parity_gaps.txt` with the reason; otherwise the recording fails.

The files are made, not kept in git: `manifest.json` carries a fingerprint of the sources, and the
reader refuses recordings of another engine.

A file is JSON lines, gzipped. View and save are written as changes against the step before:
`[path, value]` sets, `[path]` removes. A float without a fraction is written `{"float": "1.0"}`,
because Python prints it differently from a whole number and a reader in JavaScript could not tell.
"""
import argparse
import ast
import contextlib
import datetime
import gzip
import hashlib
import json
import logging
import os
import random
import re
import struct
import sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Callable, Dict, Iterator, List, Optional, Tuple
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
os.environ.setdefault("LOS_OFFLINE", "1")

from scripts import auto_playtest, damaged_table, star_table, threats_table, timeline_table, words_table  # noqa: E402
from scripts.parity_paths import GAPS, NOT_MOVED, Paths, gaps  # noqa: E402
from scripts.parity_scenes import NO_GAME, SAVES, RELEASES, SCENES, STREAMS, add_star, bury, empty, neighbour_of, rich, saved, settle  # noqa: E402
from src import civ_timeline, content, demo_scenario, discoveries, genesis_project, passive_leakage, save_manager, textkeys, web_api  # noqa: E402
from src import legacy_of_stars_v3 as engine  # noqa: E402
from src.attack_warning import ATTACK_TYPE_LABELS  # noqa: E402
from src.content import ContentBank  # noqa: E402
from src.integration_progress import IntegrationProgress  # noqa: E402
from src.philosophical_events import PhilosophicalEvents  # noqa: E402
from src.swan_song_messages import SwanSong, SwanSongCategory  # noqa: E402
from src.wow_signal_event import WOWSignalEvent  # noqa: E402
from src.worlds import UnknownWorld  # noqa: E402

OUT = ROOT / "web" / "tests" / "parity" / "recorded"
DEFENSES = web_api.DEFENSES
NEVER_REFUSED = ("compose_director_message", "help", "summary", "public_outreach")
#: Not actions of the game but the other calls a front end makes: the session saved and loaded back,
#: a save file read from its text, a new game begun in the same session.
RELOAD, LOAD, NEW_GAME = "@reload", "@load", "@new_game"
TEXT_KEY = re.compile(r"[a-z_]+(\.[a-z0-9_]+)+")

#: Letters that Python and JavaScript are likely to cut, trim or print differently.
LETTERS = (
    "", "   ", "We are here.", "  spaces around  ", "\u0085\x1c next line and file separator \x1f",
    "\ufeff byte order mark \u200b", "\u3000\u2003wide spaces\u00a0", "line one\nline two\r\n\ttab",
    "Привет, соседи. Мы здесь.", "नमस्ते दुनिया, हम यहाँ हैं", "مرحبا أيها الجيران", "𓀀𓂀𓃒 𒀭𒂗𒆤",
    "👩‍🚀🚀👨‍👩‍👧‍👦🇸🇪 e\u0301 é", '"quotes" \\ {system} [[term|word]] </b> %s', "\u2028 separators \u2029",
    *(("x" * lead + "🚀" * 6 + "𓀀" * 6 + "y" * 600)[:520] for lead in (74, 76, 97, 99, 497, 499)),
)


# ------------------------------------------------------------------ what is written down
def _key(key: Any) -> str:
    """A key as `json.dumps` writes it."""
    return key if isinstance(key, str) else next(iter(json.loads(json.dumps({key: None}))))


def encode(value: Any) -> Any:
    """Plain JSON in which a whole float stays a float."""
    if isinstance(value, dict):
        return {_key(key): encode(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [encode(item) for item in value]
    if isinstance(value, float) and value.is_integer():
        return {"float": repr(value)}
    if isinstance(value, float):
        return float(value)
    if value is None or isinstance(value, (bool, int)):
        return value
    if isinstance(value, str):
        return str(value)
    raise TypeError(f"not plain data: {value!r}")


def changes(old: Any, new: Any, path: tuple = ()) -> Iterator[list]:
    """What turns `old` into `new`, both encoded."""
    if isinstance(old, dict) and isinstance(new, dict):
        yield from ([[*path, key]] for key in old if key not in new)
        for key, item in new.items():
            if key in old:
                yield from changes(old[key], item, (*path, key))
            else:
                yield [[*path, key], item]
    elif isinstance(old, list) and isinstance(new, list) and len(old) <= len(new):
        for index, item in enumerate(new):
            if index < len(old):
                yield from changes(old[index], item, (*path, index))
            else:
                yield [[*path, index], item]
    elif type(old) is not type(new) or old != new:          # `True == 1` in Python
        yield [list(path), new]


def text_keys(value: Any) -> Iterator[str]:
    """Everything in an answer that looks like the key of a text."""
    if isinstance(value, dict):
        value = list(value.values())
    if isinstance(value, list):
        for item in value:
            yield from text_keys(item)
    elif isinstance(value, str) and TEXT_KEY.fullmatch(value):
        yield value


class Roll(float):
    """A drawn number that notes what it is held against.

    A chance decides something only when a roll lands on the other side of it. A wrong chance can
    so go unseen for centuries, unless the chance itself is written down with the roll.
    """
    __slots__ = ("against",)

    def _held(self, name: str, other: Any) -> Any:
        self.against.append(encode(other))
        return getattr(float, name)(self, other)

    def __lt__(self, other: Any) -> Any:
        return self._held("__lt__", other)

    def __le__(self, other: Any) -> Any:
        return self._held("__le__", other)

    def __gt__(self, other: Any) -> Any:
        return self._held("__gt__", other)

    def __ge__(self, other: Any) -> Any:
        return self._held("__ge__", other)


class Stream:
    """The shared random stream, watched: every draw, every reseeding, and its state."""

    def __init__(self) -> None:
        self.draws: List[Any] = []
        self._random, self._below = random._inst.random, random._inst._randbelow
        self._seed, self._set = random.seed, random.setstate

    def __enter__(self) -> "Stream":
        # Every function of the module but `random` itself goes through these two on the instance.
        random._inst.random = random.random = self._draw
        random._inst._randbelow = self._draw_below
        random.seed, random.setstate = self._reseed, self._restore
        return self

    def __exit__(self, *_: Any) -> None:
        del random._inst.random, random._inst._randbelow
        random.random, random.seed, random.setstate = self._random, self._seed, self._set

    def _draw(self) -> float:
        value = Roll(self._random())
        value.against = []
        self.draws.append(["random", encode(value), value.against])
        return value

    def _draw_below(self, n: int) -> int:
        value = self._below(n)
        self.draws.append(["below", n, value])
        return value

    def _reseed(self, seed: Any = None) -> None:
        self._seed(seed)
        self.draws.append(["seed", seed])

    def _restore(self, state: tuple) -> None:
        self._set(state)
        self.draws.append(["restore", self.state()])

    @staticmethod
    def state() -> str:
        words = random.getstate()[1]
        return hashlib.sha512(struct.pack("<625I", *words)).hexdigest()[:16]

    def take(self) -> List[Any]:
        taken, self.draws = self.draws, []
        return taken


#: The time a save file is stamped with: the only thing in the game read from a clock.
CLOCK = SimpleNamespace(datetime=SimpleNamespace(now=lambda: datetime.datetime(1977, 8, 15, 23, 16, 1)))
_paths: List[Paths] = []


def paths() -> Paths:
    """The watcher of this process: there can be only one."""
    if not _paths:
        _paths.append(Paths())
    return _paths[0]


class Game:
    """One recorded game. `start` is what a player of any engine needs to begin it."""

    def __init__(self, stream: Stream, start: Dict[str, Any]):
        self.stream, self.start = stream, start
        self.lines: List[Dict[str, Any]] = [{"start": start}]
        self.paths = paths()
        self._answer: Any = None
        self._file: Optional[str] = None
        self._view: Any = None
        self._save: Any = None
        self.met: Counter = Counter()
        stream.take()
        with self.paths:
            self.session = web_api.GameSession()
            if "save" in start:
                random.seed(start["rng"])
                self._seen(self.session.load(json.dumps({"format_version": 1, "program": start["save"]})))
            elif start:
                self._seen(self.session.new_game(seed=start.get("seed"), scenario=start.get("scenario"), world=start.get("world")))
            else:
                random.seed(0)
        self._keep(None, None)

    @property
    def program(self) -> engine.ContactProgram:
        return self.session.program

    def _seen(self, state: str) -> None:
        """The state a call answered with: the view that is written down for it."""
        self._answer = json.loads(state)

    @property
    def over(self) -> bool:
        return self.program.game_over or self.program.demo_ended

    def do(self, action: str, params: Any = None) -> Dict[str, Any]:
        """One action through the facade; `params` may be a raw string, as a front end sends it."""
        params = {} if params is None else params
        self._count_before(action, params)
        with self.paths:
            result = self._other_call(action, params) if action.startswith("@") else json.loads(
                self.session.perform(action, params if isinstance(params, str) else json.dumps(params)))
        if "state" in result:
            # The view is written once, beside the result; here only whether the answer carried it.
            self._answer = result["state"]
            result["state"] = self._answer is not None
        if str(result.get("message")).startswith("internal error"):
            raise AssertionError(f"{action} {params}: {result['message']}")
        self._keep([action, params], result)
        self.met[f"{action}: {'done' if result['ok'] else 'refused'}"] += 1
        for event in result.get("events", ()):
            detail = event["data"].get("outcome") or event["data"].get("stage") or event["data"].get("change") or ""
            self.met[f"event {event['kind']}: {detail}" if detail else f"event {event['kind']}"] += 1
        return result

    def _other_call(self, action: str, params: Any) -> Dict[str, Any]:
        """`save`, `load` and `new_game`, which answer with a state or raise."""
        try:
            if action == NEW_GAME:
                self._seen(self.session.new_game(**params))
                return {"ok": True}
            if action == LOAD:
                self._seen(self.session.load(params))
                return {"ok": True}
            with mock.patch.object(save_manager, "datetime", CLOCK):
                text = self.session.save()
            self._seen(self.session.load(text))
            # The whole file, its indents and its order of keys included: for Python against Python.
            self._file = hashlib.sha512(text.encode("utf-8")).hexdigest()[:16]
            return {"ok": True}
        except (RuntimeError, save_manager.SaveError, demo_scenario.ScenarioError, UnknownWorld) as error:
            said = error.args[0]
            return {"ok": False, "message": str(error), **({"message_key": said.key} if isinstance(said, textkeys.Text) else {})}

    def _count_before(self, action: str, params: Any) -> None:
        if not isinstance(params, dict) or self.program is None:
            return
        if action == "respond_event" and self.program.pending_philosophical_event:
            self.met[f"crisis {self.program.pending_philosophical_event.id}: {params.get('choice')}"] += 1
        threat = params.get("threat")
        if action == "defend" and isinstance(threat, int) and 0 <= threat < len(self.program.pending_attack_warnings):
            self.met[f"{self.program.pending_attack_warnings[threat].attack_type}: {params.get('defense')}"] += 1
        if action == "choose_doctrine":
            self.met[f"doctrine {params.get('tech')}: {params.get('choice')}"] += 1
        if action == "research_tech":
            self.met[f"technology {params.get('tech')}"] += 1

    def _keep(self, done: Optional[list], result: Optional[dict]) -> None:
        line: Dict[str, Any] = {"do": done, "result": encode(result), "draws": self.stream.take()}
        with self.paths:
            if self._answer is None and self.program:
                self._seen(self.session.state())
            view, save = encode(self._answer), encode(self.program.to_dict() if self.program else None)
        if self._file:
            line["file"] = self._file
        self._answer = self._file = None
        if self.stream.draws:
            raise AssertionError("looking at the game drew random numbers")
        line["view"], line["save"] = list(changes(self._view, view)), list(changes(self._save, save))
        self.met.update({f"text {key}" for key in text_keys([line["result"], line["view"]])})
        line["rng"] = self.stream.state()
        self._view, self._save = view, save
        self.lines.append(line)

    def write(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        written = [{**line, "do": encode(line["do"])} if "do" in line else line for line in self.lines]
        text = "".join(json.dumps(line, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n"
                       for line in written)
        path.write_bytes(gzip.compress(text.encode("utf-8"), 5, mtime=0))


# ------------------------------------------------------------------ who plays
class Seat:
    """What `AutoPlayer` holds in place of the program: it reads the engine and moves through `Game.do`."""

    def __init__(self, game: Game):
        self._game = game

    def __getattr__(self, name: str) -> Any:
        return getattr(self._game.program, name)

    @property
    def genesis(self) -> Any:
        real = self._game.program.genesis
        return SimpleNamespace(unlocked=real.unlocked, seeded_worlds=real.seeded_worlds,
                               seed_world=lambda _, star: (self._game.do("genesis_seed", {"system": star.name})["ok"], ""))

    def send_message(self, system: str, text: str) -> None:
        self._game.do("send_message", {"system": system, "text": text})

    def focus_research(self, system: str) -> None:
        self._game.do("focus_research", {"system": system})

    def public_outreach(self) -> None:
        self._game.do("public_outreach")

    def listen_for_swan_song(self, system: str) -> None:
        self._game.do("listen_swan_song", {"system": system})

    def research_tech(self, tech: str) -> bool:
        return self._game.do("research_tech", {"tech": tech})["needs"] is not None

    def choose_doctrine(self, tech: str, choice: int) -> None:
        self._game.do("choose_doctrine", {"tech": tech, "choice": choice})

    def handle_philosophical_event_choice(self, choice: int) -> None:
        self._game.do("respond_event", {"choice": choice})

    def defend_emergency(self, threat: int) -> None:
        self._game.do("defend", {"threat": threat, "defense": "emergency"})

    def defend_evacuate(self, threat: int) -> None:
        self._game.do("defend", {"threat": threat, "defense": "evacuate"})


def play_style(game: Game, style: str, opening: str, seed: int, until: int) -> None:
    """A playtest profile. Its own choices come from a stream of its own, not from the engine's."""
    with mock.patch.object(auto_playtest, "random", random.Random(f"{style}:{opening}:{seed}")):
        game.do("wow_reply", {"text": ""}) if opening == "reply" else game.do("wow_silent")
        player = auto_playtest.AutoPlayer(1, style, program=Seat(game))
        while not game.over and game.program.generation < until:
            player.resolve_pending_event()
            player.make_decisions()
            if not game.do("advance_generation")["ok"]:
                raise AssertionError("the generation did not end")
        game.do("summary")


#: Calls no interface makes and every engine must refuse in the same words, or read the same way.
ODD_CALLS = (
    ("no_such_action", {}), ("send_message", {}), ("send_message", {"system": 5}), ("send_message", {"system": "  "}),
    ("send_message", {"system": "No Such Star", "text": "x"}), ("send_message", {"system": "Alpha Centauri", "text": 7}),
    ("focus_research", {"system": "No Such Star"}), ("research_tech", {"tech": "no_such"}), ("research_tech", {"tech": None}),
    ("choose_doctrine", {"tech": "no_such", "choice": 0}), ("respond_event", {"choice": 99}), ("respond_event", {"choice": True}),
    ("respond_event", {"choice": "two"}), ("respond_event", {"choice": " 0 "}), ("respond_event", {"choice": "\u0660"}),
    ("respond_event", {"choice": "0_0"}), ("respond_event", {"choice": 0.0}), ("defend", {"threat": -1, "defense": "evacuate"}),
    ("defend", {"threat": 0, "defense": "pray"}), ("defend", {"threat": "0", "defense": " Evacuate "}),
    ("wow_reply", {"text": "again"}), ("wow_silent", {}), ("genesis_seed", {"system": "No Such Star"}),
    ("listen_swan_song", {"system": "No Such Star"}), ("public_outreach", {"pledge": "yes"}), ("public_outreach", "[]"), ("public_outreach", "null"), ("public_outreach", ""),
    ("public_outreach", "{not json"), ("summary", {"extra": 1}),
)


def play_anything(game: Game, rng: random.Random, until: int) -> None:
    """Every action the game offers, undone, reloaded and asked for wrongly, with difficult letters."""
    if rng.random() < 0.5:
        game.do("compose_director_message")
    game.do("help")
    game.do("wow_reply", {"text": rng.choice(LETTERS)}) if rng.random() < 0.6 else game.do("wow_silent")
    while not game.over and game.program.generation < until:
        for _ in range(rng.randrange(2, 9)):
            if game.over:
                break
            roll = rng.random()
            if roll < 0.12:
                game.do("undo")
            elif roll < 0.15:
                game.do(RELOAD)
            elif roll < 0.25:
                game.do(*rng.choice(ODD_CALLS))
            else:
                play_offered(game, rng)
        pass_generation(game, rng)
    game.do("summary")
    game.do("help")
    game.do("advance_generation")


def play_offered(game: Game, rng: random.Random) -> None:
    program = game.program
    offered = [spec.id for spec in program.available_actions() if spec.id != "advance_generation"]
    if not offered:
        return
    action, stars = rng.choice(offered), list(program.star_systems)
    if action == "send_message":
        game.do(action, {"system": rng.choice(stars), "text": rng.choice(LETTERS)})
    elif action == "focus_research":
        game.do(action, {"system": rng.choice(stars[:6] if rng.random() < 0.6 else stars)})
    elif action == "listen_swan_song":
        game.do(action, {"system": rng.choice(program.swan_song_targets() or stars)})
    elif action == "genesis_seed":
        game.do(action, {"system": rng.choice(program.genesis_targets() or stars)})
    elif action == "research_tech":
        open_now = program.available_technologies()
        if open_now:
            tech = rng.choice(open_now).id
            needs = game.do(action, {"tech": tech})["needs"]
            if needs:
                game.do("choose_doctrine", {"tech": tech, "choice": rng.randrange(len(needs["options"]))})
    elif action == "defend":
        game.do(action, {"threat": rng.randrange(max(1, len(program.pending_attack_warnings))), "defense": rng.choice(DEFENSES)})
    elif action == "respond_event":
        answer(game, rng)
    elif action == "public_outreach":
        game.do(action, {"pledge": rng.random() < 0.4})
    else:
        game.do(action)


def answer(game: Game, rng: random.Random) -> None:
    crisis = game.program.pending_philosophical_event
    if crisis is not None:
        game.do("respond_event", {"choice": rng.randrange(len(crisis.choices))})


def pass_generation(game: Game, rng: random.Random) -> None:
    answer(game, rng)
    if not game.over:
        game.do("advance_generation")


def wait(game: Game, generations: int, talking: bool = False) -> None:
    """Only time passes; `talking`, the program is kept alive by explaining itself to Earth."""
    rng = random.Random("wait")
    for _ in range(generations):
        if game.over:
            return
        while talking and game.program.action_points > 0 and game.do("public_outreach")["ok"]:
            pass
        pass_generation(game, rng)


# ------------------------------------------------------------------ the games
Play = Callable[[Stream], Game]
STAR = "Tau Ceti"


def staged(stream: Stream, arrange: Callable[[engine.ContactProgram], Any], rng: int = 5) -> Game:
    """A game begun from the save of a situation that chance alone would take centuries to reach."""
    session = web_api.GameSession()
    session.new_game(seed=71)
    session.perform("wow_silent")
    arrange(session.program)
    return Game(stream, {"save": json.loads(json.dumps(session.program.to_dict())), "rng": rng})


#: In this game of the rare world somebody answers, which wins it.
RARE_ANSWER_SEED = 307


def style(name: str, opening: str, seed: Optional[int], until: int, world: Optional[str] = None) -> Play:
    def play(stream: Stream) -> Game:
        start = {"scenario": demo_scenario.SCENARIO_ID} if seed is None else {"seed": seed}
        game = Game(stream, {**start, "world": world} if world else start)
        play_style(game, name, opening, seed or 0, until)
        return game
    return play


def anything(seed: int, until: int, scenario: bool) -> Play:
    def play(stream: Stream) -> Game:
        game = Game(stream, {"seed": seed, **({"scenario": demo_scenario.SCENARIO_ID} if scenario else {})})
        play_anything(game, random.Random(f"anything:{seed}"), until)
        return game
    return play


#: Where rules turn: percents, and how much is known of a star.
PERCENTS = (0, 1, 5, 9, 10, 11, 15, 19, 20, 21, 25, 29, 30, 31, 40, 49, 50, 51, 60, 69, 70, 71, 79, 80, 81, 90, 95, 99, 100)
STRATEGY_NAMES = ("L", "LR", "LB", "LA", "LBA")


def shaken(seed: int) -> Play:
    """
    Any state at all, and a few years from it. A game comes to some values of a rule only: by
    itself none had a people of deception 0.45 answer an offer of peace, and a threshold of 0.5 in
    place of 0.4 went unnoticed (the deliberate mistakes of 02.01.2027).
    """
    def play(stream: Stream) -> Game:
        rng = random.Random(f"shaken:{seed}")

        def arrange(program: engine.ContactProgram) -> None:
            rich(program, rng.choice((2, 5, 9, 10, 12, 20, 29, 30, 31, 45, 60, 100)))
            program.public_support, program.funding, program.knowledge_base = (rng.choice(PERCENTS[6:]), rng.choice(PERCENTS[8:]), rng.choice(PERCENTS))
            program.research_points = rng.choice((0, 99, 100, 199, 200, 499, 500, 1500, 9000, 50000))
            program.message_quality, program.self_destruct_risk = rng.choice((1.0, 1.25, 1.5, 2.0)), rng.choice((0, 0.01, 0.05, 0.3))
            program.ecological_risk, program.leakage_multiplier = rng.choice((0, 0.1, 0.3, 0.5)), rng.choice((0, 0.2, 0.7, 1, 1.5))
            program.integration.integration_level = rng.choice((0, 0.1, 0.25, 0.3, 0.35, 0.5, 0.65, 0.7, 0.75, 1.0))
            program.idle_generations, program.quiet_generations = rng.randrange(6), rng.randrange(6)
            program.talks_in_a_row = rng.randrange(6)
            program.genesis.unlocked = program.ai_advisor_unlocked = True
            program.can_contact_post_biological = rng.random() < 0.5
            program.has_laser_sails, program.ultimate_survival = rng.random() < 0.3, rng.random() < 0.2
            program.has_backup_colonies, program.warning_time_bonus = rng.random() < 0.3, rng.choice((0, 2))
            program.passive_defense_bonus, program.von_neumann_defense_bonus = rng.choice((1.0, 0.6)), rng.choice((1.0, 0.7))
            for kind in rng.sample("GKMF", 3):
                add_star(program, kind)
            ids = list(program.technologies)
            for tech in rng.sample(ids, rng.randrange(len(ids) // 2)):
                program.technologies[tech].researched = True
            for name in program.fermi_evidence:
                program.fermi_evidence[name] = rng.randrange(8)
            for star in program.star_systems.values():
                _shake_star(program, star, rng)
            for star in rng.sample(list(program.star_systems.values()), 2):
                if star.has_civilization and not star.is_extinct and star.civilization_stage.value >= civ_timeline.CivilizationStage.DIGITAL.value:
                    program._schedule_attack(star, program.generation + rng.randrange(1, 12), attack_type=rng.choice(sorted(ATTACK_TYPE_LABELS)), note=engine.MESSAGE_NOTE)

        game = staged(stream, arrange, rng=seed)
        for _ in range(6):
            for _ in range(rng.randrange(1, 5)):
                if not game.over:
                    play_offered(game, rng)
            pass_generation(game, rng)
        game.do("summary")
        return game
    return play


def _shake_star(program: engine.ContactProgram, star: engine.StarSystem, rng: random.Random) -> None:
    known, roll = rng.choice(PERCENTS), rng.random()
    if roll < 0.2:
        empty(star, known)
    elif roll < 0.35:
        archive, lived = rng.random() < 0.6, rng.choice((80, 3000, 200000))
        bury(star, archive, known, lived)
        if archive:
            program.swan_song_manager.swan_songs[star.name] = SwanSong(star.name, rng.choice(list(SwanSongCategory)), 400, lived)
    else:
        stage = rng.choice(list(civ_timeline.CivilizationStage))
        settle(star, rng.choice(STRATEGY_NAMES), stage, round(rng.random(), 2), known)
        star.has_detected_earth = rng.random() < 0.2
    star.received_messages = ["hello"] * rng.choice((0, 0, 1, 2))


Case = Tuple[Callable[[engine.ContactProgram], Any], List[Tuple[str, Any]]]


def edges(cases: Callable[[], Iterator[Case]]) -> Play:
    """One rule on both sides of its threshold and exactly on it: a situation for each, loaded one after another."""
    def play(stream: Stream) -> Game:
        files = []
        for arrange, calls in cases():
            session = web_api.GameSession()
            session.new_game(seed=71)
            session.perform("wow_silent")
            rich(session.program, 12)
            arrange(session.program)
            files.append((json.dumps({"format_version": 1, "program": session.program.to_dict()}), calls))
        game = Game(stream, {})
        for file, calls in files:
            game.do(LOAD, file)
            for call in calls:
                game.do(*call)
        return game
    return play


NEXT = ("advance_generation", {})


def _money() -> Iterator[Case]:
    """The cheapest way to hold exactly the price, and one point less."""
    program = engine.ContactProgram(seed=71, offline=True)
    for discount in (0, 0.25):
        for points in range(40, 130):
            def arrange(program: engine.ContactProgram, points: int = points, discount: float = discount) -> None:
                program.research_points, program.swan_song_manager.next_tech_discount = points, discount
            yield arrange, [("research_tech", {"tech": min(program.technologies.values(), key=lambda tech: tech.cost or 10 ** 6).id})]
    for funding in range(60):
        def ready(program: engine.ContactProgram, funding: int = funding) -> None:
            program.funding, program.genesis.unlocked = funding, True
            empty(neighbour_of(program), 60)
        yield ready, [("genesis_seed", {"system": neighbour_of(program).name})]


def _last_tier() -> Iterator[Case]:
    for level in (0.39, 0.4, 0.41, 0.45, 0.5):
        def arrange(program: engine.ContactProgram, level: float = level) -> None:
            program.generation, program.integration.integration_level = 60, level
            for tech in program.technologies.values():
                tech.researched = tech.tier < 5
        yield arrange, [("research_tech", {"tech": tech.id}) for tech in engine.ContactProgram(seed=71, offline=True).technologies.values() if tech.tier >= 5]


def _warfare() -> Iterator[Case]:
    """What is left of support and funding after an information attack, down to the last percent."""
    for left in range(8, 60):
        for other in ("public_support", "funding", *["funding"] * (4 if 30 <= left < 46 else 0)):
            def arrange(program: engine.ContactProgram, left: int = left, other: str = other) -> None:
                setattr(program, other, left)
                program.pending_info_attacks = [[neighbour_of(program).name, 13]]
            yield arrange, [NEXT]


def _peace() -> Iterator[Case]:
    for deception in (0.1, 0.39, 0.4, 0.41, 0.45, 0.5, 0.69, 0.7) * 3:
        def arrange(program: engine.ContactProgram, deception: float = deception) -> None:
            source = neighbour_of(program)
            settle(source, "LBA", deception=deception)
            program._schedule_attack(source, 20, attack_type="fleet", note=engine.MESSAGE_NOTE)
        yield arrange, [("defend", {"threat": 0, "defense": "diplomacy"}), NEXT, NEXT, NEXT]


def _fleets() -> Iterator[Case]:
    """A fleet first seen in the generation it lands, before it and after."""
    for arrival in (12, 13, 14, 15):
        for bonus in (0, 2):
            def arrange(program: engine.ContactProgram, arrival: int = arrival, bonus: int = bonus) -> None:
                settle(neighbour_of(program), "LA")
                program.warning_time_bonus = bonus
                program.pending_launches = [{"system": neighbour_of(program).name, "detect_gen": 13, "arrival_gen": arrival, "source_stage": "DIGITAL",
                                             "attack_type": "fleet", "note": engine.MESSAGE_NOTE, "launch_year": 2260}]
            yield arrange, [NEXT, NEXT, NEXT]


def _letters() -> Iterator[Case]:
    """Letters as long as an excerpt may be, one longer and one shorter."""
    for size in (76, 77, 78, 79, 80, 81, 99, 100, 101, 499, 500, 501):
        yield (lambda program: settle(neighbour_of(program), "LR")), [
            ("send_message", {"system": neighbour_of(engine.ContactProgram(seed=71, offline=True)).name, "text": "x" * size}), NEXT, NEXT, NEXT]


def _replies_of_1977() -> Iterator[Case]:
    for size in (99, 100, 101, 499, 500, 501):
        yield (lambda program: None), [(NEW_GAME, {"seed": 71}), ("wow_reply", {"text": "x" * size})]


EDGES = {"money": _money, "last-tier": _last_tier, "warfare": _warfare, "peace": _peace, "fleets": _fleets, "letters": _letters,
         "replies-of-1977": _replies_of_1977}


def reference_line(stream: Stream) -> Game:
    """The demo's own line of play, then the jump to every generation of it."""
    spec = demo_scenario.load(demo_scenario.SCENARIO_ID, demo_scenario.default_data_dir())
    game = Game(stream, {"scenario": demo_scenario.SCENARIO_ID})
    for row in demo_scenario.reference_actions(spec, spec["last_generation"]):
        game.do(row["action"], row.get("params"))
    wait(game, 2)
    for generation in (*range(0, spec["last_generation"] + 3), 99):
        game.do("demo_replay", {"generation": generation})
    game.do("focus_research", {"system": "Alpha Centauri"})
    game.do("undo")
    return game


def two_worlds(neighbour: Optional[str], distance: float) -> Play:
    """One of the worlds of `tests/test_two_worlds.py`: a single star with a known neighbour."""
    def play(stream: Stream) -> Game:
        from tests.test_two_worlds import NEIGHBOURS, World

        strategy, options = NEIGHBOURS[neighbour] if neighbour else (None, {})
        save = World(distance, strategy, **options).program.to_dict()
        game = Game(stream, {"save": json.loads(json.dumps(save)), "rng": 5})
        for _ in range(3):
            game.do("send_message", {"system": STAR, "text": "Hello"})
            wait(game, 1)
        wait(game, 7)
        return game
    return play


def crisis(event_id: str, choice: int) -> Play:
    def play(stream: Stream) -> Game:
        def arrange(program: engine.ContactProgram) -> None:
            event = program.philosophical_events.events[event_id]
            program.generation = event.trigger_gen_range[0]
            event.has_triggered = True
            program.pending_philosophical_event = event
        game = staged(stream, arrange, rng=choice)
        game.do("respond_event", {"choice": choice})
        wait(game, 12)
        return game
    return play


def attack(kind: str, defenses: tuple) -> Play:
    def play(stream: Stream) -> Game:
        def arrange(program: engine.ContactProgram) -> None:
            program.generation, program.funding, program.public_support = 12, 90, 90
            program.action_points = program.max_action_points = 4
            source = neighbour_of(program)
            source.has_civilization, source.civilization_stage = True, civ_timeline.CivilizationStage.DIGITAL
            program._schedule_attack(source, 15, attack_type=kind, note=engine.MESSAGE_NOTE)
        game = staged(stream, arrange)
        for defense in defenses:
            game.do("defend", {"threat": 0, "defense": defense})
            game.do("defend", {"threat": 0, "defense": defense})
            wait(game, 1)
        wait(game, 5)
        return game
    return play


def ark(rng: int) -> Play:
    def play(stream: Stream) -> Game:
        def arrange(program: engine.ContactProgram) -> None:
            program.genesis.unlocked = True
            program.generation, program.research_points, program.funding, program.public_support = 60, 9000, 95, 95
            star = neighbour_of(program)
            star._clear_civilization()
            star.has_civilization, star.knowledge = False, 60
        game = staged(stream, arrange, rng)
        game.do("genesis_seed", {"system": neighbour_of(game.program).name})
        game.do("genesis_seed", {"system": neighbour_of(game.program).name})
        wait(game, 52, talking=True)
        return game
    return play


def doctrine(tech: str, choice: int) -> Play:
    def play(stream: Stream) -> Game:
        def arrange(program: engine.ContactProgram) -> None:
            program.generation, program.technologies[tech].researched = 15, True
        game = staged(stream, arrange)
        game.do("choose_doctrine", {"tech": tech, "choice": choice})
        game.do("choose_doctrine", {"tech": tech, "choice": choice})
        game.do("send_message", {"system": neighbour_of(game.program).name, "text": ""})
        wait(game, 3)
        return game
    return play


def probe(discovery: str) -> Play:
    def play(stream: Stream) -> Game:
        def arrange(program: engine.ContactProgram) -> None:
            program.generation, program.discoveries = 20, [*discoveries.register()]
            program.probes = [{"discovery": discovery, "distance_ly": 60, "report_gen": 22}]
        game = staged(stream, arrange)
        wait(game, 3)
        return game
    return play


def wow_answer(strategy: Optional[str], letter: str, support: float = 50) -> Play:
    def play(stream: Stream) -> Game:
        session = web_api.GameSession()
        session.new_game(seed=71)
        session.perform("wow_reply", json.dumps({"text": letter}))
        program = session.program
        source = program.wow_signal.wow_source_system
        source._clear_civilization()
        source.has_civilization = False
        if strategy == "dead":
            bury(source, archive=True)
        elif strategy is not None:
            source.has_civilization, source.true_strategy = True, strategy
            source.civilization_stage, source.civilization_type = civ_timeline.CivilizationStage.DIGITAL, "biological_pure"
        program.generation, program.public_support = program.wow_signal.wow_response_gen - 1, support
        game = Game(stream, {"save": json.loads(json.dumps(program.to_dict())), "rng": 5})
        wait(game, 2)
        game.do(RELOAD)
        game.do("summary")
        wait(game, 1)
        return game
    return play


def last_words(category: str, lived: int) -> Play:
    """A dead neighbour whose last message is of one kind."""
    def play(stream: Stream) -> Game:
        def arrange(program: engine.ContactProgram) -> None:
            star = neighbour_of(program)
            star._clear_civilization()
            star.has_civilization = star.is_extinct = star.has_swan_song = True
            star.extinct_years_ago, star.civilization_age, star.true_strategy = 400, lived, "L"
            star.civilization_type, star.civilization_stage = "biological_pure", civ_timeline.CivilizationStage.DIGITAL
            star.knowledge = 60
            program.swan_song_manager.swan_songs[star.name] = SwanSong(star.name, SwanSongCategory(category), 400, lived)
        game = staged(stream, arrange)
        game.do("listen_swan_song", {"system": neighbour_of(game.program).name})
        game.do("undo")
        game.do("listen_swan_song", {"system": neighbour_of(game.program).name})
        wait(game, 2)
        return game
    return play


def scene(name: str) -> Play:
    """One of the situations of `parity_scenes.py`."""
    def play(stream: Stream) -> Game:
        session = web_api.GameSession()
        session.new_game(seed=71)
        session.perform("wow_silent")
        calls = SCENES[name](session.program)
        save = json.loads(json.dumps(session.program.to_dict()))
        game = Game(stream, {"save": save, "rng": STREAMS[name](save) if name in STREAMS else 5})
        for call in calls:
            game.do(*call)
        return game
    return play


def old_save(name: str) -> Play:
    def play(stream: Stream) -> Game:
        game = Game(stream, {"save": saved(name), "rng": 5})
        game.do("summary")
        game.do(RELOAD)
        game.do("choose_doctrine", {"tech": "genetic_pacification", "choice": 0})
        wait(game, 25, talking=True)
        game.do("undo")
        return game
    return play


def before_a_game(stream: Stream) -> Game:
    calls = [(action, params() if callable(params) else params) for action, params in NO_GAME]
    game = Game(stream, {})
    for call in calls:
        game.do(*call)
    return game


def beginnings(stream: Stream) -> Game:
    """Forty first days, each with somebody else in the sky, and the answer of 1977 in every one."""
    game = Game(stream, {})
    for seed in range(100, 140):
        game.do(NEW_GAME, {"seed": seed})
        game.do("compose_director_message")
        game.do("wow_reply", {"text": ""})
    return game


def doctrines() -> Dict[str, int]:
    """Each technology that asks for a doctrine, and how many it offers."""
    tree = engine.ContactProgram(seed=1, offline=True).technologies
    return {tech.id: len(tech.doctrine_choice["options"]) for tech in tree.values() if tech.doctrine_choice}


def games() -> Dict[str, Play]:
    """Every recorded game by name."""
    found: Dict[str, Play] = {"demo-reference-line": reference_line}
    for name in auto_playtest.STRATEGIES:
        for opening in ("silent", "reply"):
            if name in ("observer", "talker", "balanced"):        # the six games a demo seed is judged by
                found[f"demo-{name}-{opening}"] = style(name, opening, None, 13)
            found[f"short-{name}-{opening}"] = style(name, opening, 1 if opening == "silent" else 2, 13)
    for name, seed in LONG:
        found[f"long-{name}-{seed}"] = style(name, "reply" if seed % 2 else "silent", seed, 200)
    for world in ("ancient", "rare"):
        for number, name in enumerate(auto_playtest.STRATEGIES):
            found[f"neighbours-{world}-{name}"] = style(name, "reply" if number % 2 else "silent", 300 + number, 80, world)
    found["neighbours-rare-answer"] = style("balanced", "silent", RARE_ANSWER_SEED, 100, "rare")
    for seed in range(12):
        found[f"anything-{seed}"] = anything(seed, 13 if seed < 4 else 60, scenario=seed < 4)
    found.update({f"edge-{name}": edges(cases) for name, cases in EDGES.items()})
    for seed in range(100):
        found[f"shaken-{seed}"] = shaken(seed)
    from tests.test_two_worlds import DISTANCES, NEIGHBOURS

    for distance in DISTANCES:
        for neighbour in (None, *NEIGHBOURS):
            found[f"world-{(neighbour or 'nobody').replace(', ', '-').replace(' ', '-')}-{distance}"] = two_worlds(neighbour, distance)
    for event_id, event in PhilosophicalEvents().events.items():
        for choice in range(len(event.choices)):
            found[f"crisis-{event_id}-{choice}"] = crisis(event_id, choice)
    for kind in ATTACK_TYPE_LABELS:
        for defenses in ((), ("emergency", "evacuate"), ("diplomacy", "evacuate")):
            found[f"attack-{kind}-{'-'.join(defenses) or 'undefended'}"] = attack(kind, defenses)
    for tech, choices in doctrines().items():
        for choice in range(choices):
            found[f"doctrine-{tech}-{choice}"] = doctrine(tech, choice)
    for rng in range(6):
        found[f"ark-{rng}"] = ark(rng)
    for discovery in discoveries.questions():
        found[f"probe-{discovery}"] = probe(discovery)
    for strategy in (None, "L", "LB", "LA"):
        for letter in ("", LETTERS[12]):
            found[f"wow-{strategy or 'nobody'}-{'own' if letter else 'standard'}"] = wow_answer(strategy, letter)
    for size in (100, 101):
        found[f"wow-LR-{size}"] = wow_answer("LR", "x" * size)
    found["wow-dead"], found["wow-LA-fatal"] = wow_answer("dead", ""), wow_answer("LA", "", support=12)
    for category in SwanSongCategory:
        for lived in (80, 5000):
            found[f"last-words-{category.value}-{lived}"] = last_words(category.value, lived)
    found.update({f"scene-{name}": scene(name) for name in SCENES})
    found.update({f"save-{name}": old_save(name) for name in (*SAVES, *RELEASES)})
    found["before-a-game"], found["beginnings"] = before_a_game, beginnings
    return found


#: Games that live to generation 200, and the styles that end early.
LONG = tuple((name, seed) for name in auto_playtest.STRATEGIES for seed in (1, 2))


# ------------------------------------------------------------------ the engine broken on purpose
def _after(owner: Any, name: str, change: Callable[..., Any]) -> Any:
    """`owner.name` whose answer goes through `change(answer, *arguments)`."""
    real = getattr(owner, name)
    return mock.patch.object(owner, name, lambda *args, **kwargs: change(real(*args, **kwargs), *args))


def _shaken_undo(answer: Any, *_: Any) -> Any:
    random.random()
    return answer


def _float_knowledge(star: Any, *_: Any) -> Any:
    star.knowledge = float(star.knowledge)
    return star


def _stricter_crisis(message: Any, _events: Any, _event: Any, _choice: int, game: Any) -> Any:
    game.public_support = max(0, game.public_support - 1)
    return message


def _ends_anyway(session: Any, _: Any) -> Any:
    session.program.advance_generation()
    return web_api._Result(True)


def _any_number(params: Any, key: str) -> int:
    """`parseInt`, more or less, where the engine means `int`."""
    found = re.match(r"\s*([+-]?\d+)", str(params.get(key)))
    if found is None:
        raise web_api._ParamError(f"missing or invalid parameter '{key}' (expected an integer)")
    return int(found.group(1))


#: family of rules -> (the game it must show in, one small mistake in that family).
MISTAKES: Dict[str, tuple] = {
    "support": ("short-neglect-silent", lambda: mock.patch.object(engine.ContactProgram, "QUIET_LOSS", 4)),
    "research": ("short-balanced-silent", lambda: _after(engine.ContactProgram, "_research_cost_modifier", lambda x, *_: x * 1.01)),
    "letters": ("short-talker-silent", lambda: _after(engine.StarSystem, "get_round_trip_time", lambda x, *_: x + 1)),
    "threats": ("attack-fleet-emergency-evacuate", lambda: _after(engine.AttackWarning, "get_etas_remaining", lambda x, *_: x + 1)),
    "finding stars": ("short-observer-silent", lambda: _after(engine.ContactProgram, "discovery_chance", lambda x, *_: x + 0.01)),
    "change of generation": ("short-balanced-silent", lambda: _after(engine.ContactProgram, "_next_self_destruct_risk", lambda x, *_: x * 1.001)),
    "the player's view": ("short-talker-silent", lambda: _after(engine.ContactProgram, "_next_reply_window", lambda x, *_: x and x + 1)),
    "histories of civilizations": ("short-balanced-silent", lambda: mock.patch.object(civ_timeline, "ATTITUDE_DRIFT_STEP", 0.11)),
    "what is seen of a star": ("short-observer-silent", lambda: _after(engine.StarSystem, "observed_year", lambda x, *_: x - 1)),
    "texts": ("world-answers-4.2", lambda: mock.patch.object(
        ContentBank, "fill", staticmethod(lambda template, ctx, fill=ContentBank.fill: fill(template, ctx) + " "))),
    "leakage": ("long-balanced-1", lambda: _after(passive_leakage.PassiveLeakageSystem, "calculate_detection_probability", lambda x, *_: x * 1.5)),
    "the Wow! signal": ("wow-LB-standard", lambda: _after(WOWSignalEvent, "response_is_due", lambda x, *_: False)),
    "crises": ("anything-5", lambda: _after(PhilosophicalEvents, "apply_choice_effects", _stricter_crisis)),
    "integration": ("long-integration-1", lambda: _after(IntegrationProgress, "get_filter_risk_modifier", lambda x, *_: x * 0.999)),
    "arks": ("ark-0", lambda: mock.patch.object(genesis_project, "SELF_SUSTAINING_AGE", 11)),
    "last words": ("last-words-archive-80", lambda: mock.patch.object(SwanSong, "existence_years", property(lambda song: 81))),
    "the register of discoveries": ("crisis-naked_singularity-1", lambda: _after(discoveries, "probe_report_generations", lambda x, *_: x + 1)),
    "the demo": ("demo-balanced-silent", lambda: _after(demo_scenario, "still_in_flight", lambda x, *_: x[:-1])),
    "the score": ("short-balanced-silent", lambda: _after(web_api, "compute_score", lambda x, *_: x + 1)),
    "undo": ("anything-0", lambda: _after(web_api.GameSession, "_do_undo", _shaken_undo)),
    "refusals": ("scene-crisis-waits", lambda: mock.patch.object(web_api.GameSession, "_do_advance_generation", _ends_anyway)),
    "numbers as text": ("scene-crisis-waits", lambda: mock.patch.object(web_api, "_need_int", _any_number)),
    "the speed of a strike": ("scene-overheard-fusion_strike", lambda: _after(passive_leakage.PassiveLeakageSystem, "calculate_travel_time", lambda x, *_: x + 1)),
    "a rare text": ("scene-research-refused", lambda: _after(engine.ContactProgram, "tech_lock_reason", lambda x, *_: x and x + ".")),
    "saves of earlier versions": ("save-old", lambda: mock.patch.object(engine, "TRAP_NOTE", engine.MESSAGE_NOTE)),
    "calls before a game": ("before-a-game", lambda: _after(web_api.GameSession, "_undo_info", lambda x, *_: {**x, "depth": 1})),
    "saves": ("scene-sent-by-strangers", lambda: _after(engine.StarSystem, "from_dict", _float_knowledge)),
}


def repeat(stream: Stream, recorded: Game) -> Game:
    """The same start and the same actions, whatever they lead to."""
    game = Game(stream, recorded.start)
    for line in recorded.lines[2:]:
        game.do(*line["do"])
    return game


# ------------------------------------------------------------------ writing
def fingerprint() -> str:
    """The sources a recording depends on; `games.ts` computes the same."""
    digest = hashlib.sha256()
    files = [*(ROOT / "src").rglob("*.py"), *(ROOT / "data").rglob("*.json"), *(ROOT / "scripts").glob("*.py"),
             *RELEASES.values(), ROOT / "tests" / "test_two_worlds.py"]
    for name, path in sorted((path.relative_to(ROOT).as_posix(), path) for path in files):
        digest.update(name.encode() + b"\0" + path.read_bytes().replace(b"\r\n", b"\n") + b"\0")
    return digest.hexdigest()


def record(name: str, out: Path) -> Dict[str, Any]:
    logging.disable(logging.CRITICAL)
    with Stream() as stream:
        content._person_keys = None        # as in a fresh process: with one process a table has filled it
        paths().start()
        game = games()[name](stream)
        game.write(out / f"{name}.jsonl.gz")
        taken = game.paths.stop()          # what follows repeats the game, or breaks it
        for family, (shown_in, mistake) in MISTAKES.items():
            if shown_in == name:
                with mistake():
                    repeat(stream, game).write(out / "mistakes" / f"{family}.jsonl.gz")
        again = repeat(stream, game)
        if again.lines != game.lines:
            raise AssertionError(f"{name}: played again, the same actions gave another game")
    end = game.program
    return {"name": name, "steps": len(game.lines) - 1, "generation": end.generation,
            "end": str(end.game_over_reason) if end.game_over else "", "met": dict(game.met), "paths": taken}


#: The one game kept in git, for the unit tests: `python scripts/record_parity.py --small` writes it.
SMALL_GAME = "demo-talker-reply"
SMALL = ROOT / "web" / "tests" / "fixtures" / "core"

#: What is compared apart from games, for many more seeds than the small tables in git have.
TABLES: Dict[str, Callable[[], str]] = {
    "timelines": lambda: timeline_table.text(range(1000)), "stars": lambda: star_table.text(range(1, 151)), "damaged": damaged_table.text,
    "words": lambda: words_table.text(range(40)),
    "threats": lambda: threats_table.text(threats_table.MANY)}


def write_table(name: str, out: Path) -> None:
    logging.disable(logging.CRITICAL)
    out.mkdir(parents=True, exist_ok=True)
    (out / f"{name}.json.gz").write_bytes(gzip.compress(TABLES[name]().encode("utf-8"), 5, mtime=0))


def written_texts() -> List[str]:
    """The key of every text the engine writes: the first argument of each `textkeys.text("...", ...)`."""
    found = set()
    for path in (ROOT / "src").glob("*.py"):
        if path.name in NOT_MOVED:
            continue
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if (isinstance(node, ast.Call) and getattr(node.func, "attr", "") == "text" and node.args
                    and isinstance(node.args[0], ast.Constant)):
                found.add(node.args[0].value)
    return sorted(found)


def gap_report(met: Dict[str, int], seen: set) -> List[str]:
    """What no game came to and nobody has answered for, and answers no longer needed."""
    reasons: Dict[str, str] = {}
    for row in GAPS.read_text(encoding="utf-8").splitlines():
        if row.strip() and not row.startswith("#"):
            gap, _, reason = row.rpartition(" || ")
            reasons[gap] = reason
    found = [*((name, "") for name in not_met(met)), *((gap, f"   (line {line})") for gap, line in gaps(seen))]
    open_now = {gap for gap, _ in found}
    return ([f"never played: {gap}{where}" for gap, where in found if not reasons.get(gap)]
            + [f"played after all, strike it out of {GAPS.name}: {gap}" for gap in reasons if gap not in open_now])


def not_met(met: Dict[str, int]) -> List[str]:
    """What the engine offers and no recorded game came across: a comparison says nothing about it."""
    sources = "".join(path.read_text(encoding="utf-8") for path in (ROOT / "src").glob("*.py"))
    tree = engine.ContactProgram(seed=1, offline=True).technologies.values()
    wanted = [
        *(f"{action}: done" for action in (*web_api.action_ids(), RELOAD)),
        *(f"{action}: refused" for action in web_api.action_ids() if action not in NEVER_REFUSED),
        *(f"crisis {event.id}: {choice}" for event in PhilosophicalEvents().events.values() for choice in range(len(event.choices))),
        *(f"{kind}: {defense}" for kind in ATTACK_TYPE_LABELS for defense in DEFENSES),
        *(f"doctrine {tech}: {choice}" for tech, choices in doctrines().items() for choice in range(choices)),
        *(f"technology {tech.id}" for tech in tree if not tech.researched),
        "event genesis: ally", "event genesis: hostile", *(f"text {key}" for key in written_texts()),
    ]
    kinds = {name.split(":")[0] for name in met}
    return [name for name in wanted if name not in met] + sorted(
        f"event {kind}" for kind in set(re.findall(r'\bemit\(\s*"([a-z_]+)"', sources)) if f"event {kind}" not in kinds)


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--only", default="", help="only the games whose names begin so; writes no manifest")
    parser.add_argument("--jobs", type=int, default=max(1, min(8, (os.cpu_count() or 2) - 6)))
    parser.add_argument("--list", action="store_true")
    parser.add_argument("--small", action="store_true", help="only the game kept in git")
    args = parser.parse_args(argv)
    if args.small:
        record(SMALL_GAME, SMALL)
        return 0
    names = [name for name in games() if name.startswith(args.only)]
    if args.list:
        sys.stdout.write("\n".join(names) + "\n")
        return 0
    with contextlib.suppress(FileNotFoundError):
        (args.out / "manifest.json").unlink()
    names.sort(key=lambda name: not name.startswith("long"))          # the slow ones first
    with ProcessPoolExecutor(args.jobs) as pool:
        tables = [] if args.only else [pool.submit(write_table, name, args.out) for name in TABLES]
        played = list(pool.map(record, names, [args.out] * len(names)))
        for table in tables:
            table.result()
    seen = {way for row in played for way in row.pop("paths")}
    met = sum((Counter(row.pop("met")) for row in played), Counter())
    if not args.only:
        (args.out / "manifest.json").write_text(json.dumps(
            {"fingerprint": fingerprint(), "games": sorted(played, key=lambda row: row["name"]),
             "mistakes": {family: shown_in for family, (shown_in, _) in MISTAKES.items()}, "met": dict(sorted(met.items()))},
            ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")
    missing = [] if args.only else gap_report(met, seen)
    sys.stdout.write(f"{len(played)} games, {sum(row['steps'] for row in played)} steps\n"
                     + "".join(f"{row}\n" for row in missing))
    return 1 if missing else 0


if __name__ == "__main__":
    raise SystemExit(main())
