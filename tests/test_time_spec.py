"""The engine's travel times against the table printed by the Lean specification (`spec/`)."""
import csv
import importlib
import json
import os
import re
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
os.environ.setdefault("LOS_OFFLINE", "1")

from src.genesis_project import ark_arrival_generation  # noqa: E402
from src.legacy_of_stars_v3 import START_YEAR, ContactProgram, StarSystem  # noqa: E402
from src.wow_signal_event import (WOW_ARRIVAL_GENERATION, WOW_RESPONSE_GENERATION,  # noqa: E402
                                  WOW_SOURCE_DISTANCE)

SPEC = ROOT / "spec" / "TimeSpec.lean"
TABLE = ROOT / "spec" / "time_table.csv"
RULES = json.loads((ROOT / "spec" / "rules.json").read_text(encoding="utf-8"))
FIRST, LAST = 100, 180_000      # hundredths of a light-year: 1 LY to the WOW! source


class TimeTableTest(unittest.TestCase):
    def test_the_engine_matches_the_proved_table(self):
        with TABLE.open(encoding="utf-8", newline="") as handle:
            rows = [{k: int(v) for k, v in row.items()} for row in csv.DictReader(handle)]
        self.assertEqual(rows[0]["from_centi_ly"], FIRST)
        starts = [row["from_centi_ly"] for row in rows] + [LAST + 1]
        self.assertEqual(starts, sorted(set(starts)))

        program = ContactProgram(seed=1, offline=True)
        program.generation = 0
        system = StarSystem("Test", 1.0)
        engine = {
            "round_trip": lambda: system.get_round_trip_time(),
            "one_way": lambda: system.one_way_generations(),
            "fleet": lambda: program.attack_arrival_generation(system),
            "ark": lambda: ark_arrival_generation(0, system.distance),
            "launch_seen": lambda: system.launch_seen_years(),
            "all_clear": lambda: program.all_clear_years(system),
        }
        self.assertEqual(set(engine), {rule["column"] for rule in RULES if rule["column"]})
        self.assertEqual(set(engine), set(rows[0]) - {"from_centi_ly"})
        wrong, compared = [], 0
        for row, end in zip(rows, starts[1:]):
            for centi in range(row["from_centi_ly"], end):
                system.distance = centi / 100
                for column, function in engine.items():
                    compared += 1
                    if function() != row[column]:
                        wrong.append((column, system.distance, function(), row[column]))
        self.assertEqual(compared, len(engine) * (LAST - FIRST + 1))
        self.assertEqual(wrong[:10], [], f"{len(wrong)} mismatches: (rule, light-years, engine, specification)")

    def test_the_reply_of_1977_is_dated_by_the_proved_table(self):
        """It leaves in Generation 1, so what takes n generations ends in Generation 1 + n."""
        with TABLE.open(encoding="utf-8", newline="") as handle:
            row = [r for r in csv.DictReader(handle) if int(r["from_centi_ly"]) <= WOW_SOURCE_DISTANCE * 100][-1]
        self.assertEqual(WOW_ARRIVAL_GENERATION, 1 + int(row["one_way"]))
        self.assertEqual(WOW_RESPONSE_GENERATION, 1 + int(row["round_trip"]))
        year = {n: START_YEAR + (n - 1) * 25 for n in (WOW_ARRIVAL_GENERATION, WOW_RESPONSE_GENERATION)}
        self.assertGreaterEqual(year[WOW_ARRIVAL_GENERATION], START_YEAR + WOW_SOURCE_DISTANCE)
        self.assertGreaterEqual(year[WOW_RESPONSE_GENERATION], START_YEAR + 2 * WOW_SOURCE_DISTANCE)

    @unittest.skipUnless(shutil.which("lean"), "Lean is not installed")
    def test_the_table_is_what_the_specification_prints(self):
        run = subprocess.run(["lean", "--run", str(SPEC)], capture_output=True, text=True, timeout=300)
        self.assertEqual(run.returncode, 0, run.stderr + run.stdout[:500])
        self.assertEqual(run.stdout.split(), TABLE.read_text(encoding="utf-8").split())


class RegistryTest(unittest.TestCase):
    @staticmethod
    def _resolve(reference):
        module, _, path = reference.partition(":")
        target = importlib.import_module(module)
        for name in path.split("."):
            target = getattr(target, name)
        return target

    def test_everything_the_registry_names_exists(self):
        source = SPEC.read_text(encoding="utf-8")
        proved = set(re.findall(r"^theorem (\w+)", source, re.M))
        self.assertNotRegex(source, r"\b(sorry|axiom|admit|native_decide)\b")
        for rule in RULES:
            with self.subTest(rule=rule["rule"]):
                self.assertTrue(callable(self._resolve(rule["engine"])))
                self.assertTrue(callable(self._resolve(rule["test"])))
                self.assertLessEqual(set(rule["theorems"]), proved)
        self.assertEqual({t for rule in RULES for t in rule["theorems"]}, proved,
                         "a theorem that no rule uses")


if __name__ == "__main__":
    unittest.main()
