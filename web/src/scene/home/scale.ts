/**
 * The arithmetic of the Home view, as pure functions (DEMO_PLAN 5.6). Nothing here is stored:
 * a light time is computed from a distance each time it is shown.
 *
 * The Home view is the one place on the board where a radius is logarithmic, and it says so
 * on screen: the planets span a factor of a hundred in distance, and on a linear scale the
 * inner four would be one dot.
 */

/** One-way light time across one astronomical unit, 499.0048 s: both lengths are exact by definition. */
export const LIGHT_SECONDS_PER_AU = 149_597_870.7 / 299_792.458;

/** The distances that map to the centre and to the rim of the drawing, in astronomical units. */
export const INNER_AU = 0.2;
export const OUTER_AU = 60;

/**
 * Radius of an orbit in the drawing, as a share of the rim radius: 0 at `INNER_AU`, 1 at
 * `OUTER_AU`, and in between proportional to the logarithm of the distance.
 */
export function orbitRadius(semiMajorAxisAu: number, inner: number = INNER_AU, outer: number = OUTER_AU): number {
  return Math.log(semiMajorAxisAu / inner) / Math.log(outer / inner);
}

/**
 * The distances that map to the centre and to the rim for another star's planets. Each system
 * has its own scale, and the drawing says so: the seven planets of TRAPPIST-1 would all fit
 * well inside the orbit of Mercury.
 */
export function rangeOf(axes: readonly number[]): { inner: number; outer: number } {
  if (axes.length === 0) return { inner: INNER_AU, outer: OUTER_AU };
  const nearest = Math.min(...axes);
  const farthest = Math.max(...axes);
  // The nearest orbit stands clear of the star's own image, the farthest near the rim.
  const span = Math.max(4, farthest / nearest);
  return { inner: nearest / span ** 0.5, outer: farthest * span ** 0.08 };
}

/** One-way light time from the Sun, in seconds. */
export function lightSeconds(semiMajorAxisAu: number): number {
  return LIGHT_SECONDS_PER_AU * semiMajorAxisAu;
}

export type Duration =
  | { unit: "seconds"; seconds: number }
  | { unit: "minutes"; minutes: number; seconds: number }
  | { unit: "hours"; hours: number; minutes: number };

/**
 * A light time in the largest two units that fit, rounded to the smaller of them: seconds up
 * to a minute, minutes and seconds up to an hour, hours and minutes beyond.
 */
export function duration(totalSeconds: number): Duration {
  const seconds = Math.round(totalSeconds);
  if (seconds < 60) return { unit: "seconds", seconds };
  if (seconds < 3600) return { unit: "minutes", minutes: Math.floor(seconds / 60), seconds: seconds % 60 };
  const minutes = Math.round(totalSeconds / 60);
  return { unit: "hours", hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}
