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

from src.discoveries import probe_report_generations  # noqa: E402
from src.genesis_project import ark_arrival_generation, fleet_travel_generations  # noqa: E402
from src.legacy_of_stars_v3 import (BASE_CIV_CHANCE, EXTINCT_AT_CREATION_CHANCE, START_YEAR,  # noqa: E402
                                    ContactProgram, StarSystem, distance_prior, habitability_weight,
                                    load_star_catalog)
from src.passive_leakage import BASE_DETECTION, PassiveLeakageSystem  # noqa: E402
from src import scales  # noqa: E402
from src.worlds import REMEMBERED_YEARS, world_named  # noqa: E402
from src.wow_signal_event import (WOW_ARRIVAL_GENERATION, WOW_RESPONSE_GENERATION,  # noqa: E402
                                  WOW_SOURCE_DISTANCE)

SPEC = ROOT / "spec" / "TimeSpec.lean"
TABLE = ROOT / "spec" / "time_table.csv"
SIGNAL_SPEC = ROOT / "spec" / "SignalSpec.lean"
SIGNAL_TABLE = ROOT / "spec" / "signal_table.csv"
NEIGHBOUR_SPEC = ROOT / "spec" / "NeighbourSpec.lean"
NEIGHBOUR_TABLE = ROOT / "spec" / "neighbour_table.csv"
SCALE_SPEC = ROOT / "spec" / "ScaleSpec.lean"
SCALE_TABLE = ROOT / "spec" / "scale_table.csv"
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
        leakage = PassiveLeakageSystem()
        engine = {
            "round_trip": lambda: system.get_round_trip_time(),
            "one_way": lambda: system.one_way_generations(),
            "fleet": lambda: program.attack_arrival_generation(system),
            "ark": lambda: ark_arrival_generation(0, system.distance),
            "launch_seen": lambda: system.launch_seen_years(),
            "all_clear": lambda: program.all_clear_years(system),
            "sail": lambda: leakage.calculate_travel_time(system.distance, "laser_sail"),
            "fusion": lambda: leakage.calculate_travel_time(system.distance, "fusion"),
            "slow_fleet": lambda: fleet_travel_generations(system.distance),
            "probe_report": lambda: probe_report_generations(system.distance),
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


class SignalTableTest(unittest.TestCase):
    """Earth's radio leakage against `spec/SignalSpec.lean`; the planets' light times are compared
    by the front end that draws them (`web/tests/unit/scene/home/scale.test.ts`)."""

    def _rows(self, rule):
        with SIGNAL_TABLE.open(encoding="utf-8", newline="") as handle:
            rows = [(int(row["at"]), int(row["value"])) for row in csv.DictReader(handle) if row["rule"] == rule]
        self.assertTrue(rows, rule)
        return rows

    def test_the_leakage_front(self):
        leakage = PassiveLeakageSystem()
        for year, light_years in self._rows("front"):
            self.assertEqual(leakage.leakage_front(year), light_years, year)

    def test_the_signal_fades_with_distance(self):
        leakage = PassiveLeakageSystem()
        for distance, faint in self._rows("faint"):
            chance = leakage.calculate_detection_probability(distance, 1977, 1.0)
            self.assertAlmostEqual(chance * faint, BASE_DETECTION * 100, places=9, msg=distance)

    def test_silence_is_heard_with_the_light_of_its_year(self):
        """Both sides of every distance at which the light-time in generations changes."""
        with TABLE.open(encoding="utf-8", newline="") as handle:
            rows = [(int(row["from_centi_ly"]), int(row["one_way"])) for row in csv.DictReader(handle)]
        for (centi, one_way), (end, _) in zip(rows, rows[1:] + [(LAST + 1, 0)]):
            for at in {centi, end - 1}:
                program = ContactProgram(seed=1, offline=True)
                program.generation = 7
                program._change_leakage(0.25)
                heard = []
                for program.generation in (7 + one_way - 1, 7 + one_way):
                    heard.append(program.leakage_heard_from(at / 100))
                self.assertEqual(heard, [1.0, 0.25], at)

    @unittest.skipUnless(shutil.which("lean"), "Lean is not installed")
    def test_the_signal_table_is_what_the_specification_prints(self):
        run = subprocess.run(["lean", "--run", str(SIGNAL_SPEC)], capture_output=True, text=True, timeout=300)
        self.assertEqual(run.returncode, 0, run.stderr + run.stdout[:500])
        self.assertEqual(run.stdout.split(), SIGNAL_TABLE.read_text(encoding="utf-8").split())


class NeighbourTableTest(unittest.TestCase):
    """The three worlds against `spec/NeighbourSpec.lean`: what the engine rolls on average over the
    whole catalogue, worked out rather than rolled."""

    @staticmethod
    def _arose():
        """Civilizations the crowded world has on average, living and dead."""
        return sum(BASE_CIV_CHANCE * habitability_weight(star.get("spectral_type")) * distance_prior(star["distance"])
                   for star in load_star_catalog())

    def test_the_quiet_worlds_have_as_many_as_births_and_lifetime_allow(self):
        with NEIGHBOUR_TABLE.open(encoding="utf-8", newline="") as handle:
            proved = {int(row["at"]): int(row["value"]) for row in csv.DictReader(handle) if row["rule"] == "neighbours"}
        for name in ("ancient", "rare"):
            with self.subTest(name):
                world = world_named(name)
                self.assertEqual(1000 * world.lifetime // world.birth_every, proved[world.lifetime])
                dead = REMEMBERED_YEARS / (world.lifetime + REMEMBERED_YEARS)
                living = self._arose() * world.share * (1 - dead)
                self.assertAlmostEqual(living * 1000 / proved[world.lifetime], 1, delta=0.05)

    def test_the_young_of_the_crowded_world_ask_for_its_births(self):
        """Of its living a quarter of nine tenths are 10 to 90 years old (`_roll_civilization`)."""
        ContactProgram(seed=7, offline=True)
        stars = [StarSystem(star["name"], star["distance"], star.get("spectral_type"))
                 for _ in range(300) for star in load_star_catalog()]
        living = [star for star in stars if star.has_civilization and not star.is_extinct]
        young = sum(star.civilization_age < 90 for star in living) / len(living)
        self.assertAlmostEqual(young, 0.9 * 0.25, delta=0.02)
        births_of_90_years = 90 / world_named("crowded").birth_every
        self.assertAlmostEqual(self._arose() * (1 - EXTINCT_AT_CREATION_CHANCE) * 0.9 * 0.25, births_of_90_years, delta=0.2)

    @unittest.skipUnless(shutil.which("lean"), "Lean is not installed")
    def test_the_neighbour_table_is_what_the_specification_prints(self):
        run = subprocess.run(["lean", "--run", str(NEIGHBOUR_SPEC)], capture_output=True, text=True, timeout=300)
        self.assertEqual(run.returncode, 0, run.stderr + run.stdout[:500])
        self.assertEqual(run.stdout.split(), NEIGHBOUR_TABLE.read_text(encoding="utf-8").split())


class ScaleTableTest(unittest.TestCase):
    """The two scales against `spec/ScaleSpec.lean`. No rule of the game uses them yet, so this
    comparison and the one in `web/tests/unit/core/scales.test.ts` are all that holds them."""

    COMPARED = {"rung_size", "quantum", "rung", "type_power", "kardashev", "heat"}

    def _rows(self, rule):
        self.assertIn(rule, self.COMPARED)
        with SCALE_TABLE.open(encoding="utf-8", newline="") as handle:
            rows = [(int(row["a"]), int(row["b"]), int(row["value"]))
                    for row in csv.DictReader(handle) if row["rule"] == rule]
        self.assertTrue(rows, rule)
        return rows

    def test_the_energy_of_a_quantum(self):
        for size, _, energy in self._rows("quantum"):
            self.assertEqual(scales.quantum_energy(size), energy, size)

    def test_barrows_rungs(self):
        self.assertEqual([(number, size) for number, _, size in self._rows("rung_size")],
                         [(number, size) for number, (_, size) in enumerate(scales.BARROW_RUNGS, 1)])
        for size, _, rung in self._rows("rung"):
            self.assertEqual(scales.barrow_rung(size), rung, size)

    def test_the_powers_of_kardashevs_types(self):
        for tenths, _, watts in self._rows("type_power"):
            self.assertEqual(scales.type_power(tenths), watts, tenths)

    def test_kardashevs_type_of_a_power(self):
        for watts, _, hundredths in self._rows("kardashev"):
            self.assertEqual(scales.kardashev_type(watts), hundredths, watts)

    def test_the_heat_of_thinking(self):
        for bits, milli_kelvin, heat in self._rows("heat"):
            self.assertEqual(scales.landauer_heat(bits, milli_kelvin), heat, (bits, milli_kelvin))

    def test_no_rule_of_the_table_is_left_out(self):
        with SCALE_TABLE.open(encoding="utf-8", newline="") as handle:
            self.assertEqual({row["rule"] for row in csv.DictReader(handle)}, self.COMPARED)

    def test_only_whole_numbers_are_taken(self):
        """Python and JavaScript divide alike only where nothing is negative, and a size is above nothing."""
        for wrong in (0, -1, 1.5, True, "16", None):
            for rule in (scales.quantum_energy, scales.barrow_rung):
                with self.subTest(rule=rule.__name__, wrong=wrong), self.assertRaises(ValueError):
                    rule(wrong)
        for wrong in (-1, 1.5, True, "16", None):
            for rule in (scales.type_power, scales.kardashev_type, lambda value: scales.landauer_heat(value, 300_000),
                         lambda value: scales.landauer_heat(1, value)):
                with self.subTest(rule=rule.__name__, wrong=wrong), self.assertRaises(ValueError):
                    rule(wrong)
        self.assertEqual((scales.kardashev_type(0), scales.landauer_heat(0, 0)), (0, 0))

    @unittest.skipUnless(shutil.which("lean"), "Lean is not installed")
    def test_the_scale_table_is_what_the_specification_prints(self):
        run = subprocess.run(["lean", "--run", str(SCALE_SPEC)], capture_output=True, text=True, timeout=300)
        self.assertEqual(run.returncode, 0, run.stderr + run.stdout[:500])
        self.assertEqual(run.stdout.split(), SCALE_TABLE.read_text(encoding="utf-8").split())


class RegistryTest(unittest.TestCase):
    @staticmethod
    def _resolve(reference):
        module, _, path = reference.partition(":")
        target = importlib.import_module(module)
        for name in path.split("."):
            target = getattr(target, name)
        return target

    def test_everything_the_registry_names_exists(self):
        source = "".join(spec.read_text(encoding="utf-8") for spec in (SPEC, SIGNAL_SPEC, NEIGHBOUR_SPEC, SCALE_SPEC))
        proved = set(re.findall(r"^theorem (\w+)", source, re.M))
        self.assertNotRegex(source, r"\b(sorry|axiom|admit|native_decide)\b")
        for rule in RULES:
            with self.subTest(rule=rule["rule"]):
                if rule["engine"]:      # the map's arithmetic lives in the front end
                    self.assertTrue(callable(self._resolve(rule["engine"])))
                self.assertTrue(callable(self._resolve(rule["test"])))
                self.assertLessEqual(set(rule["theorems"]), proved)
        self.assertEqual({t for rule in RULES for t in rule["theorems"]}, proved,
                         "a theorem that no rule uses")


if __name__ == "__main__":
    unittest.main()
