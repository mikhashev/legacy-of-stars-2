/**
 * The ceiling of the mix. One cue alone never reaches it; it exists for the moment several
 * land together, so that no pile-up can leave the output above -1 dBFS whatever the count.
 *
 * A fixed curve and no compressor: nothing pumps the room tone when a cue plays, there is
 * no look-ahead delay, and below the knee the signal passes untouched.
 */

/** Below this the curve is the identity. Every single cue peaks under it (tests/audio). */
export const KNEE = 0.5;
/** The curve never returns more than this: 0.88 is -1.1 dBFS. */
export const CEILING = 0.88;
/** The curve covers sums up to this; anything louder gets the curve's last value. */
export const RANGE = 2;

export function softClip(x: number): number {
  const size = Math.abs(x);
  if (size <= KNEE) return x;
  const span = CEILING - KNEE;
  // tanh leaves the knee with slope 1, so the bend has no corner to hear.
  return Math.sign(x) * (KNEE + span * Math.tanh((size - KNEE) / span));
}

/**
 * The curve for a WaveShaperNode fed with the mix divided by `RANGE`. An odd count puts a
 * point exactly on zero input, so silence in is silence out.
 */
export function limiterCurve(points = 2049): Float32Array {
  const curve = new Float32Array(points);
  const half = (points - 1) / 2;
  for (let i = 0; i < points; i += 1) curve[i] = softClip(((i - half) / half) * RANGE);
  return curve;
}
