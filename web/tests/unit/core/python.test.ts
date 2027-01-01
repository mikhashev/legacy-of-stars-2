/** Python's numbers and strings in TypeScript, against the table Python prints (`scripts/number_table.py`). */
import { describe, expect, it } from "vitest";
import table from "../../../../tests/data/numbers.json";
import { first, fixed, int, length, percent, repr, round, rstrip, split, strip, sum, toFloat, toInt, toJson } from "../../../src/core/python";

const WRITTEN: Record<string, (x: number) => string> = {
  repr,
  fixed0: (x) => fixed(x, 0),
  fixed1: (x) => fixed(x, 1),
  fixed2: (x) => fixed(x, 2),
  signed0: (x) => fixed(x, 0, true),
  signed1: (x) => fixed(x, 1, true),
  percent0: (x) => percent(x, 0),
  percent1: (x) => percent(x, 1),
  int: (x) => BigInt(int(x)).toString(),
  round: (x) => BigInt(round(x)).toString(),
  round1: (x) => repr(round(x, 1)),
  round2: (x) => repr(round(x, 2)),
  round4: (x) => repr(round(x, 4)),
  round6: (x) => repr(round(x, 6)),
};

describe("Python's numbers", () => {
  it.each(table.columns.map((name, at) => [name, at] as const))("%s: written as Python writes them", (name, at) => {
    expect(table.numbers.length).toBeGreaterThan(4000);
    const write = WRITTEN[name]!;
    const wrong = table.numbers.filter((row) => write(Number(row[0])) !== row[at]).map((row) => `${row[0]}: ${row[at]}, not ${write(Number(row[0]))}`);
    expect(wrong).toEqual([]);
  });

  it("has no minus zero among whole numbers", () => {
    expect([round(-0.4), int(-0.9), round(-0), int(-0)].every((x) => Object.is(x, 0))).toBe(true);
    expect(Object.is(round(-0.04, 1), -0)).toBe(true);
  });

  it("sums with nothing lost", () => {
    for (const [row, total] of table.sums as [string[], string][]) expect(repr(sum(row.map(Number))), row.join(" + ")).toBe(total);
  });

  it("writes what is no number", () => {
    expect([NaN, Infinity, -Infinity].map(repr)).toEqual(["nan", "inf", "-inf"]);
    expect(fixed(Infinity, 1, true)).toBe("+inf");
  });

  it("lets no number out of the core that Python could not have", () => {
    expect(toJson({ a: [1, 0.5, null, "x"] })).toBe('{"a":[1,0.5,null,"x"]}');
    for (const number of [1 / 0, -1 / 0, 0 / 0]) expect(() => toJson({ star: [{ distance: number }] })).toThrow(/^distance is/);
  });
});

describe("Python's strings", () => {
  it.each(table.texts)("$text", ({ text, ...want }) => {
    expect({ strip: strip(text), rstrip: rstrip(text), length: length(text), first3: first(text, 3) }).toEqual(want);
  });

  it("are read as numbers, and cut into words, as Python printed these", () => {
    const whole = ["7", " +7 ", "-0", "1_0", "1__0", "_1", "7.5", "0x1", "", "1e3", "\u00a05"];
    expect(whole.map(toInt)).toEqual([7, 7, 0, 10, null, null, null, null, null, null, 5]);
    const fractions = ["7", "7.", "\t.5 ", "1e3", "1_0.2_5", "1._5", ".", "1e", "-2.5E-1", "inf"];
    expect(fractions.map(toFloat)).toEqual([7, 7, 0.5, 1000, 10.25, null, null, null, -0.25, null]);
    expect(split("a\u00a0b\tc  d\x1ce\ufeff ")).toEqual(["a", "b", "c", "d", "e\ufeff"]);
  });
});
