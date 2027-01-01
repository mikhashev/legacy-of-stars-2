/**
 * The known planets of the catalogue's stars: `data/exoplanets.json`, read from the NASA
 * Exoplanet Archive by `tools/astronomy/fetch_exoplanets.py`. A planet is shown from the year
 * it was found: in 1977 nobody knew of one around another star. After the day the file was
 * made the game adds nothing of its own.
 */
import data from "../../../../data/exoplanets.json";

export interface KnownPlanet {
  /** Its letter in the system, as astronomers write it: "b", "c". */
  letter: string;
  /** The year it was found. */
  year: number;
  /** Semi-major axis of its orbit, in astronomical units. */
  au: number;
  /** The archive flags its existence as disputed. */
  disputed: boolean;
}

const STARS = data.stars as Record<string, KnownPlanet[]>;

/** The year the archive was read: what was found later is not in the file. */
export const ARCHIVE_YEAR = Number(data.retrieved.slice(0, 4));

/** The planets of `star` found by `year`, nearest to the star first. */
export function planetsKnownBy(star: string, year: number): KnownPlanet[] {
  return (STARS[star] ?? []).filter((planet) => planet.year <= year);
}
