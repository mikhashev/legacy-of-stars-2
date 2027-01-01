"""
List every text key the engine emits, with its English and its parameters (DEMO_PLAN 5.7).

The catalogue (`data/i18n/<lang>.json`) is written from this list: a key's string must use the
parameter names given here, and its English must say what the engine's sentence says. The
list is read from the source, not from a run, so it also holds the keys no test game reaches:
each `textkeys.text("key", <english>, name=value, ...)` call is one row.

    python scripts/list_text_keys.py                # a table, grouped by the key's first part
    python scripts/list_text_keys.py --json         # the same as JSON
    python scripts/list_text_keys.py --keys         # one key per line
    python scripts/list_text_keys.py --examples     # the table with a real sentence and its
                                                    #   parameters for every key a demo game reaches

A key written as an f-string (`f"tech.history.{self.id}"`) is listed as a pattern
(`tech.history.*`). English is shown as the source writes it, with its `{placeholders}`.
"""
import argparse
import ast
import json
import logging
import os
import sys
from pathlib import Path
from typing import Any, Dict, List

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
os.environ.setdefault("LOS_OFFLINE", "1")
SOURCES = sorted((ROOT / "src").glob("*.py"))
SKIPPED = {"textkeys.py"}           # the helper's own code and examples


def _source(node: ast.AST) -> str:
    """A string expression as the engine writes it: a literal as its text, an f-string with
    `{expression}` placeholders, anything else as code in angle brackets."""
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if isinstance(node, ast.JoinedStr):
        parts = []
        for value in node.values:
            if isinstance(value, ast.Constant):
                parts.append(str(value.value))
            else:
                parts.append("{" + ast.unparse(value.value) + "}")
        return "".join(parts)
    return "<" + ast.unparse(node) + ">"


def _key(node: ast.AST) -> str:
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if isinstance(node, ast.JoinedStr):
        return "".join(str(v.value) if isinstance(v, ast.Constant) else "*" for v in node.values)
    return "<" + ast.unparse(node) + ">"


def _is_text_call(node: ast.Call, aliases: set) -> bool:
    function = node.func
    if isinstance(function, ast.Attribute) and function.attr == "text":
        return isinstance(function.value, ast.Name) and function.value.id == "textkeys"
    return isinstance(function, ast.Name) and function.id in aliases


def _assigned(tree: ast.AST) -> Dict[int, Dict[str, ast.AST]]:
    """For every call line, the string a plain name was last given before it in its function
    (`english = f"..."` a few lines above the `textkeys.text(key, english, ...)` that uses it)."""
    found: Dict[int, Dict[str, ast.AST]] = {}
    for function in ast.walk(tree):
        if not isinstance(function, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        assigns = sorted((node for node in ast.walk(function) if isinstance(node, ast.Assign)
                          and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name)
                          and isinstance(node.value, (ast.Constant, ast.JoinedStr))),
                         key=lambda node: node.lineno)
        for call in ast.walk(function):
            if isinstance(call, ast.Call):
                found[call.lineno] = {a.targets[0].id: a.value for a in assigns if a.lineno < call.lineno}
    return found


def examples() -> Dict[str, Dict[str, Any]]:
    """One real sentence and its parameters for every key that games of the demo reach."""
    from scripts import find_demo_seed
    from scripts.record_demo_play import Guide
    from src import textkeys

    logging.disable(logging.CRITICAL)
    seen: Dict[str, Dict[str, Any]] = {}
    original = textkeys.text

    def recording(key, english, **params):
        value = original(key, english, **params)
        seen.setdefault(key, {"english": english, "params": dict(value.params)})
        return value

    textkeys.text = recording
    try:
        Guide().play()
        for seed in (3833, 331, 2639, 4601, 7, 11):
            find_demo_seed.examine(seed)
            for run in range(12):
                find_demo_seed.random_game(seed, run)
    finally:
        textkeys.text = original
    return seen


def collect() -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    for path in SOURCES:
        if path.name in SKIPPED:
            continue
        tree = ast.parse(path.read_text(encoding="utf-8"))
        assigned = _assigned(tree)
        # `text = textkeys.text` inside a function makes `text(...)` the same call there.
        aliases = {target.id for node in ast.walk(tree) if isinstance(node, ast.Assign)
                   and isinstance(node.value, ast.Attribute) and node.value.attr == "text"
                   and isinstance(node.value.value, ast.Name) and node.value.value.id == "textkeys"
                   for target in node.targets if isinstance(target, ast.Name)}
        for node in ast.walk(tree):
            if not (isinstance(node, ast.Call) and _is_text_call(node, aliases) and len(node.args) >= 2):
                continue
            params = [keyword.arg if keyword.arg else "**" + ast.unparse(keyword.value)
                      for keyword in node.keywords]
            english = node.args[1]
            if isinstance(english, ast.Name):
                english = assigned.get(node.lineno, {}).get(english.id, english)
            rows.append({"key": _key(node.args[0]), "english": _source(english),
                         "params": params, "where": f"src/{path.name}:{node.lineno}"})
    merged: Dict[str, Dict[str, Any]] = {}
    for row in sorted(rows, key=lambda r: (r["key"], r["where"])):
        entry = merged.setdefault(row["key"], {"key": row["key"], "english": [], "params": [], "where": []})
        if row["english"] not in entry["english"]:
            entry["english"].append(row["english"])
        for name in row["params"]:
            if name not in entry["params"]:
                entry["params"].append(name)
        entry["where"].append(row["where"])
    return list(merged.values())


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--keys", action="store_true")
    parser.add_argument("--examples", action="store_true", help="add a real sentence per key (plays games)")
    args = parser.parse_args(argv)
    rows = collect()
    if args.examples:
        import fnmatch
        seen = examples()
        for row in rows:
            match = next((seen[key] for key in sorted(seen) if fnmatch.fnmatchcase(key, row["key"])), None)
            row["example"] = match
    out = sys.stdout
    if hasattr(out, "reconfigure"):
        out.reconfigure(encoding="utf-8", newline="\n")
    if args.json:
        json.dump(rows, out, indent=1, ensure_ascii=False)
        out.write("\n")
        return 0
    if args.keys:
        out.write("\n".join(row["key"] for row in rows) + "\n")
        return 0
    group = None
    for row in rows:
        head = row["key"].split(".")[0]
        if head != group:
            group = head
            out.write(f"\n### `{group}.*`\n\n| key | parameters | English |\n|---|---|---|\n")
        english = " / ".join(json.dumps(text, ensure_ascii=False) for text in row["english"]).replace("|", "\\|")
        example = row.get("example")
        if example:
            english += (" — e.g. " + json.dumps(example["english"], ensure_ascii=False).replace("|", "\\|")
                        + " with `" + json.dumps(example["params"], ensure_ascii=False).replace("|", "\\|") + "`")
        out.write(f"| `{row['key']}` | {', '.join(row['params']) or '-'} | {english} |\n")
    reached = sum(1 for row in rows if row.get("example"))
    out.write(f"\n{len(rows)} keys" + (f", {reached} of them reached by the games played.\n" if args.examples else ".\n"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
