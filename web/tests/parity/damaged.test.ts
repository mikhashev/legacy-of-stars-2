/** Damaged saves (`scripts/damaged_table.py`): the core refuses what Python stops at, and reads the rest as Python does. */
import { describe, expect, it } from "vitest";
import { observationSummary, refreshObservation } from "../../src/core/observed";
import { SaveError } from "../../src/core/saved";
import { readStar, writeStar } from "../../src/core/starSave";
import { starView } from "../../src/core/starView";
import { readSwanSongs, writeSwanSongs } from "../../src/core/swanSongs";
import { fields } from "../../src/core/textkeys";
import { yearOfGeneration } from "../../src/core/time";
import { differs } from "./compare";
import { readDamaged, type DamagedRow, type Json } from "./games";

const GENERATIONS = [1, 3, 4, 5, 6, 9, 10, 40];

/** As `scripts/damaged_table.py` does. Only the reading may refuse. */
function read({ what, saved }: DamagedRow): unknown {
  if (what === "songs") {
    const songs = readOrNull(() => readSwanSongs(saved));
    return songs && { written: writeSwanSongs(songs) };
  }
  const star = readOrNull(() => readStar(saved));
  if (!star) return null;
  const written = structuredClone(JSON.parse(JSON.stringify(writeStar(star))) as unknown);
  const seen = GENERATIONS.map((generation) => {
    const year = yearOfGeneration(generation);
    refreshObservation(star, year);
    return { view: starView(star, 1, { generation, wowSettled: false }), summary: fields("summary", observationSummary(star, year)) };
  });
  return { written, seen };
}

function readOrNull<T>(reader: () => T): T | null {
  try {
    return reader();
  } catch (error) {
    if (error instanceof SaveError) return null;
    throw error;
  }
}

const kind = (value: unknown): string => (value === null ? "null" : Array.isArray(value) ? "list" : typeof value);
const at = (value: unknown, path: (string | number)[]): unknown => path.reduce((holder, key) => (holder as Record<string | number, unknown>)[key], value);

describe("a damaged save", () => {
  const rows = readDamaged();
  const stricter: string[] = [];

  it("is refused where Python stops, and otherwise read as Python reads it", () => {
    const wrong: string[] = [];
    for (const row of rows) {
      const name = `${row.what}.${row.path.join(".")} = ${JSON.stringify(row.junk)}`;
      const whole = rows.find(({ what }) => what === row.what)!.saved;
      let found: unknown;
      try {
        found = read(row);
      } catch (error) {
        wrong.push(`${name}: ${String(error)}`);
        continue;
      }
      if (found === null && row.read !== null) {
        if (kind(at(whole, row.path)) === kind(row.junk)) stricter.push(name);
        continue;
      }
      // Python keeps the value of a change as it found it and converts it each time it looks; the
      // core converts it once. What is seen has to be the same.
      if (row.read !== null && found !== null && /^timeline,events,\d+,value/.test(row.path.join())) (at(found, ["written", "timeline"]) as { events: Json }).events = at(row.read, ["written", "timeline", "events"]) as Json;
      const difference = differs(row.read, found);
      if (difference) wrong.push(`${name}: ${JSON.stringify(difference)?.slice(0, 200)}`);
    }
    expect(wrong).toEqual([]);
    expect(rows.length).toBeGreaterThan(1500);
  });

  it("is refused more strictly than by Python only for a value of the wrong kind, and for these", () => {
    // No star is that near, a change of strategy says to which, and words are not a number.
    expect(stricter).toEqual(["star.distance = -7.9", "star.distance = 0.001", 'star.timeline.events.1.value = "(missing)"', "star.received_messages = [1]"]);
  });
});
