"""
The catalogue against the game's own data (DEMO_PLAN 5.7, 5.8, 8.8): everything the engine can
name by an id has its words in English and in Russian.

What a machine can hold the Russian to is checked here: that it exists, reads the same
parameters, marks the same terms and keeps to its typography. Whether it reads like Russian is
for a person.
"""
import importlib.util
import json
import re
import sys
import unicodedata
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.attack_warning import ATTACK_TYPE_LABELS  # noqa: E402
from src.civ_timeline import CivilizationStage  # noqa: E402
from src.wow_signal_event import WOW_SOURCE_NAME  # noqa: E402


def _tool(name: str):
    spec = importlib.util.spec_from_file_location(f"los_i18n_{name}", ROOT / "tools" / "i18n" / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


l1 = _tool("check")
l5 = _tool("check_terms")

LANGS = ("en", "ru")
TRAITS = ("Cautious", "Bold", "Analytical", "Intuitive", "Diplomatic", "Direct", "Patient", "Efficient",
          "Visionary", "Traditional")
#: A catalogue designation is shown as written in every language and has no key.
DESIGNATION = re.compile(r"^(HD|GJ) \d+$|^TRAPPIST-1$")
CYRILLIC = re.compile(r"[А-Яа-яЁё]")
#: Russian strings that are a proper name kept in Latin script.
LATIN_IN_RUSSIAN = {"tech.breakthrough_listen", "tech.breakthrough_listen.name", "glossary.seti.title", "glossary.meti.title"}


def _json(*parts: str):
    return json.loads(ROOT.joinpath(*parts).read_text(encoding="utf-8"))


def star_key(name: str) -> str:
    """`starKey` of web/src/i18n/index.ts."""
    slug = unicodedata.normalize("NFKD", name)
    slug = "".join(ch for ch in slug if not unicodedata.combining(ch)).lower()
    return "star." + re.sub(r"[^a-z0-9]+", "_", slug).strip("_")


class CatalogueTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.table = {lang: _json("data", "i18n", f"{lang}.json") for lang in LANGS}
        cls.bank = {lang: {} for lang in LANGS}
        for lang in LANGS:
            for path in sorted((ROOT / "data" / "templates").glob(f"*.{lang}.json")):
                cls.bank[lang].update(json.loads(path.read_text(encoding="utf-8")))

    def assertBoth(self, key: str):
        for lang in LANGS:
            self.assertIn(key, self.table[lang], f"{key} has no {lang} string")
            self.assertTrue(self.table[lang][key].strip(), f"{key} is empty in {lang}")

    # ------------------------------------------------------------------ ids of the contract
    def test_every_technology_has_a_name_and_a_description(self):
        technologies = _json("data", "tech_tree.json")["technologies"]
        self.assertEqual(len(technologies), 45)
        for tech in technologies:
            self.assertBoth(f"tech.{tech['id']}.name")
            self.assertBoth(f"tech.{tech['id']}.description")
        known = {tech["id"] for tech in technologies} | {"context", "history", "locked"}
        for key in self.table["en"]:
            if key.startswith("tech."):
                self.assertIn(key.split(".")[1], known, f"{key} names no technology")
        for key in self.table["en"]:
            if key.startswith("tech.history."):
                self.assertIn(key.split(".")[2], known)

    def test_a_technology_description_keeps_the_numbers_of_the_rule(self):
        # The English was rewritten for plain words; the numbers of an effect must have survived.
        for tech in _json("data", "tech_tree.json")["technologies"]:
            wanted = set(re.findall(r"[+-]?\d+(?:\.\d+)?(?=%| RP| research points)", tech["description"]))
            for lang in LANGS:
                text = self.table[lang][f"tech.{tech['id']}.description"].replace(",", ".").replace("−", "-")
                for number in wanted:
                    # The sign may have become a word ("falls 0.2% less"); the figure may not change.
                    self.assertIn(number.lstrip("+-"), text, f"{tech['id']} ({lang}) lost {number}")

    def test_keys_the_engine_builds_at_run_time_cover_the_data(self):
        # `tech.history.<id>` and `fermi.answer.<kind>` are f-strings in the engine: L1 sees the
        # pattern, not which ids it will meet.
        for tech in _json("data", "tech_tree.json")["technologies"]:
            if tech.get("history"):
                self.assertBoth(f"tech.history.{tech['id']}")
        for kind in ("extinction_evidence", "dark_forest_evidence", "cooperation_evidence", "great_filter_evidence"):
            self.assertIn(f'"{kind}"', (ROOT / "src" / "legacy_of_stars_v3.py").read_text(encoding="utf-8"))
            self.assertBoth(f"fermi.answer.{kind}")

    def test_a_technology_has_one_name_under_both_of_its_keys(self):
        # `tech.<id>` is what an engine string looks up, `tech.<id>.name` what the sheet asks for.
        for tech in _json("data", "tech_tree.json")["technologies"]:
            for lang in LANGS:
                self.assertEqual(self.table[lang][f"tech.{tech['id']}"], self.table[lang][f"tech.{tech['id']}.name"])

    def test_every_name_a_director_can_have_is_in_both_languages(self):
        source = (ROOT / "src" / "legacy_of_stars_v3.py").read_text(encoding="utf-8")
        lists = re.findall(r"(?:first_names|last_names) = \[(.*?)\]", source, flags=re.S)
        self.assertEqual(len(lists), 2)
        names = [name for block in lists for name in re.findall(r'"([A-Za-z]+)"', block)]
        self.assertEqual(len(names), 32)
        self.assertIn('f"Dr. {', source)
        for token in ["Dr"] + names:
            key = f"person.{token.lower()}"
            self.assertBoth(key)
            self.assertRegex(self.table["ru"][key], CYRILLIC, key)
            if token != "Dr":
                self.assertEqual(self.table["en"][key], token)

    def test_every_doctrine_and_option_has_its_words(self):
        doctrines = [tech for tech in _json("data", "tech_tree.json")["technologies"] if tech.get("doctrine_choice")]
        self.assertEqual(len(doctrines), 2)
        for tech in doctrines:
            self.assertBoth(f"doctrine.{tech['id']}.name")
            self.assertBoth(f"doctrine.{tech['id']}.description")
            for index, _option in enumerate(tech["doctrine_choice"]["options"]):
                self.assertBoth(f"doctrine.{tech['id']}.option.{index}.name")
                self.assertBoth(f"doctrine.{tech['id']}.option.{index}.description")
                # A doctrine in force is known as `<technology id>.<option index>`.
                for lang in LANGS:
                    name = self.table[lang][f"doctrine.{tech['id']}.option.{index}.name"]
                    self.assertEqual(self.table[lang][f"doctrine.{tech['id']}.{index}"], name)
                    self.assertEqual(self.table[lang][f"doctrine.{tech['id']}.{index}.name"], name)

    def test_every_trait_stage_and_attack_type_has_its_words(self):
        source = (ROOT / "src" / "legacy_of_stars_v3.py").read_text(encoding="utf-8")
        for trait in TRAITS:
            self.assertIn(f'"{trait}"', source, f"the engine no longer has the trait {trait}")
            self.assertBoth(f"trait.{trait.lower()}")
            self.assertBoth(f"bank.trait.{trait.lower()}")
        self.assertBoth("bank.trait.hopeful")
        for stage in CivilizationStage:
            self.assertBoth(f"stage.{stage.name.lower()}")
        # L1 takes `trait.*` and `stage.*` as used (the engine sends the id, no code spells the
        # key), so here they are held to the ids there are: no more and no fewer.
        for lang in LANGS:
            self.assertEqual({key for key in self.table[lang] if key.startswith("trait.")},
                             {f"trait.{trait.lower()}" for trait in TRAITS})
            self.assertEqual({key for key in self.table[lang] if key.startswith("stage.")},
                             {f"stage.{stage.name.lower()}" for stage in CivilizationStage})
        for attack_type in ATTACK_TYPE_LABELS:
            self.assertBoth(f"attack.{attack_type}")
        for key in ("bank.duration.years", "format.year_bc"):
            self.assertBoth(key)
        for achievement in ("Silent Wisdom", "The Long Wait", "The WOW! Response", "The WOW! Reckoning",
                            "First Contact Network", "Survivor", "Answer to Fermi", "Archivist",
                            "Diplomatic Breakthrough", "Parents of the Stars"):
            self.assertIn(f'"{achievement}"', "".join(
                path.read_text(encoding="utf-8") for path in sorted((ROOT / "src").glob("*.py"))), achievement)
            identifier = "_".join("".join(ch if ch.isalnum() else " " for ch in achievement.lower()).split())
            self.assertBoth(f"achievement.{identifier}")

    def test_every_star_has_a_name_in_both_languages_or_is_a_designation(self):
        names = [star["name"] for star in _json("data", "star_catalog.json")["stars"]] + [WOW_SOURCE_NAME]
        self.assertEqual(len(names), 95)
        designations = [name for name in names if DESIGNATION.match(name)]
        self.assertEqual(len(designations), 13)
        for name in names:
            if DESIGNATION.match(name):
                self.assertNotIn(star_key(name), self.table["en"], f"{name} is a designation: shown as written")
                continue
            self.assertBoth(star_key(name))
            self.assertEqual(self.table["en"][star_key(name)], name)
            self.assertRegex(self.table["ru"][star_key(name)], CYRILLIC, name)

    def test_a_declined_star_name_keeps_the_name(self):
        forms = {key: text for key, text in self.table["ru"].items() if re.fullmatch(r"star\.[a-z0-9_]+\.gen", key)}
        self.assertGreater(len(forms), 30)
        for key, genitive in forms.items():
            name = self.table["ru"][key[:-len(".gen")]]
            self.assertNotEqual(genitive, name, key)
            # The genitive changes endings, not the name: it starts the same («Эта» - «Эты»)
            # and has as many words.
            self.assertEqual(genitive[:2].lower(), name[:2].lower(), key)
            self.assertEqual(len(genitive.split()), len(name.split()), key)
            # English does not decline a name: its form is the name itself.
            self.assertEqual(self.table["en"][key], self.table["en"][key[:-len(".gen")]])

    # ------------------------------------------------------------------ the Russian, as far as a machine can
    def test_russian_is_written_in_russian(self):
        for table in (self.table["ru"], self.bank["ru"]):
            for key, text in table.items():
                # A string that only arranges its parameters ("{n}. {text}") has no words to translate.
                if key in LATIN_IN_RUSSIAN or not re.search(r"[A-Za-zА-Яа-яЁё]", re.sub(r"\{[^{}]*\}", "", text)):
                    continue
                self.assertRegex(text, CYRILLIC, f"{key} has no Russian in it")

    def test_russian_typography(self):
        for table in (self.table["ru"], self.bank["ru"]):
            for key, text in table.items():
                self.assertNotIn('"', text, f"{key}: quotes are «ёлочки»")
                self.assertNotIn(" - ", text, f"{key}: a dash is —, not a hyphen")
                self.assertNotIn("...", text, f"{key}: an ellipsis is …")
                self.assertNotRegex(text, r"\d\.\d", f"{key}: the decimal separator is a comma")
                self.assertNotRegex(text, r"\d%", f"{key}: a space stands before %")

    def test_russian_addresses_the_player_in_lower_case(self):
        # «вы», never «Вы» inside a sentence: one form of address across the catalogue.
        for table in (self.table["ru"], self.bank["ru"]):
            for key, text in table.items():
                self.assertNotRegex(text, r"[а-яё,;:] В(ы|ас|ам|ами|аш|аша|аше|аши|ашу|ашего|ашей|ашим)\b", key)

    def test_russian_keeps_one_word_for_one_thing(self):
        # Words the catalogue decided against, each with the word it uses instead.
        banned = {"световых годов": "световых лет", "генерация": "поколение", "генерации": "поколения",
                  "очки исследования": "очки исследований", "радио-утечк": "радиоутечка",
                  "окно для ответа": "окно ответа", "смена директора": "передача поста"}
        for key, text in self.table["ru"].items():
            for word, instead in banned.items():
                self.assertNotIn(word, text.lower(), f"{key}: write «{instead}»")

    def test_no_text_says_what_the_science_review_forbids(self):
        # DEMO_PLAN 5.9: Earth is never invisible or undetectable; the speeds of fleets and arks
        # are an assumption and are never called realistic.
        forbidden = {"en": ("invisible", "undetectable", "realistic"),
                     "ru": ("невидим", "необнаружим", "реалистичн")}
        for lang in LANGS:
            for key, text in {**self.table[lang], **self.bank[lang]}.items():
                for phrase in forbidden[lang]:
                    self.assertNotIn(phrase, text.lower(), f"{key} ({lang})")

    # ------------------------------------------------------------------ the checks themselves
    def test_l1_finds_nothing_but_keys_that_wait_for_their_caller(self):
        problems, _summary = l1.check(ROOT)
        other = [problem for problem in problems if "is not used anywhere" not in problem]
        # A key no code names yet is settled on the merged tree, where the interface and the
        # engine have met the catalogue; everything else must hold on every tree.
        self.assertEqual(other, [])

    def test_l5_passes(self):
        problems, _notes, _summary = l5.check(ROOT)
        self.assertEqual(problems, [])

    def test_the_glossary_explains_what_the_plan_names(self):
        ids = {entry["id"] for entry in _json("data", "i18n", "glossary.json")}
        for wanted in ("light_year", "spectral_type", "observed_as_of", "all_clear", "inferred", "doctrine",
                       "integration", "fermi_evidence", "leakage", "seti", "wow_signal", "hertz"):
            self.assertIn(wanted, ids)


if __name__ == "__main__":
    unittest.main()
