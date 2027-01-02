/**
 * A star and whoever lives there, or lived: the truth, which the player never sees as such. What
 * of it can be seen from Earth is in `observed.ts`. Ported from `StarSystem` of
 * `src/legacy_of_stars_v3.py`, where the chances below are explained.
 */
import type { Letter } from "./letters";
import type { Observation } from "./observed";
import { int, round, strip } from "./python";
import { PyRandom } from "./random";
import type { Words } from "./textkeys";
import { START_YEAR } from "./time";
import { HORIZON_YEARS, NOBODY, rollTimeline, stageForAge, timeline, type CivState, type Stage, type Timeline } from "./timeline";
import { shareOfDead, type World } from "./worlds";

/** A row of `data/star_catalog.json`. */
export interface CatalogEntry {
  name: string;
  distance: number;
  spectral_type?: string | null;
  ra?: number | null;
  dec?: number | null;
}

export interface Star {
  readonly name: string;
  /** In light-years. */
  readonly distance: number;
  readonly spectral_type: string | null;
  readonly ra: number | null;
  readonly dec: number | null;

  has_civilization: boolean;
  civilization_age: number;
  /** As founded; null for one that had died out by 1977. */
  civilization_stage: Stage | null;
  civilization_attitude: number;
  civilization_type: string | null;
  true_strategy: string | null;
  deception_level: number;
  /** Null where nobody lives, and in a save older than histories: that civilization never changes. */
  timeline: Timeline | null;

  /** The death as seen from Earth this year, not as it is: `refreshObservation` keeps these. */
  is_extinct: boolean;
  extinct_years_ago: number | null;
  has_swan_song: boolean | null;

  /** In per cent. */
  knowledge: number;
  observations: Observation[];
  messages_sent: Letter[];
  /** Answers on their way, and the generation each arrives in. */
  pending_responses: [words: Words, generation: number][];
  received_messages: Words[];
  /** An ark of ours went there. */
  is_seeded: boolean;
  has_detected_earth: boolean;
  is_wow_source: boolean;
}

const BASE_CIV_CHANCE = 0.32;
const EXTINCT_AT_CREATION_CHANCE = 0.15;
const SWAN_SONG_CHANCE = 0.8;
/** An age of a century is where we are. */
const HUMAN_AGE = 100;

const HABITABILITY: Record<string, number> = { G: 1, K: 1, M: 0.6, F: 0.6, A: 0.1, O: 0, B: 0, L: 0, T: 0, Y: 0 };

/** How likely a star of this type is to host life; 1 is a main-sequence star like ours. */
export function habitability(spectralType: string | null): number {
  const type = strip((spectralType ?? "").split("(")[0]!).toUpperCase();
  if (!type) return 1;
  // White dwarfs, and stars that live a few million years, whatever their luminosity class.
  if (/^[DOB]/.test(type)) return 0;
  if (type.includes("III")) return 0; // a giant: the old habitable zone is gone
  if (type.includes("IV") && !type.includes("IV-V")) return 0.5;
  return HABITABILITY[type[0]!] ?? 0.5;
}

const NEAR_LY = 60;
const FAR_LY = 160;
const FAR_PRIOR = 0.35;

/** Of the far stars less is known: the chance falls from 1 at 60 light-years to 0.35 at 160. */
export function distancePrior(distance: number): number {
  if (distance <= NEAR_LY) return 1;
  if (distance >= FAR_LY) return FAR_PRIOR;
  const near = Math.log(NEAR_LY);
  return 1 + ((Math.log(distance) - near) / (Math.log(FAR_LY) - near)) * (FAR_PRIOR - 1);
}

/** The stream a star's history is rolled from: its own, so that no history shifts another roll of the game. */
export const historyStream = (seedBase: number, name: string): PyRandom => new PyRandom(`${seedBase}:${name}`);

/** A star of the catalogue with its people rolled from `rng`. `seedBase` is the seed of the game's histories. */
export function newStar(entry: CatalogEntry, rng: PyRandom, seedBase: number, world: World): Star {
  const star: Star = {
    name: entry.name,
    distance: entry.distance,
    spectral_type: entry.spectral_type ?? null,
    ra: entry.ra ?? null,
    dec: entry.dec ?? null,
    has_civilization: false,
    civilization_age: 0,
    civilization_stage: null,
    civilization_attitude: 0,
    civilization_type: null,
    true_strategy: null,
    deception_level: 0,
    timeline: null,
    is_extinct: false,
    extinct_years_ago: null,
    has_swan_song: null,
    knowledge: 0,
    observations: [],
    messages_sent: [],
    pending_responses: [],
    received_messages: [],
    is_seeded: false,
    has_detected_earth: false,
    is_wow_source: false,
  };
  rollProfile(star, rng, seedBase, world);
  return star;
}

/** Rolls whether anyone lives there, and who. */
export function rollProfile(star: Star, rng: PyRandom, seedBase: number, world: World): void {
  star.has_civilization = rng.chance(BASE_CIV_CHANCE * world.share * habitability(star.spectral_type) * distancePrior(star.distance));
  if (star.has_civilization) rollCivilization(star, rng, seedBase, world);
  else clearCivilization(star);
}

const STRATEGIES = ["L", "LB", "LR", "LA", "LBA"] as const;
const STRATEGY_WEIGHTS = [10, 30, 40, 15, 5];
/** How they came through the change that machines and genes bring. */
const TYPES = ["biological_pure", "digital_ascended", "hybrid_integrated"] as const;
const TYPE_WEIGHTS = [20, 15, 10];

/** An age in the crowded world: most are older than we are, one in ten by far. */
function youngAge(rng: PyRandom): number {
  const age = HUMAN_AGE * (rng.chance(0.75) ? rng.uniform(1.5, 50) : rng.uniform(0.1, 0.9));
  return rng.chance(0.1) ? HUMAN_AGE * rng.uniform(10, 1000) : age;
}

/** Rolls the people themselves. The order of the draws is part of the game: a seed means this order. */
export function rollCivilization(star: Star, rng: PyRandom, seedBase: number, { lifetime }: World): void {
  // In whole years: the last digit of a logarithm is not the same in every browser, and a seed has to be.
  const age = lifetime === null ? youngAge(rng) : Math.floor(-lifetime * Math.log(1 - rng.random()));
  const stage = stageForAge(age);

  star.civilization_age = age;
  star.is_extinct = rng.chance(lifetime === null ? EXTINCT_AT_CREATION_CHANCE : shareOfDead(lifetime));
  if (star.is_extinct) {
    // We cannot know of a death whose light has not reached us.
    star.extinct_years_ago = rng.randint(Math.min(Math.max(50, int(star.distance)), 5000), 5000);
    star.has_swan_song = rng.chance(SWAN_SONG_CHANCE);
    star.civilization_stage = null;
    star.true_strategy = null;
    star.deception_level = 0;
    star.civilization_type = rng.chance(0.7) ? "failed_transition" : rng.choice(TYPES);
  } else {
    star.civilization_stage = stage;
    star.true_strategy = rng.choices(STRATEGIES, STRATEGY_WEIGHTS)[0]!;
    star.deception_level = age > HUMAN_AGE * 2 ? rng.uniform(0.3, 1) : rng.uniform(0, 0.5);
    star.civilization_type = rng.choices(TYPES, TYPE_WEIGHTS)[0]!;
  }
  star.civilization_attitude = rng.uniform(0.2, 0.8);

  const origin = round(START_YEAR - age);
  const founded: CivState = { ...NOBODY, ...profile(star), alive: true, stage };
  star.timeline = star.is_extinct
    ? timeline(origin, founded, [
        { year: START_YEAR - star.extinct_years_ago!, kind: "extinct", value: { has_swan_song: star.has_swan_song! } },
      ])
    : // Nobody the game has declared alive in 1977 dies before it.
      rollTimeline(historyStream(seedBase, star.name), origin, founded, START_YEAR + HORIZON_YEARS, START_YEAR, lifetime);
}

const profile = (star: Star): Pick<CivState, "strategy" | "attitude" | "civ_type" | "deception"> => ({
  strategy: star.true_strategy,
  attitude: star.civilization_attitude,
  civ_type: star.civilization_type,
  deception: star.deception_level,
});

export function clearCivilization(star: Star): void {
  star.has_civilization = star.is_extinct = star.has_swan_song = false;
  star.civilization_age = star.civilization_attitude = star.deception_level = 0;
  star.civilization_stage = star.civilization_type = star.true_strategy = null;
  star.extinct_years_ago = star.timeline = null;
}

/** The star's own fields as a state: what a civilization without a history is in every year. */
export function stateOfFields(star: Star): CivState {
  if (!star.has_civilization) return NOBODY;
  if (!star.is_extinct) return { ...profile(star), alive: true, stage: star.civilization_stage, died_year: null };
  const died = star.extinct_years_ago === null ? null : START_YEAR - star.extinct_years_ago;
  return { ...profile(star), alive: false, stage: null, strategy: null, died_year: died };
}

/** For those the engine writes by hand, such as our own colonies: from now on they never change. */
export function setStaticTimeline(star: Star, originYear: number): void {
  star.timeline = timeline(originYear, stateOfFields(star));
}

/**
 * For those who have just made up their mind about us: undecided until `decidedYear`. Their mood can
 * be read by telescopes, so it changes when its light is here in `seenYear`, with the news itself.
 */
export function setDecidingTimeline(star: Star, originYear: number, decidedYear: number, seenYear: number): void {
  const decided = stateOfFields(star);
  star.timeline = timeline(originYear, { ...decided, strategy: "L", attitude: 0.5 }, [
    { year: decidedYear, kind: "strategy", value: decided.strategy! },
    { year: seenYear - round(star.distance), kind: "attitude", value: decided.attitude },
  ]);
}
