/**
 * The demo scenario, "The First Three Hundred Years": an ordinary game on a chosen seed, with a
 * few bright far stars on the first list, and an end. After its last generation nothing more is
 * offered, and the end card lists what outlives it.
 */
import { demoEnded, type Game } from "./game";
import { addStar } from "./sky";
import { yearOfGeneration } from "./time";
import { WOW_ARRIVAL_GENERATION } from "./wow";

export interface ScenarioCall {
  readonly action: string;
  readonly params?: Readonly<Record<string, unknown>>;
}
/** A file of `data/scenarios/`. */
export interface Scenario {
  readonly scenario: string;
  readonly seed: number;
  readonly last_generation: number;
  readonly starting_stars: readonly string[];
  /** The guided line of play: the opening, then a list for each generation. */
  readonly reference_play: { readonly opening: readonly ScenarioCall[]; readonly generations: readonly (readonly ScenarioCall[])[] };
}
export const DEMO = "first_300_years";

/** Makes a game that has just begun the first day of the scenario. */
export function beginScenario(game: Game, spec: Scenario): void {
  for (const name of spec.starting_stars) {
    const entry = game.data.catalog.find((row) => row.name === name);
    if (!entry || game.stars.has(name)) continue;
    addStar(game, entry);
    game.undiscovered = game.undiscovered.filter((other) => other !== name);
  }
  game.scenario = { id: spec.scenario, last_generation: spec.last_generation };
}

/** The guided line up to the start of a generation; null for a generation it does not reach. */
export function referenceLine({ reference_play: play, last_generation: last }: Scenario, generation: number): ScenarioCall[] | null {
  if (generation < 1 || generation > last + 1 || play.generations.length < generation - 1) return null;
  const turns = play.generations.slice(0, generation - 1);
  return [...play.opening, ...turns.flatMap((turn) => [...turn, { action: "advance_generation" }])];
}

/** In the order those of one year are listed. */
const KINDS = ["message", "reply_window", "all_clear", "fleet", "ark", "wow_reply"] as const;
export interface InFlight {
  readonly kind: (typeof KINDS)[number];
  readonly system: string;
  readonly year: number;
}

/** What of the view the list is made of: nothing else goes into it, so it tells nothing the screen does not. */
export interface Shown {
  readonly generation: number;
  readonly year: number;
  readonly systems: readonly {
    readonly name: string;
    readonly messages_sent: readonly { readonly arrival_gen: number; readonly fate: string; readonly expected_reply_year: number; readonly all_clear_year: number }[];
  }[];
  readonly threats: readonly { readonly source: string; readonly arrival_year: number }[];
  readonly genesis: { readonly worlds: readonly { readonly system_name: string; readonly evolution_stage: number; readonly is_destroyed: boolean; readonly arrival_gen: number }[] };
  readonly wow: { readonly source: string | null };
}

/** Everything whose date is still ahead, the nearest first. Two letters of one generation to one star are one. */
export function stillInFlight({ generation, year, systems, threats, genesis, wow }: Shown): InFlight[] {
  const found = new Map<string, InFlight>();
  const add = (kind: InFlight["kind"], system: string, when: number): void => void found.set(`${kind} ${when} ${system}`, { kind, system, year: when });
  const attackers = new Set(threats.map((threat) => threat.source));
  for (const { name, messages_sent } of systems)
    for (const sent of messages_sent) {
      if (sent.arrival_gen > generation) add("message", name, yearOfGeneration(sent.arrival_gen));
      if (sent.fate === "in_flight") add("reply_window", name, sent.expected_reply_year);
      // Beside a fleet from there, or where nobody could read it, an all-clear would say nothing or a lie.
      if (sent.fate !== "nobody" && !attackers.has(name) && sent.all_clear_year > year) add("all_clear", name, sent.all_clear_year);
    }
  for (const threat of threats) add("fleet", threat.source, threat.arrival_year);
  for (const world of genesis.worlds) if (world.evolution_stage === 0 && !world.is_destroyed) add("ark", world.system_name, yearOfGeneration(world.arrival_gen));
  if (wow.source !== null && WOW_ARRIVAL_GENERATION > generation) add("wow_reply", wow.source, yearOfGeneration(WOW_ARRIVAL_GENERATION));
  const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  return [...found.values()].sort((a, b) => a.year - b.year || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || byName(a.system, b.system));
}

/** `demo` of the view; null in an ordinary game. */
export const demoView = (game: Game, shown: Shown): Record<string, unknown> | null =>
  game.scenario && { scenario: game.scenario.id, last_generation: game.scenario.last_generation, ended: demoEnded(game), still_in_flight: stillInFlight(shown) };
