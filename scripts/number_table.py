"""
How Python writes, rounds and adds numbers, and what it takes for a space: `tests/data/numbers.json`.

    python scripts/number_table.py            writes the table
    python scripts/number_table.py --check    exit 1 when the table is not what Python says now

The TypeScript core is held to it (`web/tests/unit/core/python.test.ts`), so its own test needs no
Python. Only the forms the engine uses are here.
"""
import json
import math
import random
import sys
from pathlib import Path
from typing import Any, Dict, List

OUT = Path(__file__).resolve().parents[1] / "tests" / "data" / "numbers.json"

COLUMNS = {
    "repr": repr, "fixed0": "{:.0f}".format, "fixed1": "{:.1f}".format, "fixed2": "{:.2f}".format,
    "signed0": "{:+.0f}".format, "signed1": "{:+.1f}".format, "percent0": "{:.0%}".format, "percent1": "{:.1%}".format,
    "int": lambda x: str(int(x)), "round": lambda x: str(round(x)),
    **{f"round{digits}": (lambda x, digits=digits: repr(round(x, digits))) for digits in (1, 2, 4, 6)},
}


def numbers() -> List[float]:
    rng = random.Random(2)
    found = [0.0, 0.5, 1.5, 2.5, 0.125, 0.375, 0.05, 0.15, 0.25, 0.35, 0.45, 1.005, 2.675, 0.045, 1e16, 9999999999999998.0, 1e15, 123456789012345680.0,
             1e21, 1e22, 1.5e300, 1.7976931348623157e308, 1e-4, 9.999e-5, 1e-5, 1.5e-7, 5e-324, 2.2250738585072014e-308, float(2 ** 53), float(2 ** 53 + 1),
             float(2 ** 53 + 2), 0.1 + 0.2, 1 / 3, 2 / 3, 0.995, 0.9995, 99.95, 999.5, 0.00005, 0.0000005]
    found += [step / 8 for step in range(0, 400)]                                     # every tie there is at 0, 1 and 2 digits
    found += [step / 16 / 100 for step in range(0, 400)] + [step / 20 for step in range(0, 400)] + [step / 1000 for step in range(0, 300)]
    found += [math.nextafter(x, towards) for x in (0.5, 1.5, 2.5, 0.25, 0.125, 0.005, 0.015) for towards in (0, 9)]
    found += [rng.random() for _ in range(300)] + [rng.uniform(0, 100) for _ in range(300)] + [rng.uniform(0, 5000) for _ in range(100)]
    found += [10 ** rng.uniform(-12, 25) for _ in range(300)]
    return [x for value in dict.fromkeys(found) for x in (value, -value)]


def sums() -> List[List[float]]:
    rng = random.Random(3)
    return [[], [0.1] * 10, [1e16, 1.0, -1e16], [1.0, 1e100, 1.0, -1e100], [0.1, 0.2, 0.3], [-0.0],
            *([rng.uniform(-1, 1) * 10 ** rng.randrange(-3, 4) for _ in range(rng.randrange(1, 12))] for _ in range(200))]


TEXTS = ["", " ", "plain", "  both  ", "\ufeff mark \ufeff", "\x1cfile\x1f", "\x85next\x85", "\u00a0hard\u2003", "\u200bnot a space\u200b", "\u3000wide\n\t\r\v\f",
         "\u180eold\u180e", "\u2028line\u2029", "a\U0001F680b\U0001F680c", "\U0001F468\u200d\U0001F469\u200d\U0001F467 family", "\u0438\u0306 and \u0439", "\U00020000\U00020001"]


def table() -> Dict[str, Any]:
    return {"columns": list(COLUMNS), "numbers": [[write(x) for write in COLUMNS.values()] for x in numbers()],
            "sums": [[[repr(x) for x in row], repr(float(sum(row)))] for row in sums()],
            "texts": [{"text": text, "strip": text.strip(), "rstrip": text.rstrip(), "length": len(text), "first3": text[:3]} for text in TEXTS]}


def written() -> str:
    found = table()
    rows = ["[" + ",\n".join(json.dumps(row) for row in found[name]) + "]" for name in ("numbers", "sums", "texts")]
    return (f'{{"columns": {json.dumps(found["columns"])},\n"numbers": {rows[0]},\n"sums": {rows[1]},\n"texts": {rows[2]}}}\n')


def main() -> int:
    if "--check" in sys.argv:
        return 0 if OUT.read_text(encoding="utf-8") == written() else 1
    OUT.write_text(written(), encoding="utf-8", newline="\n")
    sys.stdout.write(f"{len(numbers())} numbers, {len(sums())} sums, {len(TEXTS)} texts\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
