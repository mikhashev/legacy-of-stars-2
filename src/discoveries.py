"""The register of discoveries: the results of science the game stands on (`data/discoveries.json`).

An entry says where a result was published, in which year, how well it is established, and what
it does in the game. A new one is an entry and its texts: nothing in the engine names one.

    status    measured   observed, or done in an experiment that passed review
              proved     a theorem that passed review
              claimed    published, not reviewed yet
              disputed   published after review, and later work finds no sign of it
              refuted    found wrong; kept, so that old games still load
    question  optional: a decision for the programme, in the words of `philosophical_events.py`
              (`generations`, `chance`, `needs_technology`, `choices`); a choice may send a
              probe, whose `report` comes back by the proved rules of travel

A game keeps the list of entries that were in force when it began. An entry refuted later stops
acting in new games and changes nothing in one already under way.
"""
import json
import math
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, List

from . import textkeys
from .passive_leakage import PassiveLeakageSystem

STATUSES = ("measured", "proved", "claimed", "disputed", "refuted")
DATA = Path(__file__).resolve().parents[1] / "data" / "discoveries.json"


@lru_cache(maxsize=None)
def register() -> Dict[str, Dict[str, Any]]:
    return json.loads(DATA.read_text(encoding="utf-8"))


def in_force() -> List[str]:
    return [name for name, entry in register().items() if entry["status"] != "refuted"]


def questions() -> Dict[str, Dict[str, Any]]:
    """Each entry's question in the form `PhilosophicalEvent` takes."""
    return {name: _question(name, entry) for name, entry in register().items() if "question" in entry}


def _question(name: str, entry: Dict[str, Any]) -> Dict[str, Any]:
    asked = entry["question"]

    def may_be_asked(game) -> bool:
        technology = game.technologies.get(asked.get("needs_technology"))
        return (name in game.discoveries and game.current_year >= entry["year"]
                and ("needs_technology" not in asked or bool(technology and technology.researched)))

    return {"name": asked["name"], "description": asked["description"], "choices": asked["choices"],
            "trigger_gen_range": tuple(asked["generations"]), "trigger_condition": may_be_asked,
            "chance": asked["chance"], "discovery": name}


def probe_report_generations(distance: float) -> int:
    """From a light-sail probe's launch to its report: the way there, and light back.

    `probeReport` of `spec/TimeSpec.lean`.
    """
    light_back = max(1, math.ceil(round(distance * 100) / 2500))
    return PassiveLeakageSystem().calculate_travel_time(distance, "laser_sail") + light_back


def report(name: str) -> str:
    return textkeys.text(f"discovery.{name}.report", register()[name]["question"]["report"])


def view(game) -> List[Dict[str, Any]]:
    """What the player may read: the entries published by this year."""
    year = game.current_year
    reports = {probe["discovery"]: game.start_year + (probe["report_gen"] - 1) * 25 for probe in game.probes}
    return [{"id": name, "year": entry["year"], "status": entry["status"],
             "in_force": name in game.discoveries, "probe_report_year": reports.get(name)}
            for name, entry in register().items() if entry["year"] <= year]
