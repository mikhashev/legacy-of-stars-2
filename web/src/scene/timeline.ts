/**
 * The arithmetic behind everything on the map that moves, as pure functions: no Three.js, no
 * DOM, no state. `tests/unit/scene/timeline.test.ts` exercises this file directly.
 *
 * None of it is a rule. A rule lives in the engine; this is presentation arithmetic
 * (DEMO_PLAN 5.1): unit conversion, and interpolation between two engine states while scene
 * time glides from one generation to the next.
 *
 * - One generation is 25 years (`ViewState.year = start_year + (generation - 1) * 25`), so a
 *   signal covers 25 light-years per generation, and a light front is that many light-years out.
 * - `status.broadcast_radius` is the leakage front in light-years and grows by the same amount.
 * - A fleet at rest is drawn where `threats[].inferred_distance_ly` says it must be. Between
 *   two states it is interpolated between the two values the engine gave; no speed is applied
 *   here. `ATTACK_SPEED_C` is only what the caption prints, and the unit test holds it to the
 *   engine's own positions in every fixture.
 * - A Genesis ark's `seed_gen` and `arrival_gen` come from the engine; the map interpolates.
 *
 * The single free variable is **scene time `t`**, a continuous generation number: it equals
 * `ViewState.generation` when the map is at rest and glides to the new value after a handover.
 */

/** Years in one generation (docs/reference/web_contract.md: `year = start_year + (generation - 1) * 25`). */
export const YEARS_PER_GENERATION = 25;

/** Light-years a signal covers in one generation (25 years at c). */
export const LY_PER_GENERATION = 25;

/**
 * Fraction of c per `threats[].attack_type`: a copy of the engine's `ATTACK_SPEED_C`
 * (`src/attack_warning.py`), read only by the fleet caption. No position is computed from it;
 * `tests/scene/look.spec.ts` holds it to the engine's `inferred_distance_ly`.
 */
export const ATTACK_SPEED_C: Readonly<Record<string, number>> = {
  fleet: 0.1,
  laser_sail_probe: 0.175,
  fusion_strike: 0.12,
  wow_fleet: 0.1,
  genesis_fleet: 0.1,
  mirror_fleet: 0.1,
};

/** How long, in generations of scene time, a sphere keeps fading after it has arrived. */
export const FADE_TAIL_GENERATIONS = 0.35;

/** Opacity a sphere has left at the moment it reaches its destination. */
export const ARRIVAL_OPACITY = 0.55;

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

/** Cubic ease-in-out on [0, 1]; the curve the scene-time glide uses. */
export function easeInOut(x: number): number {
  const p = clamp01(x);
  return p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
}

/** Generations something covers `distanceLy` in, at `speedC` times the speed of light. */
export function travelGenerations(distanceLy: number, speedC = 1): number {
  const speed = Math.max(1e-6, speedC);
  return Math.max(0, distanceLy) / (speed * LY_PER_GENERATION);
}

/* ------------------------------------------------------------------ light spheres */

/**
 * Radius, in light-years, of the sphere of our transmission at scene time `t`:
 * `min(distance, 25 * (t - generation))`, never negative. The message has not left yet
 * while `t < generation`, and stops growing once its light has reached the star.
 */
export function messageRadiusLy(sentGen: number, distanceLy: number, t: number): number {
  const elapsed = t - sentGen;
  if (elapsed <= 0) return 0;
  return Math.min(Math.max(0, distanceLy), LY_PER_GENERATION * elapsed);
}

/**
 * Opacity multiplier for an expanding sphere: it dims as it grows (a fixed amount of light
 * spread over a bigger shell) and dies off within `FADE_TAIL_GENERATIONS` of arriving.
 * `elapsedGen` is generations since launch, `travelGen` the flight time.
 */
export function expandingFade(elapsedGen: number, travelGen: number): number {
  if (elapsedGen <= 0) return 0;
  if (travelGen <= 0) return 0;
  const p = elapsedGen / travelGen;
  if (p <= 1) return 1 - (1 - ARRIVAL_OPACITY) * p;
  const over = elapsedGen - travelGen;
  return Math.max(0, ARRIVAL_OPACITY * (1 - over / FADE_TAIL_GENERATIONS));
}

/** Opacity of our transmission's sphere at scene time `t`. */
export function messageFade(sentGen: number, distanceLy: number, t: number): number {
  return expandingFade(t - sentGen, travelGenerations(distanceLy));
}

/**
 * The generation a reply left the star: `next_reply_window_gen` is when it would *land* on Earth, and
 * it flew at light speed, so it started `distance / 25` generations earlier. The engine only
 * ever states the arrival, which is why this is derived here and not read off the state.
 */
export function replyLaunchGen(nextResponseGen: number, distanceLy: number): number {
  return nextResponseGen - travelGenerations(distanceLy);
}

/** Radius, in light-years, of an inbound reply's sphere (centred on the star). */
export function replyRadiusLy(nextResponseGen: number, distanceLy: number, t: number): number {
  const elapsed = t - replyLaunchGen(nextResponseGen, distanceLy);
  if (elapsed <= 0) return 0;
  return Math.min(Math.max(0, distanceLy), LY_PER_GENERATION * elapsed);
}

/** Opacity of an inbound reply's sphere. */
export function replyFade(nextResponseGen: number, distanceLy: number, t: number): number {
  return expandingFade(t - replyLaunchGen(nextResponseGen, distanceLy), travelGenerations(distanceLy));
}

/* ------------------------------------------------------------------ message pulses */

/**
 * How far along the Earth -> star line our transmission has got at scene time `t`, as a
 * fraction of the trip: `min(1, 25 * (t - generation) / distance)`, never below 0.
 *
 * This is the same physics as `messageRadiusLy` - the sphere's radius divided by the
 * distance - stated as a position rather than a size, because the pulse that carries the
 * "arrives Gen N" label travels *along* the line while the sphere expands around Earth.
 */
export function messageProgress(sentGen: number, distanceLy: number, t: number): number {
  const distance = Math.max(0, distanceLy);
  // A system at zero distance (nothing in the catalogue, but the arithmetic must not divide
  // by it) is reached the instant the message leaves.
  if (distance === 0) return t >= sentGen ? 1 : 0;
  return clamp01((LY_PER_GENERATION * (t - sentGen)) / distance);
}

/**
 * The same fraction for an inbound reply, measured from the star towards Earth. The engine
 * only states when the reply *lands* (`next_reply_window_gen`), so the launch is walked back
 * through `replyLaunchGen` exactly as the reply sphere does.
 */
export function replyProgress(nextResponseGen: number, distanceLy: number, t: number): number {
  return messageProgress(replyLaunchGen(nextResponseGen, distanceLy), distanceLy, t);
}

/* ------------------------------------------------------------------ fleets and arks */

/** Fraction of the Earth -> target flight a Genesis ark has covered at scene time `t`. */
export function arkProgress(seedGen: number, arrivalGen: number, t: number): number {
  const span = arrivalGen - seedGen;
  if (span <= 0) return 1;
  return clamp01((t - seedGen) / span);
}

/* ------------------------------------------------------------------ leakage front */

/**
 * The leakage front in light-years at scene time `t`. `status.broadcast_radius` is its value
 * at `targetGen` (the generation the state describes), and it grows 25 LY per generation, so
 * mid-glide the front sits `25 * (targetGen - t)` behind that.
 */
export function leakageRadiusLy(broadcastRadiusLy: number, targetGen: number, t: number): number {
  return Math.max(0, broadcastRadiusLy - LY_PER_GENERATION * (targetGen - t));
}

/* ------------------------------------------------------------------ fronts, years, fleets */

/**
 * How brightly a light front is drawn. It belongs to the transmissions of one generation and
 * is whole while any of them is on its way; it fades over the last `FADE_TAIL_GENERATIONS`
 * before the generation in which the engine has the last of them arrive, so that at rest a
 * front is on the map exactly as long as a beam it belongs to.
 */
export function frontOpacity(sentGen: number, lastArrivalGen: number, t: number): number {
  if (t <= sentGen) return 0;
  return clamp01((lastArrivalGen - t) / FADE_TAIL_GENERATIONS);
}

/**
 * The calendar year a generation begins in, from the year and generation of the state in
 * hand. A conversion of units by the contract's own formula, not a rule.
 */
export function yearOfGeneration(stateYear: number, stateGeneration: number, generation: number): number {
  return stateYear + (generation - stateGeneration) * YEARS_PER_GENERATION;
}

/**
 * The year the engine has our transmission arrive. It does not publish that year, but it
 * publishes `expected_reply_year = send year + 2 x (its receipt delay)`, so the receipt year
 * is the midpoint. Nothing is rounded here: the delay is the engine's own.
 */
export function receiptYear(sentYear: number, expectedReplyYear: number): number {
  return sentYear + (expectedReplyYear - sentYear) / 2;
}

/**
 * Where a fleet is drawn, in light-years from Earth, while scene time glides from the
 * generation of one state (`fromLy`) to the next (`toLy`). At rest it is exactly `toLy`, the
 * engine's `inferred_distance_ly`.
 */
export function fleetDistanceLy(fromLy: number | null, toLy: number, fromGen: number, toGen: number, t: number): number {
  if (fromLy === null || toGen <= fromGen) return toLy;
  const k = clamp01((t - fromGen) / (toGen - fromGen));
  return fromLy + (toLy - fromLy) * k;
}

/** The speed the caption may print for an attack type, or null when the type is not in the table. */
export function captionSpeedC(attackType: string | null | undefined): number | null {
  if (!attackType) return null;
  return ATTACK_SPEED_C[attackType] ?? null;
}
