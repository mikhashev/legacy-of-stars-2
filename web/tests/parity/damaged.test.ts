/** Damaged saves (`scripts/damaged_table.py`): the core refuses what Python stops at, and reads the rest as Python does. */
import { describe, expect, it } from "vitest";
import { observationSummary, refreshObservation } from "../../src/core/observed";
import { SaveError } from "../../src/core/saved";
import { readStar, writeStar } from "../../src/core/starSave";
import { starView } from "../../src/core/starView";
import { readSwanSongs, writeSwanSongs } from "../../src/core/swanSongs";
import { readThreat, threatView, writeThreat } from "../../src/core/threats";
import { fields } from "../../src/core/textkeys";
import { yearOfGeneration } from "../../src/core/time";
import { PyRandom } from "../../src/core/random";
import { Refusal, Session } from "../../src/core/session";
import { differs } from "./compare";
import { readDamaged, type DamagedRow, type Json } from "./games";
import { GAME_DATA } from "../../src/gameData";

const GENERATIONS = [1, 3, 4, 5, 6, 9, 10, 40];

/** As `scripts/damaged_table.py` does. Only the reading may refuse. */
function read({ what, saved }: DamagedRow, whole: Json): unknown {
  if (what === "songs") {
    const songs = readOrNull(() => readSwanSongs(saved));
    return songs && { written: writeSwanSongs(songs) };
  }
  if (what === "threat") {
    const source = readStar(whole);
    const threat = readOrNull(() => ({ read: readThreat(saved, new Map([[source.name, source]])) }));
    if (!threat) return null;
    const listed = threat.read ? [threat.read] : [];
    return { written: listed.map(writeThreat), seen: GENERATIONS.map((generation) => listed.map((one) => threatView(one, 1, generation))) };
  }
  if (what === "game") {
    const session = new Session(GAME_DATA, new PyRandom(5), { entropy: () => 0, now: () => new Date() });
    const seen = readOrNull(() => session.load(JSON.stringify({ format_version: 1, program: saved })));
    return seen && { seen: JSON.parse(seen) as unknown, written: (JSON.parse(session.save()) as { program: unknown }).program };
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
    if (error instanceof SaveError || (error instanceof Refusal && error.cause instanceof SaveError)) return null;
    throw error;
  }
}

const kind = (value: unknown): string => (value === null ? "null" : Array.isArray(value) ? "list" : typeof value);
const at = (value: unknown, path: (string | number)[]): unknown => path.reduce((holder, key) => (holder as Record<string | number, unknown> | null | undefined)?.[key], value);
const put = (value: unknown, path: string[], item: unknown): void => void ((at(value, path.slice(0, -1)) as Record<string, unknown>)[path.at(-1)!] = item);
/** `bool(junk)` of Python. */
const truth = (junk: unknown): boolean => (typeof junk === "object" && junk !== null ? Object.keys(junk).length > 0 : Boolean(junk));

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
        found = read(row, rows[0]!.saved);
      } catch (error) {
        wrong.push(`${name}: ${String(error)}`);
        continue;
      }
      if (found === null && row.read !== null) {
        if (row.junk === "(missing)" || kind(at(whole, row.path)) === kind(row.junk)) stricter.push(name);
        continue;
      }
      // Python keeps the value of a change, and the year of a launch, as it found them and converts
      // them each time it looks; the core converts them once. What is seen has to be the same.
      if (row.read !== null && found !== null && /^timeline,events,\d+,value/.test(row.path.join())) (at(found, ["written", "timeline"]) as { events: Json }).events = at(row.read, ["written", "timeline", "events"]) as Json;
      if (row.read !== null && found !== null && row.path[0] === "launch_year") (at(found, ["written", 0]) as { launch_year: Json }).launch_year = at(row.read, ["written", 0, "launch_year"]) as Json;
      // Python keeps what stands for a flag as it found it, and the core keeps only whether it is true.
      const flag = row.what === "game" && typeof at(whole, row.path) === "boolean" && row.junk !== "(missing)" && typeof row.junk !== "boolean";
      const want = flag ? rows.find((one) => one.what === "game" && one.path.join() === row.path.join() && one.junk === truth(row.junk))!.read : row.read;
      // Rolled from a number nobody can foresee.
      if (name === "game.civ_seed_base = null") put(found, ["written", "civ_seed_base"], at(row.read, ["written", "civ_seed_base"]));
      const difference = differs(want, found);
      if (difference) wrong.push(`${name}: ${JSON.stringify(difference)?.slice(0, 200)}`);
    }
    expect(wrong).toEqual([]);
    expect(rows.length).toBeGreaterThan(1500);
  });

  it("is refused more strictly than by Python only for a value of the wrong kind, and for these; a field left out is never passed over", () => {
    // No star is that near, a change of strategy says to which, and words are not a number.
    const ofAny = (star: string, ...more: string[]): string[] => [`${star}.distance = -7.9`, `${star}.distance = 0.001`, ...more, `${star}.received_messages = [1]`];
    // A seed, a generation and a stage are what they are or the game has no end; every game began in
    // 1977; Python finds a star where it has just put one; and the rest are words and rows again.
    const ofTheGame = [
      ...["seed = -7.9", "seed = 0.001", "state.generation = -7.9", "state.generation = 0.001"],
      ...[7, -7.9, 0.001].map((year) => `state.start_year = ${year}`),
      ...["undiscovered = [1]", 'star_systems = "(missing)"', "star_systems = []", "directors.0.traits = [1]", "active_doctrines = [1]"],
      ...["", "x", "7", " +7 ", "7.5", "GOLDEN"].map((stage) => `pending_launches.0.source_stage = ${JSON.stringify(stage)}`),
      ...["scanned_for_swan_song = [1]", "integration.integration_events = [1]", "discoveries = [1]", 'probes.0.distance_ly = "(missing)"', "achievements = [1]"],
    ].map((name) => `game.${name}`);
    expect(stricter).toEqual([...ofAny("star", 'star.timeline.events.1.value = "(missing)"'), ...ofAny("old star"), "threat.defensive_actions_taken = [1]", ...ofTheGame]);
  });
});
