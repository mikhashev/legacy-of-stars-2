/**
 * Arks to worlds where nobody lives, and what grows there. A colony that reaches spaceflight
 * decides what its makers are to it. Earth hears of that, as of every step before, one light-time later.
 */
import { announceEvidence, atMost100, emit, noteAction, unlockAchievement, yearNow, type Game } from "./game";
import { launch } from "./launches";
import { fixed } from "./python";
import { Saved, words } from "./saved";
import { habitability, setDecidingTimeline, type Star } from "./star";
import { WATCHED_FROM } from "./starView";
import { english, join, ref, text, type Text, type Words } from "./textkeys";
import { FUSION_SPEED, YEARS_PER_GENERATION, arkGenerations, centiLightYears, launchSeenYears, oneWayGenerations, slowFleetGenerations, yearOfGeneration } from "./time";

const STAGE_NAMES = ["In transit", "Colony founded", "Self-sustaining", "Industrial", "Spaceflight"] as const;
/** Generations after the landing. */
const SELF_SUSTAINING_AGE = 10;
const INDUSTRIAL_AGE = 25;
const SPACEFLIGHT_AGE = 40;

export interface SeededWorld {
  readonly system_name: string;
  readonly seed_gen: number;
  /** When the ark lands. */
  readonly arrival_gen: number;
  /** A place in `STAGE_NAMES`: how far along it is as Earth knows, one light-time behind the truth. */
  evolution_stage: number;
  is_hostile: boolean;
  readonly is_destroyed: boolean;
  /** It has decided. */
  resolved: boolean;
  outcome: string | null;
  /** Its word on the way to us, and when we hear it. */
  pending_greeting: Words | null;
  greeting_arrival_gen: number | null;
}

export interface Genesis {
  unlocked: boolean;
  /** Arks sent in this generation. */
  seeds_this_gen: number;
  /** By the star. */
  worlds: Map<string, SeededWorld>;
}
export const noGenesis = (): Genesis => ({ unlocked: false, seeds_this_gen: 0, worlds: new Map() });

const COST = { rp: 500, funding: 20, ap: 1 };
export const ARK_COST: Text = text("cost.ap_and_rp", `${COST.ap} AP + ${COST.rp} RP`, { ap: COST.ap, rp: COST.rp });

const canBearLife = (star: Star): boolean => habitability(star.spectral_type) > 0;
/** Where an ark may be sent, among the stars studied enough to know that nobody lives there. */
export const arkTargets = (game: Game): string[] =>
  [...game.stars.values()]
    .filter((star) => star.knowledge >= WATCHED_FROM && !star.has_civilization && !star.is_seeded && !star.is_wow_source && canBearLife(star))
    .map((star) => star.name);

function refusal(game: Game, star: Star): Text | null {
  const { genesis, state } = game;
  if (!genesis.unlocked) return text("message.genesis.locked", "Genesis Project technology not yet researched.");
  if (genesis.seeds_this_gen >= 1) return text("message.genesis.one_per_generation", "Can only seed one world per generation.");
  if (star.is_wow_source) return text("message.genesis.out_of_range", "Target is 1,800 light-years away: beyond any ark's range.");
  const { spectral_type } = star;
  if (!canBearLife(star)) return text("message.genesis.no_planet", `No habitable planet: ${spectral_type} star.`, { spectral_type });
  // Before it is said whether anyone lives there: of an unstudied star that would be news.
  if (star.knowledge < WATCHED_FROM) return text("message.genesis.study_first", "Study the system first: 20% knowledge is needed before launching an ark.", { percent: WATCHED_FROM });
  if (star.has_civilization) return text("message.genesis.inhabited", "Cannot seed a system that already has a civilization.");
  if (genesis.worlds.has(star.name) || star.is_seeded) return text("message.genesis.already_seeded", "System is already seeded.");
  if (state.research_points < COST.rp) return text("message.genesis.needs_rp", `Insufficient Research Points (${COST.rp} required).`, { n: COST.rp });
  if (state.funding < COST.funding) return text("message.genesis.needs_funding", `Insufficient Funding (${COST.funding}% required).`, { percent: COST.funding });
  if (state.action_points < COST.ap) return text("message.genesis.needs_ap", `Not enough Action Points (${COST.ap} required).`, { n: COST.ap });
  return null;
}

/** Sends an ark, or says why not. */
export function sendArk(game: Game, star: Star): boolean {
  const refused = refusal(game, star);
  if (refused) {
    game.message = refused;
    return false;
  }
  const { genesis, state } = game;
  const system = star.name;
  state.research_points -= COST.rp;
  state.funding -= COST.funding;
  state.action_points -= COST.ap;
  const generation = state.generation + arkGenerations(centiLightYears(star.distance));
  genesis.worlds.set(system, newWorld(system, state.generation, generation));
  star.is_seeded = true;
  genesis.seeds_this_gen += 1;
  noteAction(game, "genesis_seed", text("log.genesis_seed", `Launched a Genesis ark toward ${system}`, { system }), ARK_COST);
  game.stats.worlds_seeded += 1;

  const shown = fixed(star.distance, 1);
  const news_takes = newsGenerations(star);
  const spaceflight = generation + SPACEFLIGHT_AGE;
  const words =
    `🚀 Genesis ark launched toward ${system} (${shown} LY). ` +
    `At 0.12c it lands in Generation ${generation}; the colony is self-sustaining ` +
    `~${SELF_SUSTAINING_AGE} generations after that, industrial at ~${INDUSTRIAL_AGE}, ` +
    `spacefaring at ~${SPACEFLIGHT_AGE} (Generation ${spaceflight}). ` +
    `News of each step takes ${news_takes} generation(s) to reach us. ` +
    "What they think of their makers is up to them.";
  game.message = text("message.genesis.launched", words, {
    system,
    distance: Number(shown),
    speed: FUSION_SPEED / 1000,
    generation,
    self_sustaining: SELF_SUSTAINING_AGE,
    industrial: INDUSTRIAL_AGE,
    spaceflight: SPACEFLIGHT_AGE,
    spaceflight_generation: spaceflight,
    news_takes,
  });
  return true;
}

/** Generations until its light is here. */
const newsGenerations = (star: Star): number => Math.max(1, oneWayGenerations(centiLightYears(star.distance)));

const newWorld = (system: string, seedGen: number, arrivalGen: number): SeededWorld => ({
  system_name: system,
  seed_gen: seedGen,
  arrival_gen: arrivalGen,
  evolution_stage: 0,
  is_hostile: false,
  is_destroyed: false,
  resolved: false,
  outcome: null,
  pending_greeting: null,
  greeting_arrival_gen: null,
});

/** What begins each stage, the age it begins at, and the words. */
const STEPS: readonly { age: number; key: string; words: (system: string) => string }[] = [
  {
    age: 0,
    key: "event.genesis.landed",
    words: (system) => `🚀 GENESIS UPDATE: The ark has reached ${system}. The guardians report a landing, a shelter and the first thawed embryos.`,
  },
  {
    age: SELF_SUSTAINING_AGE,
    key: "event.genesis.self_sustaining",
    words: (system) => `🌱 GENESIS UPDATE: The colony on ${system} feeds itself. The archive is no longer the only thing keeping them alive.`,
  },
  {
    age: INDUSTRIAL_AGE,
    key: "event.genesis.industrial",
    words: (system) => `🏭 GENESIS UPDATE: ${system} has an industrial civilization. Their first radio signals are our own genome, sung back to us.`,
  },
];

/** One generation of every colony: at most one step of each is heard of. */
export function growColonies(game: Game): void {
  game.genesis.seeds_this_gen = 0;
  deliverColonyNews(game);
  for (const world of [...game.genesis.worlds.values()]) {
    if (world.is_destroyed || (world.resolved && world.pending_greeting === null)) continue;
    const star = game.stars.get(world.system_name);
    const age = game.state.generation - world.arrival_gen;
    const step = STEPS[world.evolution_stage];
    if (step && age - (star ? newsGenerations(star) : 0) >= step.age) {
      world.evolution_stage += 1;
      const system = world.system_name;
      emit(game, "genesis", text(step.key, step.words(system), { system }), { system, stage: STAGE_NAMES[world.evolution_stage] });
    }
    if (!world.resolved && age >= SPACEFLIGHT_AGE) decide(game, world);
  }
}

/** A colony that can cross space decides what its makers are to it. */
function decide(game: Game, world: SeededWorld): void {
  world.resolved = true;
  const star = game.stars.get(world.system_name);
  if (!star) return;
  const { generation } = game.state;
  const hostile = game.stream.chance(0.5);
  world.is_hostile = hostile;
  world.outcome = hostile ? "hostile" : "ally";

  const year = yearNow(game);
  const heard = generation + newsGenerations(star);
  world.pending_greeting = game.writer.compose({ kind: "special", intent: hostile ? "genesis_hostile" : "genesis_greeting", context: { system: star.name, year } });
  world.greeting_arrival_gen = heard;
  if (hostile) launch(game, star, { arrival_gen: generation + slowFleetGenerations(centiLightYears(star.distance)), detect_gen: heard, attack_type: "genesis_fleet", cause: "genesis", stage: "INTERPLANETARY", year });
}

/** From now on the sky has one more civilization in it, with the history it has had. */
function becomeCivilization(star: Star, world: SeededWorld, decidedGen: number): void {
  star.has_civilization = true;
  star.is_extinct = star.has_swan_song = false;
  star.civilization_age = Math.max(1, decidedGen - world.arrival_gen) * YEARS_PER_GENERATION;
  star.civilization_stage = "INTERPLANETARY";
  star.civilization_type = "hybrid_integrated";
  star.deception_level = 0;
  star.knowledge = Math.max(star.knowledge, 60);
  star.true_strategy = world.is_hostile ? "LA" : "LB";
  star.civilization_attitude = world.is_hostile ? 0.1 : 0.9;
  const year = yearOfGeneration(decidedGen);
  setDecidingTimeline(star, year - star.civilization_age, year, year + launchSeenYears(centiLightYears(star.distance)));
}

/** What grown colonies, or the one named, had to say, once its light is here. */
export function deliverColonyNews(game: Game, system?: string): void {
  for (const world of [...game.genesis.worlds.values()]) {
    if (system !== undefined && world.system_name !== system) continue;
    if (world.pending_greeting === null || world.greeting_arrival_gen === null || game.state.generation < world.greeting_arrival_gen) continue;
    const news = world.pending_greeting;
    const heard = world.greeting_arrival_gen;
    world.pending_greeting = world.greeting_arrival_gen = null;
    world.evolution_stage = STAGE_NAMES.length - 1;
    const star = game.stars.get(world.system_name);
    if (!star) continue;
    becomeCivilization(star, world, heard - newsGenerations(star));
    hear(game, star, world.is_hostile, news);
  }
}

function hear(game: Game, star: Star, hostile: boolean, news: Words): void {
  const system = star.name;
  if (hostile) {
    emit(game, "genesis", text("event.genesis.hostile", `⚠️ GENESIS CRISIS: ${news}`, { news }), { system, outcome: "hostile" });
    announceEvidence(game, "dark_forest_evidence", 2, text("fermi.reason.creation_hostile", `our creation on ${system} turned hostile`, { system }));
    return;
  }
  const { state } = game;
  star.received_messages.push(news);
  state.public_support = atMost100(state.public_support + 20);
  state.knowledge_base = atMost100(state.knowledge_base + 10);
  const words = `🤝 GENESIS SUCCESS: ${system} greets us as Parents of the Stars.\n"${news}"\n\nA permanent alliance is formed. Public support +20%, knowledge +10%.`;
  emit(game, "genesis", text("event.genesis.ally", words, { system, greeting: news, support: 20, knowledge: 10 }), { system, outcome: "ally" });
  announceEvidence(game, "cooperation_evidence", 2, text("fermi.reason.creation_ally", `our creation on ${system} became an ally`, { system }));
  unlockAchievement(game, "Parents of the Stars");
}

// ---------------------------------------------------------------------------------- seen and saved

export function genesisSummary({ unlocked, worlds }: Genesis): Text {
  if (!unlocked) return text("genesis.summary.locked", "Genesis Project: Locked");
  const count = worlds.size;
  if (count === 0) return text("genesis.summary.no_worlds", "Genesis Project: Active (0 worlds seeded)");
  const lines = [...worlds.values()].map((world) => {
    const status = !world.resolved || world.pending_greeting !== null ? "Developing" : world.is_hostile ? "HOSTILE" : "Allied";
    const stage = world.evolution_stage;
    const shown = STAGE_NAMES[Math.min(stage, STAGE_NAMES.length - 1)];
    return text("genesis.summary.world", `  - ${world.system_name}: ${shown} (${status})`, { system: world.system_name, stage, status: status.toLowerCase() });
  });
  return join([text("genesis.summary.worlds", `Genesis Project: ${count} world(s) seeded`, { count }), ...lines]);
}

/** A colony as the player may see it: what is still on its way has not been heard. */
export function worldView({ pending_greeting, greeting_arrival_gen: _, ...world }: SeededWorld): Record<string, unknown> {
  return pending_greeting === null ? world : { ...world, resolved: false, outcome: null, is_hostile: false };
}

export const writeGenesis = ({ unlocked, seeds_this_gen, worlds }: Genesis): Record<string, unknown> => ({
  unlocked,
  seeds_this_gen,
  worlds: [...worlds.values()].map(({ pending_greeting: news, greeting_arrival_gen, ...world }) =>
    news === null ? world : { ...world, pending_greeting: english(news), pending_greeting_ref: ref(news), greeting_arrival_gen },
  ),
});

export function readGenesis(data: unknown, where = "genesis"): Genesis {
  const saved = new Saved(data, where);
  const worlds = saved.list("worlds", (item, at): [string, SeededWorld] => {
    const world = new Saved(item, at);
    const seed_gen = world.number("seed_gen");
    const stage = world.count("evolution_stage", 0);
    if (stage < 0) throw world.damaged("evolution_stage");
    const greeting = world.raw("pending_greeting") ?? null;
    return [
      world.text("system_name"),
      {
        system_name: world.text("system_name"),
        seed_gen,
        arrival_gen: world.number("arrival_gen", seed_gen),
        // In the first saves the ark was there at once, and the stages began with what is now the second.
        evolution_stage: world.raw("arrival_gen") === undefined ? Math.min(stage + 1, STAGE_NAMES.length - 1) : stage,
        is_hostile: world.flag("is_hostile"),
        is_destroyed: world.flag("is_destroyed"),
        resolved: world.flag("resolved"),
        outcome: world.orNull("outcome", world.text),
        pending_greeting: greeting === null ? null : words(`${at}.pending_greeting`, greeting, world.raw("pending_greeting_ref")),
        greeting_arrival_gen: world.orNull("greeting_arrival_gen", world.number),
      },
    ];
  });
  return { unlocked: saved.flag("unlocked"), seeds_this_gen: saved.number("seeds_this_gen", 0), worlds: new Map(worlds) };
}
