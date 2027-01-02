/**
 * The two scales against the table Lean prints (`spec/ScaleSpec.lean`): the same comparison
 * `tests/test_time_spec.py` makes for `src/scales.py`. No rule of the game uses them yet, so this
 * is all that holds the two engines together here.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import * as scales from "../../../src/core/scales";

const TABLE = resolve(import.meta.dirname, "../../../..", "spec", "scale_table.csv");
const rows = readFileSync(TABLE, "utf8").trim().split(/\r?\n/).slice(1).map((line) => line.split(",") as [string, string, string, string]);

/** What each rule of the table is in the core. */
const RULES: Record<string, (a: bigint, b: bigint) => bigint | number> = {
  rung_size: (number) => scales.BARROW_RUNGS[Number(number) - 1]![1],
  quantum: (size) => scales.quantumEnergy(size),
  rung: (size) => scales.barrowRung(size),
  type_power: (tenths) => scales.typePower(Number(tenths)),
  kardashev: (watts) => scales.kardashevType(watts),
  heat: (bits, milliKelvin) => scales.landauerHeat(bits, milliKelvin),
};

describe("the two scales", () => {
  it("are the proved table's, digit for digit", () => {
    const seen = new Map<string, number>();
    const wrong: string[] = [];
    for (const [rule, a, b, value] of rows) {
      seen.set(rule, (seen.get(rule) ?? 0) + 1);
      const got = String(RULES[rule]!(BigInt(a), BigInt(b)));
      if (got !== value) wrong.push(`${rule} at ${a}, ${b}: ${got}, proved ${value}`);
    }
    expect(wrong.slice(0, 10)).toEqual([]);
    expect([...seen.keys()].sort()).toEqual(Object.keys(RULES).sort());
    expect(seen.get("rung_size")).toBe(scales.BARROW_RUNGS.length);
    expect(Math.min(...seen.values())).toBeGreaterThan(6);
  });

  it("a size is a whole number above nothing, and nothing else is below nothing", () => {
    for (const size of [BigInt(0), BigInt(-1)]) {
      expect(() => scales.quantumEnergy(size)).toThrow(RangeError);
      expect(() => scales.barrowRung(size)).toThrow(RangeError);
    }
    expect(() => scales.kardashevType(BigInt(-1))).toThrow(RangeError);
    expect(() => scales.landauerHeat(BigInt(-1), BigInt(300000))).toThrow(RangeError);
    expect(() => scales.landauerHeat(BigInt(1), BigInt(-300000))).toThrow(RangeError);
    for (const tenths of [-1, 0.5, Number.NaN]) expect(() => scales.typePower(tenths)).toThrow(RangeError);
    expect(scales.kardashevType(BigInt(0))).toBe(0);
    expect(scales.landauerHeat(BigInt(0), BigInt(0))).toBe(BigInt(0));
  });
});
