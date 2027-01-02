/** Who overhears us and what flies at us: as in Python, and never sooner than light allows. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { listenToEarth, loudness, mayOverhear, noticeChance } from "../../../src/core/leakage";
import { PyRandom } from "../../../src/core/random";
import type { Star } from "../../../src/core/star";
import { readStar } from "../../../src/core/starSave";
import { inferredDistance, isDefended, launchYear, readThreat, typeLabel } from "../../../src/core/threats";
import { yearOfGeneration } from "../../../src/core/time";
import { threatsInTypeScript, type ThreatsTable } from "./threatsTable";

const TABLE = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../fixtures/core/threats.json"), "utf8")) as ThreatsTable;

const hostile = (distance: number, more: object = {}): Star =>
  readStar({ name: "X", distance, has_civilization: true, civilization_stage: "DIGITAL", true_strategy: "LA", ...more });

describe("our radio", () => {
  it("is overheard by the same chance, in the same generation, with the same answer as in Python", () => {
    const again = threatsInTypeScript({ ...TABLE, landed: [] });
    expect(again.chances).toEqual(TABLE.chances);
    TABLE.overheard.forEach((row, at) => expect(again.overheard[at], `seed ${row.seed}`).toEqual(row));
  });

  it("is loudest until 2000 and three fifths quieter from 2075", () => {
    expect([1935, 2000, 2075, 9000].map(loudness)).toEqual([1, 1, 0.4, 0.4]);
    expect(loudness(2037.5)).toBeCloseTo(0.7);
    expect(noticeChance(10, 1977, 1)).toBe(0.15);
    expect(noticeChance(1, 1977, 1)).toBe(0.15);
    expect(noticeChance(20, 1977, 1)).toBe(0.0375);
    expect(noticeChance(5, 1977, 0)).toBe(0);
  });

  it("is heard by nobody it has not reached, and by nobody who is friendly, dead, without radio, or has an answer of their own", () => {
    // In generation 1, in 1977, it has come 42 light-years.
    expect([42, 42.01].map((distance) => mayOverhear(hostile(distance), 1))).toEqual([true, false]);
    for (const more of [{ true_strategy: "LB" }, { is_extinct: true }, { civilization_stage: "PRE_RADIO" }, { has_civilization: false }, { is_wow_source: true }, { has_detected_earth: true }])
      expect(mayOverhear(hostile(5, more), 1), JSON.stringify(more)).toBe(false);
  });

  it("brings nothing here before the light of its launch", () => {
    for (let seed = 0; seed < 3000; seed += 1) {
      const distance = (130 + ((seed * 37) % 9000)) / 100;
      const heard = listenToEarth(hostile(distance), 6, 1, new PyRandom(seed));
      if (!heard) continue;
      expect(25 * (heard.light_gen - 6)).toBeGreaterThanOrEqual(distance);
      expect(heard.arrival_gen).toBeGreaterThanOrEqual(heard.light_gen);
    }
  });
});

describe("a fleet", () => {
  it("is seen, defended against and lands as in Python", () => {
    const again = threatsInTypeScript({ chances: [], overheard: [], landed: TABLE.landed });
    TABLE.landed.forEach((row, at) => expect(again.landed[at], JSON.stringify(row.threat)).toEqual(row));
  });

  it("of an old save left in time to come when it is due and to be seen when it was listed", () => {
    const star = hostile(11.9);
    for (const type of ["fleet", "laser_sail_probe", "fusion_strike"])
      for (const [detected, arrival] of [[5, 6], [5, 30]]) {
        const threat = readThreat({ source: "X", arrival_gen: arrival, detected_gen: detected, attack_type: type }, new Map([["X", star]]))!;
        expect(launchYear(threat) + 12).toBeLessThanOrEqual(yearOfGeneration(detected!));
        expect(inferredDistance(threat, yearOfGeneration(arrival!))).toBe(0);
        expect(inferredDistance(threat, launchYear(threat))).toBe(11.9);
      }
  });

  it("is dropped when its star is not in the save", () => {
    expect(readThreat({ source: "Nowhere", arrival_gen: 5 }, new Map())).toBeNull();
    const threat = readThreat({ source: "X", arrival_gen: 5, defensive_actions_taken: ["Evacuation"] }, new Map([["X", hostile(5)]]))!;
    expect([isDefended(threat, "evacuate"), isDefended(threat, "emergency"), typeLabel("void_lance")]).toEqual([true, false, "void lance"]);
  });
});
