/** Histories of civilizations in TypeScript: the ones Python rolled, and the rules of `tests/test_civ_timeline.py`. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PyRandom } from "../../../src/core/random";
import { NOBODY, STAGES, diedYear, hasSwanSong, rollTimeline, stageForAge, stateAt, timeline, type CivState, type Stage } from "../../../src/core/timeline";
import { againInTypeScript, type TimelineRow } from "./timelineTable";

const TABLE = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../fixtures/core/timelines.json"), "utf8")) as TimelineRow[];
const living = (stage: Stage = "DIGITAL", strategy = "LR", attitude = 0.5): CivState => ({
  ...NOBODY,
  alive: true,
  stage,
  strategy,
  attitude,
  civ_type: "biological_pure",
  deception: 0.2,
});
const roll = (seed: number, stage: Stage, centuries: number) => rollTimeline(new PyRandom(seed), 0, living(stage), 100 * centuries);

describe("a history", () => {
  it("is the one Python rolls, and reads the same in every year", () => {
    expect(TABLE.length).toBeGreaterThan(250);
    for (const row of TABLE) expect(againInTypeScript(row), JSON.stringify(row.rolled)).toEqual(row);
  });

  it("has nobody before its origin and no change after the end", () => {
    const history = timeline(1000, living(), [
      { year: 1700, kind: "strategy", value: "LA" },
      { year: 1500, kind: "extinct", value: { has_swan_song: true } },
    ]);
    expect(stateAt(history, 999)).toEqual(NOBODY);
    expect(stateAt(history, 1499).alive).toBe(true);
    expect(stateAt(history, 9999)).toEqual(stateAt(history, 1500));
    expect(stateAt(history, 9999)).toMatchObject({ alive: false, died_year: 1500, stage: null, strategy: null });
    expect([diedYear(history), hasSwanSong(history)]).toEqual([1500, true]);
  });

  it("makes everyone post-biological ascended", () => {
    const history = timeline(0, living("INTERSTELLAR"), [{ year: 100, kind: "stage", value: "POST_BIOLOGICAL" }]);
    expect([99, 100].map((year) => stateAt(history, year).civ_type)).toEqual(["biological_pure", "digital_ascended"]);
  });

  it("passes the stages at their ages", () => {
    expect([0, 49.9, 50, 199, 200, 1000, 9999, 10_000, 100_000, 1e9].map(stageForAge)).toEqual(
      [0, 0, 1, 1, 2, 3, 3, 4, 5, 5].map((index) => STAGES[index]),
    );
  });

  it.each([
    ["DIGITAL", 9, 0.016],
    ["INTERSTELLAR", 50, 0.0012],
  ] as const)("ends in the %s age as often as the table says", (stage, centuries, hazard) => {
    const games = 10_000;
    const ended = Array.from({ length: games }, (_, seed) => diedYear(roll(seed, stage, centuries))).filter((year) => year !== null).length;
    const measured = 1 - (1 - ended / games) ** (1 / centuries);
    expect(Math.abs(measured / hazard - 1)).toBeLessThan(0.15);
  });
});
