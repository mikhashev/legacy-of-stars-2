"""
L2, the static half (DEMO_PLAN section 6): no player-facing text is written into the
interface's JSX.  Every word on screen goes through `t()`, so a new language is a table and
never a hunt through components.

    python tools/i18n/scan_ui.py            exit 0 when nothing is found
    python tools/i18n/scan_ui.py --root D   the same, for a tree rooted at D (the tests use it)

It reads every `*.tsx` under `web/src/ui/`, and `web/src/app.tsx` and `main.tsx`, and reports
  - text between JSX tags that contains a letter of any script;
  - a `title`, `aria-label`, `placeholder`, `alt`, `label` (or one of the other spoken
    `aria-*` attributes) whose value is a string literal, a template literal with letters in
    it, or a conditional / `||` / `??` / `&&` / `+` expression that can yield one;
  - a string literal used as a JSX child, `{"like this"}`, directly or through such an expression.
Punctuation and digits alone are not text.  `t("key")` is not followed: a key is not text.

A line may be exempted with a comment `i18n-ignore: <reason>` on it or on the line above; the
reason is required.  The summary counts the exemptions so that they stay few.

Exit codes: 0 nothing found, 1 findings, 2 the scan could not run (no `node`, no parser, no
file to read).  It never passes without having parsed the files.

The parsing is done by `scan_ui.mjs` with the parser the web build already installs
(`rolldown/parseAst`); the browser half of L2 is `web/tests/ui/pseudo.spec.ts`.
"""
import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path
from typing import List, Optional, Tuple

HERE = Path(__file__).resolve().parent
#: The tree this file lives in: its `web/node_modules` has the parser when `--root` is a small
#: tree built by a test.
OWN_ROOT = HERE.parents[1]

OK, FOUND, CANNOT_RUN = 0, 1, 2


def scan(root: Path) -> Tuple[int, List[str], str]:
    """`(exit code, finding lines, summary)` for the tree rooted at `root`."""
    node = shutil.which("node")
    if node is None:
        return CANNOT_RUN, [], "node is not on PATH"
    done = subprocess.run([node, str(HERE / "scan_ui.mjs"), str(root), str(OWN_ROOT)],
                          capture_output=True, check=False)
    if done.returncode != 0:
        reason = done.stderr.decode("utf-8", "replace").strip().splitlines()
        return CANNOT_RUN, [], reason[-1] if reason else f"scan_ui.mjs exited with {done.returncode}"
    try:
        result = json.loads(done.stdout.decode("utf-8"))
    except ValueError as exc:
        return CANNOT_RUN, [], f"scan_ui.mjs did not print its result ({exc})"
    if result["files"] == 0:
        return CANNOT_RUN, [], "no .tsx file under web/src/ui (is --root the game's folder?)"
    findings = sorted(result["findings"], key=lambda item: (item["file"], item["line"], item["what"]))
    lines = [f"{item['file']}:{item['line']}: {item['what']}" for item in findings]
    summary = f"{result['files']} files parsed with {result['parser']}, {result['ignored']} i18n-ignore line(s) used"
    return (FOUND if lines else OK), lines, summary


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="L2 (static): no literal text in the interface's JSX.")
    parser.add_argument("--root", type=Path, default=OWN_ROOT,
                        help="the game's folder (default: the one this file is in)")
    args = parser.parse_args(argv)
    # A finding quotes the text it found, in any script.  Piped output on Windows would
    # otherwise use the machine's code page and fail on, or mangle, another alphabet.
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="backslashreplace")
    code, lines, summary = scan(args.root.resolve())
    if code == CANNOT_RUN:
        print(f"L2 CANNOT RUN: {summary}")
        return CANNOT_RUN
    for line in lines:
        print(f"L2: {line}")
    if code == FOUND:
        print(f"L2 FAILED: {len(lines)} finding(s); {summary}")
        return FOUND
    print(f"L2 OK: no literal text; {summary}")
    return OK


if __name__ == "__main__":
    sys.exit(main())
