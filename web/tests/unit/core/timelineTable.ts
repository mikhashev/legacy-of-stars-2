/** A history Python rolled (`scripts/timeline_table.py`), and the same one rolled by the TypeScript core. */
import { PyRandom } from "../../../src/core/random";
import { diedYear, hasSwanSong, rollTimeline, stateAt, timeline, type CivState, type Timeline } from "../../../src/core/timeline";

export interface TimelineRow {
  /** The seed of the stream, the horizon and the first year of change; null for one that was not rolled. */
  rolled: [seed: string, horizon: number, firstChange: number | null] | null;
  timeline: Timeline;
  died_year: number | null;
  has_swan_song: boolean;
  states: [year: number, state: CivState][];
}

export function againInTypeScript({ rolled, timeline: want, states }: TimelineRow): TimelineRow {
  const { origin_year: origin, initial, events } = want;
  const history = rolled
    ? rollTimeline(new PyRandom(rolled[0] === "nobody" ? 0 : rolled[0]), origin, initial, rolled[1], rolled[2] ?? undefined)
    : timeline(origin, initial, events);
  return {
    rolled,
    timeline: history,
    died_year: diedYear(history),
    has_swan_song: hasSwanSong(history),
    states: states.map(([year]) => [year, stateAt(history, year)]),
  };
}
