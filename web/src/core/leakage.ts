/**
 * Who overhears us without being called: `src/passive_leakage.py`, where the rates and their
 * sources are explained. Our radio has spread since 1935 by a light-year a year (`leakageFront`);
 * technology changes only how loud it is, and a listener hears that one light-time later.
 */
import { stateIn } from "./observed";
import type { PyRandom } from "./random";
import type { Star } from "./star";
import { LEAKAGE_START_YEAR, centiLightYears, fusionGenerations, leakageFront, oneWayGenerations, sailGenerations, yearOfGeneration } from "./time";
import type { Stage } from "./timeline";

/** Chance of a generation at ten light-years, at our loudest. */
const BASE_CHANCE = 0.15;
const REFERENCE_LY = 10;
/** Television and radar until the first year; digital and directional links from the second. */
const LOUD_UNTIL = 2000;
const QUIET_FROM = 2075;
const QUIET = 0.4;

/** How loud Earth is, as a share of its peak. */
export function loudness(year: number): number {
  if (year <= LOUD_UNTIL) return 1;
  if (year >= QUIET_FROM) return QUIET;
  return 1 - ((year - LOUD_UNTIL) / (QUIET_FROM - LOUD_UNTIL)) * (1 - QUIET);
}

/** A year in which our technology changed what it lets out, and how much that is since, from 0 to 1. */
export type LeakageChange = [year: number, leaking: number];

/** Earth is quieter from this year on; the years before it stay as loud as they were. `before`: what was let out until now. */
export function changeLeakage(history: LeakageChange[], year: number, before: number, leaking: number): void {
  if (history.length === 0) history.push([LEAKAGE_START_YEAR, before]); // the first, or the first since a save without dates
  history.push([year, leaking]);
}

/** What a listener at this distance hears let out: that of the year our radio left. `now`: what is let out today. */
export function leakageHeardFrom(distance: number, year: number, history: readonly LeakageChange[], now: number): number {
  let heard = history[0]?.[1] ?? now;
  for (const [since, leaking] of history) if (since + distance <= year) heard = leaking;
  return heard;
}

/** Chance that someone at this distance notices us within a generation. `leaking`: what our technology let out in the year they hear. */
export function noticeChance(distance: number, year: number, leaking: number): number {
  const closeness = REFERENCE_LY / distance;
  return BASE_CHANCE * loudness(year - distance) * leaking * Math.min(1, closeness * closeness);
}

export type Answer = "information" | "laser_sail_probe" | "fusion_strike";
const INFORMATION = 0.7;
const LASER_SAIL = 0.25;

/** What they send: words are cheap, a heavy fleet is not. */
export function chooseAnswer(stream: PyRandom): Answer {
  return (["information", "laser_sail_probe", "fusion_strike"] as const)[stream.held(INFORMATION, INFORMATION + LASER_SAIL)]!;
}

export interface Overheard {
  answer: Answer;
  /** When the light of their answer is here, and with it the words, if it is words. */
  light_gen: number;
  /** When what they sent is here. */
  arrival_gen: number;
  /** How far along they are as they send it. */
  stage: Stage | null;
}

/** Whether our radio has reached someone who would attack, as they are now: not as we see them. */
export function mayOverhear(star: Star, generation: number): boolean {
  const year = yearOfGeneration(generation);
  if (!star.has_civilization) return false;
  const { alive, strategy, stage } = stateIn(star, year);
  // Nobody without radio can overhear radio; the Wow! source has an answer of its own.
  return alive && stage !== "PRE_RADIO" && (strategy === "LA" || strategy === "LBA") && !star.is_wow_source && star.distance <= leakageFront(year) && !star.has_detected_earth;
}

/** One generation of listening. Marks the star when it has noticed us; the caller sends off what comes. */
export function listenToEarth(star: Star, generation: number, leaking: number, stream: PyRandom): Overheard | null {
  if (!mayOverhear(star, generation)) return null;
  const year = yearOfGeneration(generation);
  if (!stream.chance(noticeChance(star.distance, year, leaking))) return null;
  star.has_detected_earth = true;
  const answer = chooseAnswer(stream);
  const centi = centiLightYears(star.distance);
  const light = oneWayGenerations(centi);
  const travel = { information: light, laser_sail_probe: sailGenerations(centi), fusion_strike: fusionGenerations(centi) }[answer];
  return { answer, light_gen: generation + light, arrival_gen: generation + travel, stage: stateIn(star, year).stage };
}
