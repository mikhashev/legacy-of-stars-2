"""
L5, the terms check (DEMO_PLAN 5.8): no player meets an unexplained term or abbreviation.

    python tools/i18n/check_terms.py            exit 0 when every rule below holds
    python tools/i18n/check_terms.py --root D   the same, for a tree rooted at D (the tests use it)
    python tools/i18n/check_terms.py --notes    also print what is counted but is not a failure

The glossary is `data/i18n/glossary.json`: a list of `{id, forms: {en: [...], ru: [...]}, title,
text}`, where `title` and `text` are catalogue keys.  A string marks a term as
`[[id|shown text]]`.  It fails when
  - the glossary does not parse, an id is empty, repeated or not `[a-z0-9_]+`, an entry lacks
    the forms of a language, or its `title` or `text` has no string in some language;
  - a `[[id|` in any catalogue string names no glossary entry;
  - an abbreviation stands in a string unexplained.

What an abbreviation is, in the strings of one language (every table L1 reads, bank texts
included):
  - an entry of `tools/i18n/abbreviations.json` for that language, as a whole token ("ly",
    "GHz", "св. г." with any spacing); a one-letter entry such as "c" only after a number;
  - two or more capital letters in a row, Latin or Cyrillic, unless the run is listed under
    `words` as a word written in capitals.
An abbreviation is explained when
  - it stands inside `[[id|...]]` and that entry's forms for the language include it; or
  - the same string marks it that way somewhere else (one gesture away is enough in a sentence); or
  - the string's key matches a `scene_captions` pattern that lists the entry which explains it
    (the scene cannot draw an underline; the dossier of the same star repeats the term); or
  - the string is the `title` or `text` of the very entry that has it among its forms.

`abbreviations.json`:
    {"abbreviations": {"en": {"ly": "light_year", ...}, "ru": {"св. г.": "light_year", ...}},
     "words": {"en": ["WOW", ...], "ru": [...]},
     "scene_captions": {"<key or fnmatch pattern>": ["light_year", ...]}}
Every abbreviation names the glossary entry that explains it, and must be among that entry's
forms.  That a scene caption's term really is repeated in the dossier is not something this
check can see; the list is a statement someone made and a reviewer can read.  A string that is
only ever inserted into other strings as plain text (`format.year_bc`, a year before our era)
cannot carry a mark either and is listed the same way.
"""
import argparse
import fnmatch
import importlib.util
import json
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Pattern, Set, Tuple

_spec = importlib.util.spec_from_file_location("los_i18n_check", Path(__file__).with_name("check.py"))
l1 = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(l1)

LANGS = l1.LANGS
ID = re.compile(r"[a-z0-9_]+")
#: Stands in the flattened text for a value the engine supplies.  It is a private-use
#: character: a number as far as "0.1 c" is concerned, and never part of a word.
VALUE = "\ue000"
SPACE = "[\\s\u00a0\u202f\u2009]"
CAPITALS = re.compile(r"\b[A-ZА-ЯЁ]{2,}\b")


def spelled(form: str) -> str:
    """A form with its spacing made plain, so "св.\u00a0г." and "св. г." are one spelling."""
    return " ".join(form.replace("\u00a0", " ").replace("\u202f", " ").replace("\u2009", " ").split())


# ----------------------------------------------------------------------- reading a string
class Run:
    """Text a reader sees in one stretch, and for each character the term it is shown under."""

    def __init__(self) -> None:
        self.chars: List[str] = []
        self.terms: List[Optional[str]] = []

    def add(self, char: str, term: Optional[str]) -> None:
        self.chars.append(char)
        self.terms.append(term)

    @property
    def text(self) -> str:
        return "".join(self.chars)


def flatten(source: str) -> Tuple[List[Run], List[str]]:
    """The literal text of a catalogue string, and the term ids it marks.

    The format is the one of `web/src/i18n/index.ts`.  The top level is one run; each branch
    of a plural or select is a run of its own, since only one of them is ever shown.  A
    parameter, and a whole plural or select where it stands in the outer text, becomes `VALUE`.
    Raises ValueError on a string that does not parse.
    """
    runs: List[Run] = [Run()]
    marks: List[str] = []
    at = 0

    def fail(what: str) -> None:
        raise ValueError(f"{what} at {at}")

    def read_until(stops: str) -> str:
        nonlocal at
        start = at
        while at < len(source) and source[at] not in stops:
            at += 1
        if at >= len(source):
            fail(f"expected one of '{stops}'")
        return source[start:at]

    def skip_space() -> None:
        nonlocal at
        while at < len(source) and source[at].isspace():
            at += 1

    def argument(run: Run, term: Optional[str]) -> None:
        nonlocal at
        at += 1
        if not read_until(",}").strip():
            fail("a parameter has no name")
        if source[at] == ",":
            at += 1
            kind = read_until(",}").strip()
            if kind in ("plural", "select"):
                if source[at] != ",":
                    fail(f"{kind} needs its cases")
                at += 1
                while True:
                    skip_space()
                    if at >= len(source):
                        fail("expected '}'")
                    if source[at] == "}":
                        break
                    start = at
                    while at < len(source) and not source[at].isspace() and source[at] not in "{}":
                        at += 1
                    selector = source[start:at]
                    skip_space()
                    if not selector or at >= len(source) or source[at] != "{":
                        fail("expected a case such as other {...}")
                    at += 1
                    branch = Run()
                    runs.append(branch)
                    nodes("}", branch, term, kind == "plural")
                    at += 1
            elif source[at] == ",":
                at += 1
                read_until("}")
        at += 1
        run.add(VALUE, term)

    def marked_term(run: Run, term: Optional[str], in_plural: bool) -> None:
        nonlocal at
        at += 2
        term_id = read_until("|]").strip()
        if source[at] != "|" or not term_id:
            fail("a term is written [[id|shown text]]")
        at += 1
        marks.append(term_id)
        # A term inside a term is drawn as the outer one (index.ts does the same).
        nodes("]]", run, term or term_id, in_plural)
        at += 2

    def nodes(until: Optional[str], run: Run, term: Optional[str], in_plural: bool) -> None:
        nonlocal at
        while True:
            if at >= len(source):
                if until is not None:
                    fail(f"expected '{until}'")
                return
            if until is not None and source.startswith(until, at):
                return
            char = source[at]
            if char == "{":
                argument(run, term)
            elif char == "}":
                fail("unexpected '}'")
            elif source.startswith("[[", at):
                marked_term(run, term, in_plural)
            elif char == "#" and in_plural:
                run.add(VALUE, term)
                at += 1
            else:
                run.add(char, term)
                at += 1

    nodes(None, runs[0], None, False)
    return runs, marks


def abbreviation_pattern(abbreviation: str) -> Pattern[str]:
    """Finds a listed abbreviation as a token of its own; the match is in group `abbr`."""
    body = f"{SPACE}*".join(re.escape(part) for part in abbreviation.split())
    # "ly" is not found in "only", nor "AP" in "APPLE"; "св. г." ends in a full stop and needs no such guard.
    after = r"(?![^\W_])" if abbreviation[-1].isalnum() else ""
    if len(abbreviation) == 1:
        # One letter is a unit only after a number: "0.1c", "0,1 c", "{speed} c".
        before = f"(?:(?<=[\\d{VALUE}])|(?<=[\\d{VALUE}]{SPACE}))"
    else:
        before = r"(?<![^\W\d_])"
    return re.compile(f"{before}(?P<abbr>{body}){after}")


def occurrences(text: str, patterns: Dict[str, Pattern[str]], words: Set[str]) -> List[Tuple[int, int, str]]:
    """`(start, end, abbreviation)` for every abbreviation in `text`, the longer one where two overlap."""
    found: List[Tuple[int, int, str]] = []
    for abbreviation, pattern in patterns.items():
        found += [(match.start("abbr"), match.end("abbr"), abbreviation) for match in pattern.finditer(text)]
    found += [(match.start(), match.end(), match.group()) for match in CAPITALS.finditer(text)
              if match.group() not in words]
    found.sort(key=lambda item: (item[0], item[0] - item[1]))
    kept: List[Tuple[int, int, str]] = []
    for start, end, abbreviation in found:
        if not any(known[0] <= start and end <= known[1] for known in kept):
            kept.append((start, end, abbreviation))
    return kept


# ----------------------------------------------------------------------- the two data files
class Glossary:
    def __init__(self) -> None:
        self.ids: List[str] = []
        #: lang -> id -> the entry's forms, spacing made plain
        self.forms: Dict[str, Dict[str, Set[str]]] = {lang: {} for lang in LANGS}
        #: catalogue key -> the ids of the entries it is the title or text of
        self.own_keys: Dict[str, Set[str]] = {}

    def explains(self, term_id: Optional[str], abbreviation: str, lang: str) -> bool:
        return term_id is not None and spelled(abbreviation) in self.forms[lang].get(term_id, ())

    def entry_with_form(self, abbreviation: str, lang: str) -> Optional[str]:
        return next((term_id for term_id in self.ids if self.explains(term_id, abbreviation, lang)), None)


def read_glossary(root: Path, catalogue: Any, problems: Any) -> Glossary:
    glossary = Glossary()
    shown = "data/i18n/glossary.json"
    path = root / "data" / "i18n" / "glossary.json"
    if not path.exists():
        problems.add(f"{shown}: missing")
        return glossary
    try:
        entries = json.loads(path.read_text(encoding="utf-8"))
    except ValueError as exc:
        problems.add(f"{shown}: not valid JSON ({exc})")
        return glossary
    if not isinstance(entries, list):
        problems.add(f"{shown}: must be a list of entries")
        return glossary
    for index, entry in enumerate(entries):
        term_id = entry.get("id") if isinstance(entry, dict) else None
        if not isinstance(term_id, str) or not ID.fullmatch(term_id):
            problems.add(f"{shown}: entry {index} has no id of the form [a-z0-9_]+")
            continue
        if term_id in glossary.ids:
            problems.add(f"{shown}: \"{term_id}\" is defined twice")
            continue
        glossary.ids.append(term_id)
        forms = entry.get("forms") if isinstance(entry.get("forms"), dict) else {}
        for lang in LANGS:
            listed = forms.get(lang)
            if (not isinstance(listed, list) or not listed
                    or any(not isinstance(form, str) or not form.strip() for form in listed)):
                problems.add(f"{shown}: \"{term_id}\" has no {lang} forms (a non-empty list of spellings)")
                continue
            glossary.forms[lang][term_id] = {spelled(form) for form in listed}
        for field in ("title", "text"):
            key = entry.get(field)
            if not isinstance(key, str) or not key:
                problems.add(f"{shown}: \"{term_id}\" has no {field} (a catalogue key)")
                continue
            glossary.own_keys.setdefault(key, set()).add(term_id)
            for lang in LANGS:
                if key not in catalogue.strings[lang]:
                    problems.add(f"{shown}: \"{term_id}\" {field} \"{key}\" has no {lang} string")
    return glossary


class Abbreviations:
    def __init__(self) -> None:
        self.explained_by: Dict[str, Dict[str, str]] = {lang: {} for lang in LANGS}
        self.words: Dict[str, Set[str]] = {lang: set() for lang in LANGS}
        self.scene_captions: Dict[str, List[str]] = {}


def read_abbreviations(root: Path, glossary: Glossary, problems: Any) -> Abbreviations:
    found = Abbreviations()
    shown = "tools/i18n/abbreviations.json"
    path = root / "tools" / "i18n" / "abbreviations.json"
    if not path.exists():
        problems.add(f"{shown}: missing")
        return found
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except ValueError as exc:
        problems.add(f"{shown}: not valid JSON ({exc})")
        return found
    listed = data.get("abbreviations") if isinstance(data, dict) else None
    words = data.get("words", {}) if isinstance(data, dict) else None
    captions = data.get("scene_captions", {}) if isinstance(data, dict) else None
    if not isinstance(listed, dict) or not isinstance(words, dict) or not isinstance(captions, dict):
        problems.add(f"{shown}: needs \"abbreviations\" and may have \"words\" and \"scene_captions\", each an object")
        return found
    for lang in LANGS:
        table = listed.get(lang, {})
        if not isinstance(table, dict) or any(not isinstance(v, str) or not k.strip() for k, v in table.items()):
            problems.add(f"{shown}: abbreviations.{lang} must map each abbreviation to a glossary id")
            continue
        for abbreviation, term_id in table.items():
            found.explained_by[lang][abbreviation] = term_id
            if term_id not in glossary.ids:
                problems.add(f"{shown}: \"{abbreviation}\" ({lang}) is explained by \"{term_id}\", "
                             f"which is not in the glossary")
            elif not glossary.explains(term_id, abbreviation, lang):
                problems.add(f"{shown}: \"{abbreviation}\" ({lang}) is not among the {lang} forms of \"{term_id}\"")
        capitals = words.get(lang, [])
        if not isinstance(capitals, list) or any(not isinstance(word, str) for word in capitals):
            problems.add(f"{shown}: words.{lang} must be a list of words")
            continue
        found.words[lang] = set(capitals)
    for pattern, term_ids in captions.items():
        if not isinstance(term_ids, list) or any(not isinstance(term_id, str) for term_id in term_ids):
            problems.add(f"{shown}: scene_captions \"{pattern}\" must list glossary ids")
            continue
        found.scene_captions[pattern] = term_ids
        for term_id in term_ids:
            if term_id not in glossary.ids:
                problems.add(f"{shown}: scene_captions \"{pattern}\" names \"{term_id}\", which is not in the glossary")
    return found


# ----------------------------------------------------------------------- the rules
def check(root: Path) -> Tuple[List[str], List[str], str]:
    """`(problems, notes, summary)`; notes are counted and never fail the check."""
    problems = l1.Problems()
    notes: List[str] = []
    catalogue = l1.load_catalogue(root, problems)
    glossary = read_glossary(root, catalogue, problems)
    listed = read_abbreviations(root, glossary, problems)

    marked_ids: Set[str] = set()
    counts = {"strings": 0, "marks": 0, "uses": 0, "marked": 0, "captions": 0, "own": 0}
    for lang in LANGS:
        patterns = {abbreviation: abbreviation_pattern(abbreviation) for abbreviation in listed.explained_by[lang]}
        for key, (value, where) in sorted(catalogue.strings[lang].items()):
            counts["strings"] += 1
            try:
                runs, marks = flatten(value)
            except ValueError as exc:
                problems.add(f"{where}: \"{key}\" does not parse: {exc}")
                continue
            counts["marks"] += len(marks)
            for term_id in marks:
                marked_ids.add(term_id)
                if term_id not in glossary.ids:
                    problems.add(f"\"{key}\" ({lang}, {where}): [[{term_id}|...]] names no glossary entry")

            uses: List[Tuple[str, bool]] = []                 # (abbreviation, marked where it stands)
            for run in runs:
                for start, end, abbreviation in occurrences(run.text, patterns, listed.words[lang]):
                    term = run.terms[start] if len(set(run.terms[start:end])) == 1 else None
                    uses.append((abbreviation, glossary.explains(term, abbreviation, lang)))
            counts["uses"] += len(uses)
            marked_here = {abbreviation for abbreviation, marked in uses if marked}
            caption_ids = {term_id for pattern, term_ids in listed.scene_captions.items()
                           if fnmatch.fnmatchcase(key, pattern) for term_id in term_ids}
            for abbreviation, marked in uses:
                explainer = listed.explained_by[lang].get(abbreviation) or glossary.entry_with_form(abbreviation, lang)
                if marked or abbreviation in marked_here:
                    counts["marked"] += 1
                elif (listed.explained_by[lang].get(abbreviation) in caption_ids
                      or any(glossary.explains(term_id, abbreviation, lang) for term_id in caption_ids)):
                    counts["captions"] += 1
                elif any(glossary.explains(term_id, abbreviation, lang) for term_id in glossary.own_keys.get(key, ())):
                    counts["own"] += 1
                elif explainer is not None:
                    problems.add(f"\"{key}\" ({lang}, {where}): \"{abbreviation}\" is not explained: "
                                 f"mark it [[{explainer}|...]] or use the plain word")
                else:
                    problems.add(f"\"{key}\" ({lang}, {where}): \"{abbreviation}\" is not explained: no glossary entry "
                                 f"has this form; add one and mark it, list it under \"words\" if it is a word "
                                 f"written in capitals, or use the plain word")

    explainers = {term_id for lang in LANGS for term_id in listed.explained_by[lang].values()}
    explainers.update(term_id for term_ids in listed.scene_captions.values() for term_id in term_ids)
    unmarked = [term_id for term_id in glossary.ids if term_id not in marked_ids and term_id not in explainers]
    notes += [f"glossary entry \"{term_id}\" is marked by no string (the glossary sheet still lists it)"
              for term_id in unmarked]
    every_key = set().union(*(catalogue.strings[lang].keys() for lang in LANGS))
    idle = [pattern for pattern in listed.scene_captions
            if not any(fnmatch.fnmatchcase(key, pattern) for key in every_key)]
    notes += [f"scene_captions \"{pattern}\" matches no key" for pattern in idle]

    summary = (f"{len(glossary.ids)} glossary entries, {counts['marks']} term marks in {counts['strings']} strings "
               f"({', '.join(LANGS)}); {sum(len(table) for table in listed.explained_by.values())} abbreviations and "
               f"{sum(len(words) for words in listed.words.values())} words in capitals listed; "
               f"{counts['uses']} abbreviation uses: {counts['marked']} marked, {counts['captions']} in scene "
               f"captions, {counts['own']} in their own entries; notes: {len(unmarked)} entries no string marks, "
               f"{len(idle)} scene-caption patterns match no key")
    return problems.items, notes, summary


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="L5: every term and abbreviation is explained.")
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2],
                        help="the game's folder (default: the one this file is in)")
    parser.add_argument("--notes", action="store_true", help="print the notes the summary counts")
    args = parser.parse_args(argv)
    # The messages quote abbreviations in both alphabets; piped output on Windows would
    # otherwise use the machine's code page.
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="backslashreplace")
    problems, notes, summary = check(args.root.resolve())
    if args.notes:
        for note in notes:
            print(f"L5 note: {note}")
    if problems:
        for problem in problems:
            print(f"L5: {problem}")
        print(f"L5 FAILED: {len(problems)} problem(s); {summary}")
        return 1
    print(f"L5 OK: {summary}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
