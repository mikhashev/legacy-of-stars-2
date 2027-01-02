/** Stars Python made and looked at (`scripts/star_table.py`), and the same made and looked at by the TypeScript core. */
import { describe as tell, hearsSwanSong, observed, observedYear, recordObservation, refreshObservation, silentYears, skyChange } from "../../../src/core/observed";
import { PyRandom } from "../../../src/core/random";
import { distancePrior, habitability, newStar, rollProfile, type CatalogEntry, type Star } from "../../../src/core/star";
import { readStar, writeStar, type SavedStar } from "../../../src/core/starSave";
import { fields } from "../../../src/core/textkeys";
import type { CivState } from "../../../src/core/timeline";
import { WORLDS } from "../../../src/core/worlds";

interface Reading {
  year: number;
  knowledge: number;
  state: CivState;
  change: string | null;
  description: { text: string; text_key: string };
  [other: string]: unknown;
}
interface Watched {
  readings: Reading[];
  after: SavedStar;
}
export interface StarGame {
  seed: number;
  /** The next number of the stream after the whole catalogue was rolled. */
  next: number;
  stars: { entry: CatalogEntry; made: SavedStar; watched?: Watched; without_history?: Watched; rolled_again: SavedStar }[];
}
export interface StarTable {
  habitability: [type: string | null, weight: number][];
  prior: [distance: number, prior: number][];
  games: StarGame[];
}

function watchAgain(star: Star, { readings }: Watched): Watched {
  let before = observed(star, readings[0]!.year - 25);
  const again = readings.map(({ year, knowledge }): Reading => {
    star.knowledge = knowledge;
    const state = observed(star, year);
    const swanSong = hearsSwanSong(star, year);
    const change = skyChange(before, state, swanSong);
    before = state;
    const found = { year, knowledge, observed_year: observedYear(star, year), state, silent: silentYears(star, year), swan_song: swanSong, change };
    const died = refreshObservation(star, year);
    const description = fields("text", tell(star, year)) as Reading["description"];
    recordObservation(star, year, change !== null);
    const repeated = recordObservation(star, year, change !== null) !== null;
    return { ...found, died, fields: [star.is_extinct, star.extinct_years_ago, star.has_swan_song], description, repeated };
  });
  return { readings: again, after: writeStar(star) };
}

export function gameInTypeScript({ seed, stars }: StarGame): StarGame {
  const stream = new PyRandom(seed);
  const made = stars.map(({ entry }) => newStar(entry, stream, seed, WORLDS.crowded));
  const next = stream.random();
  return {
    seed,
    next,
    stars: stars.map(({ entry, watched, without_history }, number) => {
      const star = made[number]!;
      const row = { entry, made: writeStar(star) };
      const seen = watched && watchAgain(star, watched);
      const old = without_history && watchAgain(readStar({ ...row.made, timeline: null }), without_history);
      rollProfile(star, new PyRandom(`again:${seed}:${number}`), seed, WORLDS.crowded);
      return { ...row, ...(seen ? { watched: seen } : {}), ...(old ? { without_history: old } : {}), rolled_again: writeStar(star) };
    }),
  };
}

export const ratesInTypeScript = (table: StarTable): Pick<StarTable, "habitability" | "prior"> => ({
  habitability: table.habitability.map(([type]) => [type, habitability(type)]),
  prior: table.prior.map(([distance]) => [distance, distancePrior(distance)]),
});
