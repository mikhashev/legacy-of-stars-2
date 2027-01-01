"""
L1, the key check of the language contract (DEMO_PLAN 5.7 and section 6).

    python tools/i18n/check.py            exit 0 when every rule below holds
    python tools/i18n/check.py --root D   the same, for a tree rooted at D (the tests use it)

It fails when
  - a key used in `src/` or `web/src/` has no string in some language;
  - a key exists in one language and not in another, or twice in one (a star's grammatical
    form, `star.<slug>.<form>`, is the exception: a language has it only if it declines names);
  - the parameter names (or the glossary terms) of a key differ between languages;
  - a plural lacks a category its language needs (Russian: one, few, many, other);
  - a string does not parse, or names a format the front-end does not have (`{n, nubmer}` would
    be shown as a bare value without a word of complaint);
  - `{x, key, prefix.}` names a prefix under which no key exists;
  - a key is not used anywhere.

The strings, one table per language (the same files `web/src/i18n/index.ts` bundles):
    data/i18n/<lang>.json              data/templates/<name>.<lang>.json (bank texts)
    web/src/i18n/ui.<lang>.ts          web/src/<layer>/strings.<lang>.ts

What counts as a use:
  - the key as a quoted literal anywhere in the scanned code, e.g. `t("status.year", ...)`,
    `textkeys.text("log.sent", ...)`;
  - a key built at run time, written as a template literal or an f-string in a call:
    t(`tech.${id}.name`) and text(f"stage.{name}", ...) use every key matching `tech.*.name`,
    `stage.*`; the same template literal anywhere else in the code (a list of candidate keys
    handed to a helper) counts too, as long as it begins with a fixed `word.`;
  - a comment `i18n-keys: stage.*, trait.*` in any scanned file, for keys chosen by data;
  - `{x, key, prefix.}` in a string uses `prefix.*`; `{x, star}` and `starName()` use `star.*`;
    a person's name is drawn token by token through `person.*`;
  - a glossary entry's `title` and `text`.
Bank texts (`data/templates/<name>.<lang>.json`) are addressed by the `template_id` the engine
sends, so they are never "unused"; every other rule applies to them.
"""
import argparse
import fnmatch
import json
import re
import sys
from pathlib import Path
from typing import Dict, List, Optional, Set, Tuple

LANGS = ("en", "ru")
#: CLDR plural categories a language's plural must spell out (integers and fractions).
PLURAL_CATEGORIES = {"en": {"one", "other"}, "ru": {"one", "few", "many", "other"}}
#: Rendered by both sides without a catalogue string (web/src/i18n/index.ts, src/textkeys.py).
BUILTIN_KEYS = {"text.join"}
#: Keys no code spells: a star's name (`starName`), a person's, drawn token by token, and two
#: ids of the contract the interface draws through the catalogue, a director's trait
#: (`director.trait_ids[]`) and a civilization's stage (`threats[].enemy_stage`).
#: tests/test_i18n_catalogue.py holds the last two to exactly the ids the engine has.
ALWAYS_USED = ("star.*", "person.*", "trait.*", "stage.*")
#: What may stand after a parameter's name (web/src/i18n/index.ts, `argument`).
FORMATS = {"number", "year", "star", "key", "list"}

KEY = r"[A-Za-z0-9_][A-Za-z0-9_.\-]*"
TS_ENTRY = re.compile(r'^\s*("(?:[^"\\]|\\.)+")\s*:\s*("(?:[^"\\]|\\.)*")\s*,?\s*$')
#: t("key"), tRich('key'), tRef / hasKey, and Python's text("key") / textkeys.text(f"key").
CALL = re.compile(
    r"(?:(?<![\w.])(?:t|tRich|hasKey)|(?<![\w.])text|textkeys\.text)\(\s*f?([\"'`])((?:(?!\1).)+)\1")
LITERAL = re.compile(r"([\"'`])(" + KEY + r")\1")
DECLARED = re.compile(r"i18n-keys:([^\n]*)")
PATTERN = re.compile(r"[A-Za-z0-9_.*\-]+")
#: The helper's own docstring shows calls as examples; they are not uses.
HELPERS = {"src/textkeys.py"}
RUNTIME_PART = re.compile(r"\$\{[^}]*\}|\{[^}]*\}")
#: `tech.${id}.name` outside a call: a fixed first segment, then literal parts and `${...}`.
TEMPLATE_KEY = re.compile(r"`([a-z][a-z0-9_]*\.(?:[A-Za-z0-9_.\-]|\$\{[^}`]*\})*\$\{[^}`]*\}(?:[A-Za-z0-9_.\-]|\$\{[^}`]*\})*)`")
#: `star.<slug>.<form>`: a grammatical form of a star's name (web/src/i18n/index.ts, `starName`).
STAR_FORM = re.compile(r"^star\.[a-z0-9_]+\.[a-z]+$")


class Problems:
    def __init__(self) -> None:
        self.items: List[str] = []

    def add(self, message: str) -> None:
        if message not in self.items:
            self.items.append(message)


# ----------------------------------------------------------------------- the message format
class Message:
    """What L1 needs of one string: parameter names, term ids, plural cases, key prefixes."""

    def __init__(self) -> None:
        self.params: Set[str] = set()
        self.terms: Set[str] = set()
        self.plurals: List[Tuple[str, Set[str]]] = []
        self.key_prefixes: Set[str] = set()


def parse_message(source: str) -> Message:
    """The format of web/src/i18n/index.ts (`parseMessage`); raises ValueError on a bad string."""
    found = Message()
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

    def argument() -> None:
        nonlocal at
        at += 1
        name = read_until(",}").strip()
        if not name:
            fail("a parameter has no name")
        found.params.add(name)
        if source[at] == "}":
            at += 1
            return
        at += 1
        kind = read_until(",}").strip()
        if kind in ("plural", "select"):
            if source[at] != ",":
                fail(f"{kind} needs its cases")
            at += 1
            cases: Set[str] = set()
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
                nodes("}")
                at += 1
                cases.add(selector)
            at += 1
            if "other" not in cases:
                fail(f"{kind} of {{{name}}} has no 'other' case")
            if kind == "plural":
                found.plurals.append((name, cases))
            return
        style = ""
        if source[at] == ",":
            at += 1
            style = read_until("}").strip()
        at += 1
        if kind not in FORMATS:
            fail(f"{{{name}, {kind}}} is not a format ({', '.join(sorted(FORMATS))}, plural, select)")
        if kind == "key":
            found.key_prefixes.add(style)

    def term() -> None:
        nonlocal at
        at += 2
        term_id = read_until("|]").strip()
        if source[at] != "|" or not term_id:
            fail("a term is written [[id|shown text]]")
        at += 1
        found.terms.add(term_id)
        nodes("]]")
        at += 2

    def nodes(until: Optional[str]) -> None:
        nonlocal at
        while True:
            if at >= len(source):
                if until is not None:
                    fail(f"expected '{until}'")
                return
            if until is not None and source.startswith(until, at):
                return
            if source[at] == "{":
                argument()
            elif source[at] == "}":
                fail("unexpected '}'")
            elif source.startswith("[[", at):
                term()
            else:
                at += 1

    nodes(None)
    return found


# ----------------------------------------------------------------------- reading the tables
def read_json_table(path: Path, shown: str, problems: Problems) -> Dict[str, str]:
    def pairs(items):
        table: Dict[str, str] = {}
        for key, value in items:
            if key in table:
                problems.add(f"{shown}: \"{key}\" is defined twice")
            table[key] = value
        return table

    try:
        table = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=pairs)
    except ValueError as exc:
        problems.add(f"{shown}: not valid JSON ({exc})")
        return {}
    if not isinstance(table, dict) or any(not isinstance(value, str) for value in table.values()):
        problems.add(f"{shown}: must be one flat object of strings")
        return {}
    return table


def read_ts_table(path: Path, shown: str, problems: Problems) -> Dict[str, str]:
    """`"key": "text",` entries, one per line, between the line that opens `{` and `};`."""
    table: Dict[str, str] = {}
    inside = False
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        stripped = line.strip()
        if not inside:
            inside = stripped.endswith("= {")
            continue
        if stripped.startswith("}"):
            break
        if not stripped or stripped.startswith("//"):
            continue
        entry = TS_ENTRY.match(line)
        if not entry:
            problems.add(f"{shown}:{number}: not a one-line \"key\": \"text\", entry")
            continue
        key, value = json.loads(entry.group(1)), json.loads(entry.group(2))
        if key in table:
            problems.add(f"{shown}:{number}: \"{key}\" is defined twice")
        table[key] = value
    if not inside:
        problems.add(f"{shown}: no table found (a line ending in '= {{')")
    return table


class Catalogue:
    def __init__(self) -> None:
        #: lang -> key -> (text, file it came from)
        self.strings: Dict[str, Dict[str, Tuple[str, str]]] = {lang: {} for lang in LANGS}
        self.bank_keys: Set[str] = set()
        self.files: List[Path] = []


def load_catalogue(root: Path, problems: Problems) -> Catalogue:
    catalogue = Catalogue()
    for lang in LANGS:
        sources: List[Tuple[Path, bool, bool]] = [          # (path, required, bank)
            (root / "data" / "i18n" / f"{lang}.json", True, False),
            (root / "web" / "src" / "i18n" / f"ui.{lang}.ts", True, False),
        ]
        sources += [(path, False, True) for path in sorted((root / "data" / "templates").glob(f"*.{lang}.json"))]
        sources += [(path, False, False) for path in sorted((root / "web" / "src").glob(f"*/strings.{lang}.ts"))]
        for path, required, bank in sources:
            if not path.exists():
                if required:
                    problems.add(f"{path.relative_to(root).as_posix()}: missing")
                continue
            catalogue.files.append(path)
            shown = path.relative_to(root).as_posix()
            read = read_json_table if path.suffix == ".json" else read_ts_table
            for key, value in read(path, shown, problems).items():
                if key in catalogue.strings[lang]:
                    problems.add(f"\"{key}\" ({lang}) is defined in {catalogue.strings[lang][key][1]} "
                                 f"and again in {shown}")
                catalogue.strings[lang][key] = (value, shown)
                if bank:
                    catalogue.bank_keys.add(key)
    return catalogue


# ----------------------------------------------------------------------- reading the code
class Usage:
    def __init__(self) -> None:
        self.called: Dict[str, str] = {}        # exact key -> where it is first called
        self.literals: Set[str] = set()
        self.patterns: Set[str] = set(ALWAYS_USED)

    def covers(self, key: str) -> bool:
        return key in self.literals or any(fnmatch.fnmatchcase(key, pattern) for pattern in self.patterns)


def scan_code(root: Path, catalogue: Catalogue) -> Usage:
    usage = Usage()
    tables = {path.resolve() for path in catalogue.files}
    files = [path for pattern in ("*.ts", "*.tsx") for path in (root / "web" / "src").rglob(pattern)]
    files += list((root / "src").rglob("*.py"))
    for path in sorted(files):
        if path.resolve() in tables or "__pycache__" in path.parts:
            continue
        source = path.read_text(encoding="utf-8")
        where = path.relative_to(root).as_posix()
        for match in CALL.finditer("" if where in HELPERS else source):
            key = match.group(2)
            pattern = RUNTIME_PART.sub("*", key)
            if pattern != key:
                usage.patterns.add(pattern)
            elif re.fullmatch(KEY, key):
                usage.called.setdefault(key, where)
        usage.literals.update(match.group(2) for match in LITERAL.finditer(source))
        usage.patterns.update(RUNTIME_PART.sub("*", match.group(1)) for match in TEMPLATE_KEY.finditer(source))
        for match in DECLARED.finditer(source):
            usage.patterns.update(PATTERN.findall(match.group(1)))
    glossary = root / "data" / "i18n" / "glossary.json"
    if glossary.exists():
        try:
            for entry in json.loads(glossary.read_text(encoding="utf-8")):
                usage.literals.update(str(entry.get(name)) for name in ("title", "text") if entry.get(name))
        except (ValueError, AttributeError):
            pass                                  # the terms check (L5) reports a broken glossary
    return usage


# ----------------------------------------------------------------------- the rules
def check(root: Path) -> Tuple[List[str], str]:
    problems = Problems()
    catalogue = load_catalogue(root, problems)
    parsed: Dict[str, Dict[str, Message]] = {lang: {} for lang in LANGS}
    for lang in LANGS:
        for key, (value, where) in catalogue.strings[lang].items():
            try:
                parsed[lang][key] = parse_message(value)
            except ValueError as exc:
                problems.add(f"{where}: \"{key}\" does not parse: {exc}")
                continue
            for name, cases in parsed[lang][key].plurals:
                missing = PLURAL_CATEGORIES[lang] - cases
                if missing:
                    problems.add(f"{where}: \"{key}\" plural of {{{name}}} lacks {', '.join(sorted(missing))}")

    usage = scan_code(root, catalogue)
    for lang in LANGS:
        for key, message in parsed[lang].items():
            usage.patterns.update(f"{prefix}*" for prefix in message.key_prefixes)
            for prefix in sorted(message.key_prefixes):
                if not any(other.startswith(prefix) for other in catalogue.strings[lang]):
                    problems.add(f"{catalogue.strings[lang][key][1]}: \"{key}\" looks up \"{prefix}*\" "
                                 f"and no {lang} key begins so")

    every = set().union(*(catalogue.strings[lang].keys() for lang in LANGS))
    for key in sorted(every):
        have = [lang for lang in LANGS if key in catalogue.strings[lang]]
        base = key.rsplit(".", 1)[0]
        if STAR_FORM.match(key) and all(base in catalogue.strings[lang] for lang in LANGS):
            # A form of a name every language has: a language that does not decline needs none.
            continue
        for lang in LANGS:
            if lang not in have:
                problems.add(f"\"{key}\" has no {lang} string (it is in {catalogue.strings[have[0]][key][1]})")
        if key in BUILTIN_KEYS:
            problems.add(f"\"{key}\" is rendered without a catalogue string and must not have one")
        first = parsed[have[0]].get(key)
        for lang in have[1:]:
            other = parsed[lang].get(key)
            if first is None or other is None:
                continue
            if first.params != other.params:
                problems.add(f"\"{key}\": parameters differ, {have[0]} {sorted(first.params)} "
                             f"and {lang} {sorted(other.params)}")
            if first.terms != other.terms:
                problems.add(f"\"{key}\": glossary terms differ, {have[0]} {sorted(first.terms)} "
                             f"and {lang} {sorted(other.terms)}")
        if key not in catalogue.bank_keys and not usage.covers(key):
            problems.add(f"\"{key}\" is not used anywhere ({catalogue.strings[have[0]][key][1]})")

    for key, where in sorted(usage.called.items()):
        if key in BUILTIN_KEYS:
            continue
        for lang in LANGS:
            if key not in catalogue.strings[lang]:
                problems.add(f"\"{key}\" is used in {where} and has no {lang} string")

    summary = (f"{len(every)} keys in {len(LANGS)} languages ({', '.join(LANGS)}), "
               f"{len(catalogue.files)} tables, {len(usage.called)} keys called by name, "
               f"{len(usage.patterns)} patterns")
    return problems.items, summary


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="L1: the catalogue against the code.")
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[2],
                        help="the game's folder (default: the one this file is in)")
    args = parser.parse_args(argv)
    problems, summary = check(args.root.resolve())
    if problems:
        for problem in problems:
            print(f"L1: {problem}")
        print(f"L1 FAILED: {len(problems)} problem(s); {summary}")
        return 1
    print(f"L1 OK: {summary}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
