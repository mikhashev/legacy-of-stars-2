/**
 * The travel-time rules of `spec/TimeSpec.lean`, the same ones the Python engine follows. Every
 * function here is compared with the table Lean prints at every hundredth of a light-year
 * (tests/unit/core/time.test.ts), as the Python ones are in tests/test_time_spec.py.
 *
 * Worked in whole hundredths of a light-year, as the specification is: no rounding of binary
 * fractions stands between the rule and the answer.
 */
export const YEARS_PER_GENERATION = 25;
export const START_YEAR = 1977;

/** Speeds in thousandths of the speed of light. */
export const SAIL_SPEED = 175;
export const FUSION_SPEED = 120;
/** An ark has to stop at its star, and no fly-by design does. */
export const ARK_SPEED = 50;
export const FLEET_SPEED = 100;

/** A distance in hundredths of a light-year; the catalogue gives at most two decimals. */
export function centiLightYears(distanceLy: number): number {
  const centi = Math.round(distanceLy * 100);
  if (!(centi > 0) || centi / 100 !== distanceLy) throw new RangeError(`not a catalogue distance: ${distanceLy}`);
  return centi;
}

/** Whole-number division rounded up. Exact: everything here is far below 2^53. */
function ceilDiv(a: number, b: number): number {
  return (a + ((b - (a % b)) % b)) / b;
}

/** Generations to cross a distance at a speed, rounded up. */
function travel(centi: number, speedMilli: number): number {
  return ceilDiv(centi * 1000, 100 * YEARS_PER_GENERATION * speedMilli);
}

export const roundTripGenerations = (centi: number): number => Math.max(1, ceilDiv(2 * centi, 2500));
export const oneWayGenerations = (centi: number): number => ceilDiv(roundTripGenerations(centi), 2);
/** From our transmission to the landing of a fleet sent on reading it: light out, 0.1c back. */
export const fleetGenerations = (centi: number): number => Math.max(2, ceilDiv(11 * centi, 2500));
export const arkGenerations = (centi: number): number => travel(centi, ARK_SPEED);
export const launchSeenYears = (centi: number): number => ceilDiv(centi, 100);
export const allClearYears = (centi: number): number => YEARS_PER_GENERATION * fleetGenerations(centi);
export const sailGenerations = (centi: number): number => Math.max(1, travel(centi, SAIL_SPEED));
export const fusionGenerations = (centi: number): number => Math.max(1, travel(centi, FUSION_SPEED));
export const slowFleetGenerations = (centi: number): number => Math.max(1, travel(centi, FLEET_SPEED));

/** From a light-sail probe's launch to its report: the way there, then light back. */
export const probeReportGenerations = (centi: number): number => sailGenerations(centi) + oneWayGenerations(centi);

/** The first year of a generation. */
export const yearOfGeneration = (generation: number, startYear = START_YEAR): number =>
  startYear + (generation - 1) * YEARS_PER_GENERATION;

/** When strong broadcasting began. */
export const LEAKAGE_START_YEAR = 1935;
/** How far Earth's radio has travelled, in light-years: one a year since then. */
export const leakageFront = (year: number): number => Math.max(0, year - LEAKAGE_START_YEAR);

/** How many times fainter than at ten light-years a signal is, in hundredths: `faint` of SignalSpec. */
export const faintness = (lightYears: number): number => Math.max(100, lightYears * lightYears);
