/** The TypeScript generator against numbers Python printed (`tests/core_reference.py`). */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PyRandom } from "../../../src/core/random";
import { sha512 } from "../../../src/core/sha512";

interface Draws {
  seed: string | { int: string };
  random: number[];
  getrandbits: number[];
  randint: number[];
  randrange: number[];
  uniform: number[];
  choice: string[];
  choices: string[];
  weighted: string[];
  sample_small: number[];
  sample_large: number[];
  sample_wide: number[];
  sum_of_2000: number;
  last: number;
}

const RECORDED = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../fixtures/core/random.json"), "utf8")) as Draws[];
const ITEMS = [..."abcdefghij"];
const WEIGHTS = [0.3, 0.05, 1, 2.5, 0.1, 0, 4, 0.7, 0.01, 0.34];
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const times = <T>(n: number, draw: () => T): T[] => Array.from({ length: n }, draw);

describe("PyRandom", () => {
  it.each(RECORDED.map((draws) => [JSON.stringify(draws.seed).slice(0, 40), draws] as const))("draws what Python draws from seed %s", (_, want) => {
    const rng = new PyRandom(typeof want.seed === "string" ? want.seed : BigInt(want.seed.int));
    const got: Draws = {
      seed: want.seed,
      random: times(5, () => rng.random()),
      getrandbits: [1, 7, 31, 32].map((bits) => rng.getrandbits(bits)),
      randint: [...times(5, () => rng.randint(50, 5000)), ...times(5, () => rng.randint(-3, 3))],
      randrange: [1, 2, 3, 64, 1000, 2 ** 31, 2 ** 32 - 1].map((n) => rng.randrange(n)),
      uniform: times(5, () => rng.uniform(4, 20)),
      choice: times(8, () => rng.choice(ITEMS)),
      choices: rng.choices(ITEMS, undefined, 8),
      weighted: rng.choices(ITEMS, WEIGHTS, 20),
      sample_small: rng.sample(range(10), 4),
      sample_large: rng.sample(range(94), 5),
      sample_wide: rng.sample(range(400), 30),
      sum_of_2000: times(2000, () => rng.random()).reduce((a, b) => a + b),
      last: rng.random(),
    };
    expect(got).toEqual(want);
  });

  it("a saved state goes on from where it stopped, for undo", () => {
    const rng = new PyRandom(3833);
    times(700, () => rng.random());
    const state = rng.getState();
    const first = times(700, () => rng.random());
    rng.setState(state);
    expect(times(700, () => rng.random())).toEqual(first);
  });

  it("refuses what would silently draw something else", () => {
    const rng = new PyRandom(1);
    expect(() => new PyRandom(1.5)).toThrow();
    expect(() => rng.choice([])).toThrow();
    expect(() => rng.randint(5, 4)).toThrow();
    expect(() => rng.choices(ITEMS, [1])).toThrow();
  });
});

describe("sha512", () => {
  it("agrees with Node's at every length around the block edges", () => {
    for (const length of [0, 1, 110, 111, 112, 127, 128, 129, 239, 240, 300]) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 37 + length) & 255);
      expect(Buffer.from(sha512(bytes)).toString("hex"), String(length)).toBe(createHash("sha512").update(bytes).digest("hex"));
    }
  });
});
