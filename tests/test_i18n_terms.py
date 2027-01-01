"""`tools/i18n/check_terms.py` (L5) on small trees built for the purpose: each rule must fire.

The real glossary is not judged here: `python tools/i18n/check_terms.py` is a command of its own.
"""
import contextlib
import copy
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("los_i18n_check_terms", ROOT / "tools" / "i18n" / "check_terms.py")
terms_module = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(terms_module)

UI = 'const strings: Record<string, string> = {\n%s};\n\nexport default strings;\n'


def build(root: Path, en: dict, ru: dict, ui_en: dict, ui_ru: dict, glossary, abbreviations) -> None:
    (root / "data" / "i18n").mkdir(parents=True)
    (root / "web" / "src" / "i18n").mkdir(parents=True)
    (root / "tools" / "i18n").mkdir(parents=True)
    for name, table in (("en.json", en), ("ru.json", ru), ("glossary.json", glossary)):
        text = table if isinstance(table, str) else json.dumps(table, ensure_ascii=False)
        (root / "data" / "i18n" / name).write_text(text, encoding="utf-8")
    for name, table in (("ui.en.ts", ui_en), ("ui.ru.ts", ui_ru)):
        lines = "".join(f"  {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)},\n" for k, v in table.items())
        (root / "web" / "src" / "i18n" / name).write_text(UI % lines, encoding="utf-8")
    if abbreviations is not None:
        text = abbreviations if isinstance(abbreviations, str) else json.dumps(abbreviations, ensure_ascii=False)
        (root / "tools" / "i18n" / "abbreviations.json").write_text(text, encoding="utf-8")


GOOD = dict(
    en={
        "glossary.light_year.title": "Light-year (ly)",
        "glossary.light_year.text": "The distance light covers in a year. A signal to a star 12 ly away takes 12 years.",
        "glossary.action_points.title": "Action points (AP)",
        "glossary.action_points.text": "What one director can get done in 25 years.",
        "glossary.speed_of_light.title": "The speed of light (c)",
        "glossary.speed_of_light.text": "Nothing travels faster. A fleet at 0.1 c needs ten years per light-year.",
        "relay.shout": "THEY ARE LISTENING. Signal 6EQUJ5, TRAPPIST-1.",
    },
    ru={
        "glossary.light_year.title": "Световой год (св. г.)",
        "glossary.light_year.text": "Расстояние, которое свет проходит за год.",
        "glossary.action_points.title": "Очки действий (ОД)",
        "glossary.action_points.text": "Сколько успевает один директор за 25 лет.",
        "glossary.speed_of_light.title": "Скорость света (c)",
        "glossary.speed_of_light.text": "Быстрее не движется ничто. Флоту на 0,1 c нужно десять лет на световой год.",
        "relay.shout": "ОНИ СЛУШАЮТ. Сигнал 6EQUJ5, TRAPPIST-1.",
    },
    ui_en={
        "dossier.distance": "{d, number, 1} [[light_year|ly]] from Earth",
        "status.points": "{n, plural, one {# [[action_points|action point]]} other {# [[action_points|action points]]}}",
        "scene.caption.distance": "{d, number, 1} ly",
    },
    ui_ru={
        "dossier.distance": "{d, number, 1} [[light_year|св. г.]] от Земли",
        "status.points": "{n, plural, one {# [[action_points|очко действий]]} few {# [[action_points|очка действий]]} "
                         "many {# [[action_points|очков действий]]} other {# [[action_points|очка действий]]}}",
        "scene.caption.distance": "{d, number, 1} св. г.",
    },
    glossary=[
        {"id": "light_year", "forms": {"en": ["light-year", "light-years", "ly"], "ru": ["световой год", "св. г."]},
         "title": "glossary.light_year.title", "text": "glossary.light_year.text"},
        {"id": "action_points", "forms": {"en": ["action points", "AP"], "ru": ["очки действий", "ОД"]},
         "title": "glossary.action_points.title", "text": "glossary.action_points.text"},
        {"id": "speed_of_light", "forms": {"en": ["speed of light", "c"], "ru": ["скорость света", "c"]},
         "title": "glossary.speed_of_light.title", "text": "glossary.speed_of_light.text"},
    ],
    abbreviations={
        "abbreviations": {"en": {"ly": "light_year", "AP": "action_points", "c": "speed_of_light"},
                          "ru": {"св. г.": "light_year", "ОД": "action_points", "c": "speed_of_light"}},
        "words": {"en": ["THEY", "ARE", "LISTENING", "TRAPPIST"], "ru": ["ОНИ", "СЛУШАЮТ", "TRAPPIST"]},
        "scene_captions": {"scene.caption.*": ["light_year"]},
    },
)


class TermsCheckTest(unittest.TestCase):
    def run_check(self, **changes):
        """`(problems, notes, summary)` for the good tree with `changes` laid over it.

        A dict is merged into the table of the same name; anything else replaces it.
        """
        tree = copy.deepcopy(GOOD)
        for key, value in changes.items():
            if isinstance(value, dict) and isinstance(tree[key], dict) and key != "abbreviations":
                tree[key].update(value)
            else:
                tree[key] = value
        with tempfile.TemporaryDirectory() as folder:
            build(Path(folder), **tree)
            return terms_module.check(Path(folder))

    def problems(self, **changes):
        return self.run_check(**changes)[0]

    def assertOneProblem(self, problems, *needles):
        self.assertEqual(len(problems), 1, problems)
        for needle in needles:
            self.assertIn(needle, problems[0])

    def test_a_consistent_tree_passes(self):
        problems, notes, summary = self.run_check()
        self.assertEqual(problems, [])
        self.assertIn("3 glossary entries", summary)
        # speed_of_light is marked by no string, but it explains "c": that is a use.
        self.assertEqual(notes, [])

    def test_an_unknown_term_id_is_reported(self):
        problems = self.problems(ui_en={"dossier.seen": "[[observed_as_of|Observed as of]] {year}"},
                                 ui_ru={"dossier.seen": "[[observed_as_of|Наблюдается на]] {year}"})
        self.assertEqual(len(problems), 2, problems)
        self.assertTrue(all("[[observed_as_of|...]] names no glossary entry" in problem for problem in problems))
        self.assertTrue(any("(en, web/src/i18n/ui.en.ts)" in problem for problem in problems))
        self.assertTrue(any("(ru, web/src/i18n/ui.ru.ts)" in problem for problem in problems))

    def test_an_entry_without_russian_forms_is_reported(self):
        glossary = copy.deepcopy(GOOD["glossary"])
        glossary[1]["forms"] = {"en": ["action points"], "ru": []}
        problems = self.problems(glossary=glossary)
        self.assertTrue(any('"action_points" has no ru forms' in problem for problem in problems), problems)
        missing = copy.deepcopy(GOOD["glossary"])
        del missing[0]["forms"]["ru"]
        self.assertTrue(any('"light_year" has no ru forms' in problem for problem in self.problems(glossary=missing)))

    def test_a_title_without_a_russian_string_is_reported(self):
        tree = copy.deepcopy(GOOD)
        del tree["ru"]["glossary.action_points.title"]
        with tempfile.TemporaryDirectory() as folder:
            build(Path(folder), **tree)
            problems = terms_module.check(Path(folder))[0]
        self.assertOneProblem(problems, '"action_points" title "glossary.action_points.title" has no ru string')

    def test_a_broken_glossary_is_reported(self):
        self.assertTrue(any("not valid JSON" in problem for problem in self.problems(glossary="[{")))
        self.assertTrue(any("must be a list" in problem for problem in self.problems(glossary={"id": "x"})))
        twice = copy.deepcopy(GOOD["glossary"]) + [copy.deepcopy(GOOD["glossary"][0])]
        self.assertTrue(any('"light_year" is defined twice' in problem for problem in self.problems(glossary=twice)))
        bad_id = copy.deepcopy(GOOD["glossary"])
        bad_id[0]["id"] = "Light Year"
        self.assertTrue(any("has no id of the form" in problem for problem in self.problems(glossary=bad_id)))

    def test_an_unmarked_ly_is_reported(self):
        problems = self.problems(ui_en={"dossier.far": "Vega is 25 ly away."}, ui_ru={"dossier.far": "До Веги 25 световых лет."})
        self.assertOneProblem(problems, '"dossier.far" (en, web/src/i18n/ui.en.ts)', '"ly" is not explained',
                              "mark it [[light_year|...]] or use the plain word")

    def test_ly_inside_a_word_is_not_an_abbreviation(self):
        self.assertEqual(self.problems(ui_en={"note": "Only the family replied, slowly."},
                                       ui_ru={"note": "Ответила только семья."}), [])

    def test_an_unmarked_russian_abbreviation_is_reported(self):
        problems = self.problems(ui_en={"status.left": "{n} action points left"}, ui_ru={"status.left": "Осталось {n} ОД"})
        self.assertOneProblem(problems, '"status.left" (ru, web/src/i18n/ui.ru.ts)', '"ОД" is not explained',
                              "[[action_points|...]]")

    def test_the_russian_light_year_abbreviation_is_found_with_any_spacing(self):
        for spelling in ("св. г.", "св.\u00a0г.", "св.г."):
            problems = self.problems(ui_en={"far": "Far."}, ui_ru={"far": f"До звезды 25 {spelling}"})
            self.assertOneProblem(problems, '"св. г." is not explained')
        marked = self.problems(ui_en={"far": "Far."}, ui_ru={"far": "До звезды 25 [[light_year|св.\u00a0г.]]"})
        self.assertEqual(marked, [])

    def test_an_unmarked_run_of_capitals_is_reported(self):
        problems = self.problems(ui_en={"tech.cost": "Costs {n} RP"}, ui_ru={"tech.cost": "Стоит {n} очков исследований"})
        self.assertOneProblem(problems, '"tech.cost" (en', '"RP" is not explained', "no glossary entry has this form",
                              'list it under "words"')

    def test_c_after_a_number_is_an_abbreviation_and_the_letter_is_not(self):
        for text in ("The fleet travels at 0.1 c.", "The fleet travels at 0.1c.", "The fleet travels at {speed} c."):
            problems = self.problems(ui_en={"fleet.speed": text}, ui_ru={"fleet.speed": "Флот идёт на десятой доле скорости света."})
            self.assertOneProblem(problems, '"fleet.speed" (en', '"c" is not explained', "[[speed_of_light|...]]")
        problems = self.problems(ui_en={"fleet.speed": "Speed."}, ui_ru={"fleet.speed": "Флот идёт на 0,1 c."})
        self.assertOneProblem(problems, '"fleet.speed" (ru', '"c" is not explained')
        quiet = self.problems(ui_en={"note": "Section c of plan 9 came back; 2 cats and a concert."},
                              ui_ru={"note": "Раздел c плана 9."})
        self.assertEqual(quiet, [])

    def test_marked_once_in_the_string_is_enough(self):
        text_en = "A reply needs [[light_year|4.2 ly]] each way; a fleet covers 1 ly in ten years."
        text_ru = "Ответу нужно [[light_year|4,2 св. г.]] в каждую сторону; флот проходит 1 св. г. за десять лет."
        self.assertEqual(self.problems(ui_en={"help.fleet": text_en}, ui_ru={"help.fleet": text_ru}), [])

    def test_a_mark_by_the_wrong_term_does_not_explain(self):
        problems = self.problems(ui_en={"dossier.far": "[[action_points|25 ly]] away"},
                                 ui_ru={"dossier.far": "В 25 световых годах"})
        self.assertOneProblem(problems, '"ly" is not explained', "[[light_year|...]]")

    def test_a_listed_word_in_capitals_passes_and_an_unlisted_one_does_not(self):
        self.assertEqual(self.problems(), [])                     # THEY ARE LISTENING is in the good tree
        problems = self.problems(en={"relay.shout": "THEY ARE WATCHING."}, ru={"relay.shout": "ОНИ СЛУШАЮТ."})
        self.assertOneProblem(problems, '"relay.shout" (en, data/i18n/en.json)', '"WATCHING" is not explained')

    def test_a_listed_scene_caption_passes_and_an_unlisted_one_does_not(self):
        self.assertEqual(self.problems(), [])                     # scene.caption.distance is in the good tree
        problems = self.problems(ui_en={"map.legend": "rings every 5 ly"}, ui_ru={"map.legend": "кольца через 5 световых лет"})
        self.assertOneProblem(problems, '"map.legend" (en', '"ly" is not explained')
        other_term = copy.deepcopy(GOOD["abbreviations"])
        other_term["scene_captions"] = {"scene.caption.*": ["action_points"]}
        problems = self.problems(abbreviations=other_term)
        self.assertEqual(len(problems), 2, problems)              # the caption, in English and in Russian
        self.assertTrue(all('"scene.caption.distance"' in problem for problem in problems))

    def test_an_abbreviation_inside_a_plural_branch_is_found(self):
        en = "{n, plural, one {# AP left} other {# AP left}}"
        ru = "{n, plural, one {Осталось # очко} few {Осталось # очка} many {Осталось # очков} other {Осталось # очка}}"
        problems = self.problems(ui_en={"status.left": en}, ui_ru={"status.left": ru})
        self.assertOneProblem(problems, '"status.left" (en', '"AP" is not explained', "[[action_points|...]]")

    def test_an_entry_may_spell_out_its_own_abbreviation_and_no_other(self):
        self.assertEqual(self.problems(), [])                     # "Light-year (ly)" and "12 ly" in its own text
        problems = self.problems(en={"glossary.action_points.text": "What a director can do; a star 12 ly away costs more."})
        self.assertOneProblem(problems, '"glossary.action_points.text" (en', '"ly" is not explained')

    def test_the_abbreviation_list_is_checked_against_the_glossary(self):
        listed = copy.deepcopy(GOOD["abbreviations"])
        listed["abbreviations"]["en"]["GHz"] = "ghz"
        self.assertOneProblem(self.problems(abbreviations=listed), '"GHz" (en) is explained by "ghz", which is not in the glossary')
        listed = copy.deepcopy(GOOD["abbreviations"])
        listed["abbreviations"]["ru"]["ОИ"] = "action_points"
        self.assertOneProblem(self.problems(abbreviations=listed), '"ОИ" (ru) is not among the ru forms of "action_points"')
        listed = copy.deepcopy(GOOD["abbreviations"])
        listed["scene_captions"]["scene.caption.*"] = ["light_year", "reach"]
        self.assertOneProblem(self.problems(abbreviations=listed), 'scene_captions "scene.caption.*" names "reach"')
        self.assertTrue(any("abbreviations.json: missing" in problem for problem in self.problems(abbreviations=None)))
        self.assertTrue(any("not valid JSON" in problem for problem in self.problems(abbreviations="{")))

    def test_notes_are_counted_and_do_not_fail(self):
        glossary = copy.deepcopy(GOOD["glossary"]) + [
            {"id": "doctrine", "forms": {"en": ["doctrine"], "ru": ["доктрина"]},
             "title": "glossary.doctrine.title", "text": "glossary.doctrine.text"}]
        listed = copy.deepcopy(GOOD["abbreviations"])
        listed["scene_captions"]["home.caption.*"] = ["light_year"]
        problems, notes, summary = self.run_check(
            glossary=glossary, abbreviations=listed,
            en={"glossary.doctrine.title": "Doctrine", "glossary.doctrine.text": "A standing rule a director sets."},
            ru={"glossary.doctrine.title": "Доктрина", "glossary.doctrine.text": "Постоянное правило, которое задаёт директор."})
        self.assertEqual(problems, [])
        self.assertEqual(len(notes), 2, notes)
        self.assertTrue(any('"doctrine" is marked by no string' in note for note in notes))
        self.assertTrue(any('"home.caption.*" matches no key' in note for note in notes))
        self.assertIn("1 entries no string marks, 1 scene-caption patterns match no key", summary)

    def test_the_command_exits_1_on_a_problem_and_0_without(self):
        said = io.StringIO()
        with tempfile.TemporaryDirectory() as folder, contextlib.redirect_stdout(said):
            build(Path(folder), **copy.deepcopy(GOOD))
            self.assertEqual(terms_module.main(["--root", folder]), 0)
        self.assertTrue(said.getvalue().startswith("L5 OK: 3 glossary entries"), said.getvalue())
        tree = copy.deepcopy(GOOD)
        tree["ui_en"]["dossier.far"] = "25 ly away"
        tree["ui_ru"]["dossier.far"] = "В 25 световых годах"
        said = io.StringIO()
        with tempfile.TemporaryDirectory() as folder, contextlib.redirect_stdout(said):
            build(Path(folder), **tree)
            self.assertEqual(terms_module.main(["--root", folder]), 1)
        lines = said.getvalue().splitlines()
        self.assertTrue(lines[0].startswith('L5: "dossier.far" (en'), lines)
        self.assertTrue(lines[-1].startswith("L5 FAILED: 1 problem(s)"), lines)


class FlattenTest(unittest.TestCase):
    def test_a_string_becomes_runs_with_their_terms(self):
        runs, marks = terms_module.flatten("{n, plural, one {# [[ap|point]]} other {# points}} at {d} [[ly|ly]]")
        self.assertEqual(marks, ["ap", "ly"])
        value = terms_module.VALUE
        self.assertEqual([run.text for run in runs], [f"{value} at {value} ly", f"{value} point", f"{value} points"])
        self.assertEqual(runs[0].terms[-2:], ["ly", "ly"])
        self.assertEqual(set(runs[1].terms[2:]), {"ap"})

    def test_a_string_that_does_not_parse_raises(self):
        for bad in ("{n, plural, one {x}", "[[ly|ly", "a } b", "[[|x]]"):
            with self.assertRaises(ValueError, msg=bad):
                terms_module.flatten(bad)


if __name__ == "__main__":
    unittest.main()
