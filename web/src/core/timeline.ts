/**
 * The history of a civilization: `src/civ_timeline.py`, where the rates and how they were
 * calibrated are explained. A history is rolled once, as a list of dated changes, and `stateAt`
 * replays it. So what our telescopes show (`now - d`), who reads our letter (`now + d`) and whose
 * answer arrives (`now + 2d`) are three questions to one history.
 *
 * Histories and states have the shape they have in a save.
 */
import type { PyRandom } from "./random";

/** How far a civilization has come, in order. */
export const STAGES = ["PRE_RADIO", "EARLY_RADIO", "DIGITAL", "INTERPLANETARY", "INTERSTELLAR", "POST_BIOLOGICAL"] as const;
export type Stage = (typeof STAGES)[number];

/** The age at which each stage but the last is left behind. */
const STAGE_ENDS = [50, 200, 1000, 10_000, 100_000] as const;

/** Chance to die out within a century. The young radio and digital ages are the dangerous ones. */
const EXTINCTION_PER_CENTURY: Record<Stage, number> = {
  PRE_RADIO: 0.003,
  EARLY_RADIO: 0.012,
  DIGITAL: 0.016,
  INTERPLANETARY: 0.008,
  INTERSTELLAR: 0.0012,
  POST_BIOLOGICAL: 0.0006,
};
/** Chance within a century to move one step along L, LR, LB, and to take one of the rare turns. */
const DRIFT_PER_CENTURY = 0.015;
const RARE_DRIFT_PER_CENTURY = 0.0025;
const ATTITUDE_STEP = 0.1;
const SWAN_SONG_CHANCE = 0.8;
/** How far past 1977 a history is rolled: the answer of the Wow! source comes in 3777. */
export const HORIZON_YEARS = 5000;

const NEIGHBOURS = new Map([
  ["L", ["LR"]],
  ["LR", ["L", "LB"]],
  ["LB", ["LR"]],
]);
const RARE_TURNS = new Map([
  ["LR", "LA"],
  ["LB", "LBA"],
  ["LA", "LR"],
]);

export type CivEvent = { year: number } & (
  | { kind: "stage"; value: Stage }
  | { kind: "strategy"; value: string }
  | { kind: "attitude"; value: number }
  | { kind: "extinct"; value: { has_swan_song: boolean } }
);

/** Changes of one year happen in this order. */
const KINDS: readonly CivEvent["kind"][] = ["stage", "strategy", "attitude", "extinct"];

export interface CivState {
  readonly alive: boolean;
  readonly stage: Stage | null;
  readonly strategy: string | null;
  readonly attitude: number;
  readonly civ_type: string | null;
  readonly deception: number;
  readonly died_year: number | null;
}

export interface Timeline {
  readonly origin_year: number;
  /** The state in `origin_year`; every event is a change after it. */
  readonly initial: CivState;
  readonly events: readonly CivEvent[];
}

/** Where nobody lives, or nobody yet. */
export const NOBODY: CivState = { alive: false, stage: null, strategy: null, attitude: 0, civ_type: null, deception: 0, died_year: null };

export function stageForAge(age: number): Stage {
  const index = STAGE_ENDS.findIndex((end) => age < end);
  return STAGES[index < 0 ? STAGE_ENDS.length : index]!;
}

/** A history with its changes in order. Without changes the civilization stays as it was founded. */
export function timeline(originYear: number, initial: CivState, events: readonly CivEvent[] = []): Timeline {
  // A kind nobody knows, which a damaged save may hold, comes last and changes nothing.
  const rank = (event: CivEvent): number => (KINDS.includes(event.kind) ? KINDS.indexOf(event.kind) : KINDS.length);
  const inOrder = (a: CivEvent, b: CivEvent): number => a.year - b.year || rank(a) - rank(b);
  return { origin_year: originYear, initial, events: [...events].sort(inOrder) };
}

const death = (history: Timeline): Extract<CivEvent, { kind: "extinct" }> | undefined => history.events.find((event) => event.kind === "extinct");
export const diedYear = (history: Timeline): number | null => death(history)?.year ?? null;
export const hasSwanSong = (history: Timeline): boolean => death(history)?.value.has_swan_song ?? false;

function after(state: CivState, event: CivEvent): CivState {
  switch (event.kind) {
    case "stage":
      // Whoever becomes post-biological has ascended, whatever they were.
      return { ...state, stage: event.value, civ_type: event.value === "POST_BIOLOGICAL" ? "digital_ascended" : state.civ_type };
    case "strategy":
      return { ...state, strategy: event.value };
    case "attitude":
      return { ...state, attitude: event.value };
    case "extinct":
      return { ...state, alive: false, died_year: event.year, stage: null, strategy: null };
    default:
      return state;
  }
}

/** The civilization as it is in `year`: nobody before its origin, and no change after its death. */
export function stateAt(history: Timeline, year: number): CivState {
  if (year < history.origin_year) return NOBODY;
  let state = history.initial;
  for (const event of history.events) {
    if (event.year > year || !state.alive) break;
    state = after(state, event);
  }
  return state;
}

/**
 * Rolls a whole history. Stages follow from the age; each century may bring the end, or a change
 * of strategy, which moves the attitude one step up or down. Nobody dies or changes their mind
 * before `firstChangeYear`: the engine passes 1977 for those it has declared alive then.
 *
 * The draws of a century are always made in the same order and number, but for what a change or a
 * death adds, or the rest of the history would depend on the strategy held.
 *
 * `lifetime`, in years, puts one danger a century in the place of the table (`worlds.ts`).
 */
export function rollTimeline(rng: PyRandom, originYear: number, initial: CivState, horizonYear: number, firstChangeYear = originYear, lifetime: number | null = null): Timeline {
  if (!initial.alive || initial.stage === null) return timeline(originYear, initial);
  const events: CivEvent[] = [];
  STAGE_ENDS.forEach((age, index) => {
    if (index + 1 > STAGES.indexOf(initial.stage!) && originYear + age <= horizonYear)
      events.push({ year: originYear + age, kind: "stage", value: STAGES[index + 1]! });
  });
  const ahead = events.map((event) => ({ year: event.year, stage: event.value as Stage }));

  const startYear = Math.max(originYear, firstChangeYear);
  let { stage, strategy, attitude } = initial;
  for (let century = Math.max(1, Math.ceil((startYear - originYear) / 100)); originYear + 100 * century <= horizonYear; century += 1) {
    const begins = originYear + 100 * (century - 1);
    const ends = begins + 100;
    while (ahead.length > 0 && ahead[0]!.year <= begins) stage = ahead.shift()!.stage;

    if (rng.random() < (lifetime === null ? EXTINCTION_PER_CENTURY[stage] : 100 / lifetime)) {
      const year = rng.randrange(Math.max(begins + 1, startYear), ends + 1);
      const end: CivEvent = { year, kind: "extinct", value: { has_swan_song: rng.random() < SWAN_SONG_CHANCE } };
      return timeline(originYear, initial, [...events.filter((event) => event.year <= year), end]);
    }

    const drift = rng.random();
    const rare = rng.random();
    const near = NEIGHBOURS.get(strategy ?? "");
    let next = strategy;
    if (drift < DRIFT_PER_CENTURY && near) next = near.length === 1 ? near[0]! : near[Math.floor(rng.random() * near.length)]!;
    else if (rare < RARE_DRIFT_PER_CENTURY) next = RARE_TURNS.get(strategy ?? "") ?? strategy;
    if (next !== null && next !== strategy) {
      strategy = next;
      attitude = Math.min(1, Math.max(0, attitude + (rng.random() < 0.5 ? ATTITUDE_STEP : -ATTITUDE_STEP)));
      events.push({ year: ends, kind: "strategy", value: strategy }, { year: ends, kind: "attitude", value: attitude });
    }
  }
  return timeline(originYear, initial, events);
}
