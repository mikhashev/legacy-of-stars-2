"""What Python's generator draws, for the TypeScript core to reproduce (`web/src/core/random.ts`).

    python tests/core_reference.py      # writes web/tests/fixtures/core/random.json

`tests/test_core_reference.py` fails when the file is not what this Python prints.
"""
import functools
import json
import operator
import random
import sys
from pathlib import Path
from typing import Any, Dict, List

RECORDING = Path(__file__).resolve().parents[1] / "web" / "tests" / "fixtures" / "core" / "random.json"
#: Game seeds, the edges of a 32-bit word and beyond, and the text seeds the engine really uses.
SEEDS: List[Any] = [0, 1, 2, 3833, 2**32 - 1, 2**32, 2**53 - 1, -7, "", "1:Alpha Centauri", "3833:Proxima Centauri",
                    "wow_emission:3833:1", "Звезда Барнарда", "x" * 111, "x" * 112, "x" * 300]
ITEMS = list("abcdefghij")
WEIGHTS = [0.3, 0.05, 1, 2.5, 0.1, 0, 4, 0.7, 0.01, 0.34]


def draws(seed: Any) -> Dict[str, Any]:
    """Every kind of draw the engine makes, from one stream, so a word too many shows at once."""
    rng = random.Random(seed)
    plain = lambda count: functools.reduce(operator.add, (rng.random() for _ in range(count)))  # `sum` compensates
    return {
        "seed": seed if isinstance(seed, str) else {"int": str(seed)},
        "random": [rng.random() for _ in range(5)],
        "getrandbits": [rng.getrandbits(bits) for bits in (1, 7, 31, 32)],
        "randint": [rng.randint(50, 5000) for _ in range(5)] + [rng.randint(-3, 3) for _ in range(5)],
        "randrange": [rng.randrange(n) for n in (1, 2, 3, 64, 1000, 2**31, 2**32 - 1)],
        "uniform": [rng.uniform(4.0, 20.0) for _ in range(5)],
        "choice": [rng.choice(ITEMS) for _ in range(8)],
        "choices": rng.choices(ITEMS, k=8),
        "weighted": rng.choices(ITEMS, weights=WEIGHTS, k=20),
        "sample_small": rng.sample(range(10), 4),
        "sample_large": rng.sample(range(94), 5),
        "sample_wide": rng.sample(range(400), 30),
        # Past the 624 words of one refill, several times over.
        "sum_of_2000": plain(2000),
        "last": rng.random(),
    }


def text() -> str:
    return json.dumps([draws(seed) for seed in SEEDS], ensure_ascii=False, indent=1) + "\n"


if __name__ == "__main__":
    RECORDING.parent.mkdir(parents=True, exist_ok=True)
    RECORDING.write_text(text(), encoding="utf-8", newline="\n")
    sys.stdout.write(f"{RECORDING.name}: {len(SEEDS)} seeds\n")
