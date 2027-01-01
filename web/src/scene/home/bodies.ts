/**
 * The bodies of the Home view (DEMO_PLAN 3.5 and 5.6): the Sun's planets and Pluto, each with
 * its mean distance from the Sun and the page that number was read from. A body without a
 * source is not drawn; nothing here is a position for a date.
 *
 * The distances are the row "Distance from Sun (10^6 km)" of NASA's Planetary Fact Sheet
 * (https://nssdc.gsfc.nasa.gov/planetary/factsheet/, author and curator Dr. David R. Williams,
 * page dated 13 November 2026, opened 2027-01-01). The astronomical unit is the defined
 * 149,597,870.7 km.
 *
 * The nearest and farthest a body comes to Earth are the rows "Distance from Earth, Minimum
 * and Maximum (10^6 km)" of each body's own fact sheet in the same directory (`<body>fact.html`,
 * opened 2027-01-01). They come from the real, elliptical orbits: Mars comes within 54.6
 * million km, where circles at the mean distances would say 78.
 *
 * When `docs/legacy-of-stars-2/science-basis.md` gets its own table of
 * bodies, this file is checked against it.
 */

export type BodyKind = "planet" | "dwarf_planet";

export interface HomeBody {
  /** Stable id; its name is the string `scene.home.body.<id>`. */
  id: string;
  kind: BodyKind;
  /** Mean distance from the Sun as the source prints it, in millions of kilometres. */
  sunDistanceMillionKm: number;
  /** The same distance in astronomical units: the semi-major axis the orbit is drawn at. */
  semiMajorAxisAu: number;
  /** The nearest and the farthest it comes to Earth, in astronomical units; `null` for Earth. */
  earthRangeAu: { nearest: number; farthest: number } | null;
  /** The page the distance was read from. */
  source: string;
}

/** The defined astronomical unit, in millions of kilometres. */
export const AU_MILLION_KM = 149.5978707;

const FACT_SHEET = "https://nssdc.gsfc.nasa.gov/planetary/factsheet/";

function body(id: string, kind: BodyKind, sunDistanceMillionKm: number, fromEarthMillionKm: readonly [number, number] | null): HomeBody {
  return {
    id,
    kind,
    sunDistanceMillionKm,
    semiMajorAxisAu: sunDistanceMillionKm / AU_MILLION_KM,
    earthRangeAu: fromEarthMillionKm && {
      nearest: fromEarthMillionKm[0] / AU_MILLION_KM,
      farthest: fromEarthMillionKm[1] / AU_MILLION_KM,
    },
    source: FACT_SHEET,
  };
}

export const HOME_BODIES: readonly HomeBody[] = [
  body("mercury", "planet", 57.9, [77.3, 221.9]),
  body("venus", "planet", 108.2, [38.2, 261.0]),
  body("earth", "planet", 149.6, null),
  body("mars", "planet", 228.0, [54.6, 401.4]),
  body("jupiter", "planet", 778.5, [588.5, 968.5]),
  body("saturn", "planet", 1432.0, [1205.5, 1658.6]),
  body("uranus", "planet", 2867.0, [2580.6, 3153.5]),
  body("neptune", "planet", 4515.0, [4319.0, 4711.0]),
  body("pluto", "dwarf_planet", 5906.4, [4284.7, 7528.0]),
];

/** The bodies that may be drawn: the ones that say where their number came from. */
export function drawableBodies(bodies: readonly HomeBody[] = HOME_BODIES): HomeBody[] {
  return bodies.filter((entry) => entry.source.trim() !== "" && entry.semiMajorAxisAu > 0);
}
