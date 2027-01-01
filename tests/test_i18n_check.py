"""`tools/i18n/check.py` (L1) on small trees built for the purpose: each rule must fire.

The real tree is not checked here. L1 on it is a command of its own
(`python tools/i18n/check.py`), green only once the engine's keys and the catalogue have met.
"""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("los_i18n_check", ROOT / "tools" / "i18n" / "check.py")
check_module = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check_module)

UI = 'const strings: Record<string, string> = {\n%s};\n\nexport default strings;\n'


def build(root: Path, en: dict, ru: dict, ui_en: dict, ui_ru: dict, code: str, python: str = "") -> None:
    (root / "data" / "i18n").mkdir(parents=True)
    (root / "web" / "src" / "i18n").mkdir(parents=True)
    (root / "web" / "src" / "ui").mkdir(parents=True)
    (root / "src").mkdir()
    (root / "data" / "i18n" / "en.json").write_text(json.dumps(en, ensure_ascii=False), encoding="utf-8")
    (root / "data" / "i18n" / "ru.json").write_text(json.dumps(ru, ensure_ascii=False), encoding="utf-8")
    for name, table in (("ui.en.ts", ui_en), ("ui.ru.ts", ui_ru)):
        lines = "".join(f"  {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)},\n" for k, v in table.items())
        (root / "web" / "src" / "i18n" / name).write_text(UI % lines, encoding="utf-8")
    (root / "web" / "src" / "ui" / "Screen.tsx").write_text(code, encoding="utf-8")
    (root / "src" / "engine.py").write_text(python, encoding="utf-8")


GOOD = dict(
    en={"dossier.reply_open": "{years, plural, one {A reply has been possible for # year.} "
                              "other {A reply has been possible for # years.}} Nothing yet.",
        "era.digital": "digital era"},
    ru={"dossier.reply_open": "{years, plural, one {Ответ возможен уже # год.} few {Ответ возможен уже # года.} "
                              "many {Ответ возможен уже # лет.} other {Ответ возможен уже # года.}} Пока ничего.",
        "era.digital": "цифровая эра"},
    ui_en={"status.year": "Year {year}", "dossier.distance": "{d} [[light_year|light-years]]"},
    ui_ru={"status.year": "{year} год", "dossier.distance": "{d} [[light_year|св. года]]"},
    code='t("status.year", { year }); tRich("dossier.distance", { d }); t("dossier.reply_open", { years });',
    python='summary = textkeys.text(f"era.{name}", english)\n',
)


class CheckTest(unittest.TestCase):
    def problems(self, **changes):
        tree = {key: (dict(value) if isinstance(value, dict) else value) for key, value in GOOD.items()}
        for key, value in changes.items():
            if isinstance(value, dict):
                tree[key].update(value)
            else:
                tree[key] = value
        with tempfile.TemporaryDirectory() as folder:
            build(Path(folder), **tree)
            return check_module.check(Path(folder))[0]

    def test_a_consistent_tree_passes(self):
        self.assertEqual(self.problems(), [])

    def test_a_used_key_with_no_string(self):
        found = self.problems(code=GOOD["code"] + ' t("status.missing");')
        self.assertTrue(any('"status.missing"' in p and "no en string" in p for p in found), found)
        self.assertTrue(any('"status.missing"' in p and "no ru string" in p for p in found), found)

    def test_a_key_missing_from_one_language(self):
        found = self.problems(ui_en={"status.director": "Director"}, code=GOOD["code"] + ' t("status.director");')
        self.assertTrue(any('"status.director" has no ru string' in p for p in found), found)

    def test_parameter_names_that_differ(self):
        found = self.problems(ui_ru={"status.year": "{god} год"})
        self.assertTrue(any('"status.year": parameters differ' in p for p in found), found)

    def test_a_russian_plural_without_all_four_categories(self):
        found = self.problems(ru={"dossier.reply_open": "{years, plural, one {# год} other {# года}}"})
        self.assertTrue(any("plural of {years} lacks few, many" in p for p in found), found)

    def test_an_unused_key(self):
        found = self.problems(ui_en={"status.orphan": "Orphan"}, ui_ru={"status.orphan": "Сирота"})
        self.assertTrue(any('"status.orphan" is not used anywhere' in p for p in found), found)

    def test_a_key_built_at_run_time_counts_as_used_through_its_pattern(self):
        found = self.problems(python="")
        self.assertTrue(any('"era.digital" is not used anywhere' in p for p in found), found)

    def test_a_string_that_does_not_parse(self):
        found = self.problems(ui_en={"status.year": "Year {year"})
        self.assertTrue(any('"status.year" does not parse' in p for p in found), found)

    def test_glossary_terms_that_differ(self):
        found = self.problems(ui_ru={"dossier.distance": "{d} св. года"})
        self.assertTrue(any('"dossier.distance": glossary terms differ' in p for p in found), found)

    def test_a_key_defined_in_two_tables(self):
        found = self.problems(en={"status.year": "Year {year}"}, ru={"status.year": "{year} год"})
        self.assertTrue(any('"status.year" (en) is defined in' in p for p in found), found)

    def test_a_format_the_front_end_does_not_have(self):
        found = self.problems(ui_en={"status.year": "Year {year, yaer}"})
        self.assertTrue(any('"status.year" does not parse' in p and "is not a format" in p for p in found), found)
        self.assertEqual(self.problems(ui_en={"status.year": "Year {year, year}"}), [])

    def test_a_key_lookup_under_a_prefix_no_key_has(self):
        found = self.problems(ui_en={"status.year": "Year {year, key, epoch.}"})
        self.assertTrue(any('"status.year" looks up "epoch.*" and no en key begins so' in p for p in found), found)
        self.assertEqual(self.problems(ui_en={"status.year": "Year {year, key, era.}"}), [])

    def test_a_key_pattern_handed_to_a_helper_counts_as_a_use(self):
        tree = dict(en={"tech.radio.name": "Radio"}, ru={"tech.radio.name": "Радио"})
        self.assertTrue(any('"tech.radio.name" is not used anywhere' in p for p in self.problems(**tree)))
        self.assertEqual(self.problems(code=GOOD["code"] + " firstKey([`tech.${tech.id}.name`]);", **tree), [])
        # Without a fixed first segment a template says nothing about which keys it reaches.
        found = self.problems(code=GOOD["code"] + " firstKey([`${family}.${id}.name`]);", **tree)
        self.assertTrue(any('"tech.radio.name" is not used anywhere' in p for p in found), found)

    def test_a_grammatical_form_of_a_star_may_exist_in_one_language(self):
        names = dict(en={"star.sirius": "Sirius"}, ru={"star.sirius": "Сириус", "star.sirius.gen": "Сириуса"})
        self.assertEqual(self.problems(**names), [])
        orphan = dict(en={}, ru={"star.sirius.gen": "Сириуса"})
        self.assertTrue(any('"star.sirius.gen" has no en string' in p for p in self.problems(**orphan)))


if __name__ == "__main__":
    unittest.main()
