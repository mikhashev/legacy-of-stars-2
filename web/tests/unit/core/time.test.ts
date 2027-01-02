/**
 * The TypeScript travel times against the tables Lean prints (`spec/`), at every hundredth of a
 * light-year from 1 to 1,800: the same comparison `tests/test_time_spec.py` makes for Python.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import * as time from "../../../src/core/time";
import { WORLDS } from "../../../src/core/worlds";

const ROOT = resolve(import.meta.dirname, "../../../..");
const LAST = 180_000;
const csv = (name: string): string[][] =>
  readFileSync(resolve(ROOT, "spec", name), "utf8").trim().split(/\r?\n/).map((line) => line.split(","));

const RULES: Record<string, (centi: number) => number> = {
  round_trip: time.roundTripGenerations,
  one_way: time.oneWayGenerations,
  fleet: time.fleetGenerations,
  ark: time.arkGenerations,
  launch_seen: time.launchSeenYears,
  all_clear: time.allClearYears,
  sail: time.sailGenerations,
  fusion: time.fusionGenerations,
  slow_fleet: time.slowFleetGenerations,
  probe_report: time.probeReportGenerations,
};

describe("travel times", () => {
  it("are the proved table's at every hundredth of a light-year", () => {
    const [header, ...rows] = csv("time_table.csv");
    const columns = header!.slice(1);
    expect(new Set(columns)).toEqual(new Set(Object.keys(RULES)));
    const wrong: string[] = [];
    let compared = 0;
    rows.forEach((row, index) => {
      const end = index + 1 < rows.length ? Number(rows[index + 1]![0]) : LAST + 1;
      for (let centi = Number(row[0]); centi < end; centi += 1) {
        columns.forEach((column, at) => {
          compared += 1;
          const got = RULES[column]!(centi);
          if (got !== Number(row[at + 1])) wrong.push(`${column} at ${centi / 100}: ${got}, proved ${row[at + 1]}`);
        });
      }
    });
    expect(wrong.slice(0, 10)).toEqual([]);
    expect(compared).toBe(columns.length * (LAST - 100 + 1));
  });

  it("the leakage front and the fading with distance are the second table's", () => {
    const rows = csv("signal_table.csv").slice(1);
    const seen = { front: 0, faint: 0 };
    for (const [rule, at, value] of rows) {
      if (rule === "front") expect(time.leakageFront(Number(at)), `year ${at}`).toBe(Number(value));
      else if (rule === "faint") expect(time.faintness(Number(at)), `${at} ly`).toBe(Number(value));
      else continue;
      seen[rule] += 1;
    }
    expect(Math.min(seen.front, seen.faint)).toBeGreaterThan(100);
  });

  it("the worlds with a lifetime have the neighbours the third table gives them", () => {
    const proved = new Map(csv("neighbour_table.csv").filter(([rule]) => rule === "neighbours").map(([, at, value]) => [Number(at), Number(value)]));
    for (const { lifetime, birth_every } of [WORLDS.ancient, WORLDS.rare])
      expect(Math.floor((1000 * lifetime!) / birth_every)).toBe(proved.get(lifetime!));
  });

  it("every star of the catalogue has a distance these rules can take exactly", () => {
    const text = readFileSync(resolve(ROOT, "data", "star_catalog.json"), "utf8");
    const distances = [...text.matchAll(/"distance(?:_ly)?":\s*([\d.]+)/g)].map((match) => Number(match[1]));
    expect(distances.length).toBeGreaterThan(90);
    for (const distance of distances) expect(time.centiLightYears(distance) / 100).toBeCloseTo(distance, 9);
  });

  it("the reply of 1977 lands in 3777 and can be answered no sooner than 5577", () => {
    expect(time.yearOfGeneration(1 + time.oneWayGenerations(LAST))).toBe(3777);
    expect(time.yearOfGeneration(1 + time.roundTripGenerations(LAST))).toBe(5577);
  });
});
