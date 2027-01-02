/**
 * Two scales for a civilization: how much power it commands (Kardashev, with Sagan's number) and
 * how small it can build (Barrow), with the two laws under the second. `src/scales.py` explains
 * them; the rules and their proofs are in `spec/ScaleSpec.lean`. These functions are held to the
 * table it prints (tests/unit/core/scales.test.ts), as the Python ones are. No rule of the game
 * uses them: the interface only shows where a civilization stands (ui/scalesModel.ts).
 *
 * Whole numbers only, and many are far above 2^53: hence BigInt, which divides as Python's `//`
 * does as long as nothing is negative. Sizes are in units of 10^-36 m, in which the Planck length
 * is about 16; energies in 10^-30 J, temperatures in thousandths of a kelvin.
 */
const TEN = BigInt(10);

/** Planck's constant in 10^-42 J s, the speed of light in m/s, Boltzmann's constant in 10^-29 J/K: exact, the SI is defined by them. */
const PLANCK = BigInt(662607015);
const LIGHT = BigInt(299792458);
const BOLTZMANN = BigInt(1380649);
/** Millionths: just below the natural logarithm of two, so that no heat is overstated. */
const LN2 = BigInt(693147);
/** A metre in the unit of sizes. */
export const METRE = TEN ** BigInt(36);

/** Barrow's rungs, from our own size down: the name, and about how small the things handled are. */
export const BARROW_RUNGS: readonly (readonly [name: string, size: bigint])[] = [
  ["I-minus", METRE], // things of our own size
  ["II-minus", METRE / TEN ** BigInt(8)], // genes
  ["III-minus", METRE / TEN ** BigInt(9)], // molecules and their bonds
  ["IV-minus", METRE / TEN ** BigInt(10)], // single atoms
  ["V-minus", METRE / TEN ** BigInt(15)], // the nucleus
  ["VI-minus", METRE / TEN ** BigInt(18)], // quarks and leptons
  ["Omega-minus", BigInt(16)], // space and time: the Planck length
];

/** A whole number not below `least`: the only kind these rules are proved for. */
function whole(value: bigint, least = 0): bigint {
  if (value < BigInt(least)) throw new RangeError(`not a whole number from ${least} up: ${value}`);
  return value;
}

/** Energy of one quantum of light as long as `size`, rounded down. */
export function quantumEnergy(size: bigint): bigint {
  return (PLANCK * LIGHT * TEN ** BigInt(24)) / whole(size, 1);
}

/** How many of Barrow's rungs one has come down who works at `size`: 0 above a metre, 7 at the last. */
export function barrowRung(size: bigint): number {
  whole(size, 1);
  return BARROW_RUNGS.filter(([, reachedAt]) => size <= reachedAt).length;
}

/** Watts of Kardashev's type `tenths / 10` by Sagan's rule: 10^16 W at Type I, ten times more for every tenth. */
export function typePower(tenths: number): bigint {
  if (!Number.isSafeInteger(tenths) || tenths < 0) throw new RangeError(`not a whole number from 0 up: ${tenths}`);
  return TEN ** BigInt(tenths + 6);
}

/**
 * Kardashev's type of so many watts, in hundredths, rounded down; none below zero.
 * Sagan's K = (log10 P - 6) / 10 without a logarithm: ten times K, and sixty more, is one less
 * than the number of digits of P to the tenth power.
 */
export function kardashevType(watts: bigint): number {
  let rest = whole(watts) ** TEN;
  let digits = 1;
  for (; rest >= TEN; rest /= TEN) digits += 1;
  return Math.max(0, digits - 61);
}

/** Least heat of forgetting `bits` bits at this temperature, rounded down. */
export function landauerHeat(bits: bigint, milliKelvin: bigint): bigint {
  return (whole(bits) * whole(milliKelvin) * BOLTZMANN * LN2) / TEN ** BigInt(8);
}
