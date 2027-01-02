/**
 * One game: everything that is saved, and what the rules of every part use to change it. The rules
 * themselves are in the modules beside this one, each a set of functions over a `Game`.
 */
import type { BankTables } from "./bank";
import type { Crisis } from "./crises";
import type { Scenario } from "./demo";
import type { Director } from "./director";
import type { DiscoveryEntry, Probe } from "./discoveries";
import type { Genesis } from "./genesis";
import type { LeakageChange } from "./leakage";
import type { Integration } from "./integration";
import type { Launch } from "./launches";
import type { TextProvider } from "./provider";
import type { PyRandom } from "./random";
import type { CatalogEntry, Star } from "./star";
import type { SwanSongs } from "./swanSongs";
import type { Tech, TechEntry } from "./techTree";
import { english, fields, identifier, keyed, text, type Words } from "./textkeys";
import type { Threat } from "./threats";
import { yearOfGeneration } from "./time";
import type { Wow } from "./wow";
import { WORLDS, type WorldName } from "./worlds";

/** Evidence that answers the Fermi paradox. */
export const EVIDENCE_GOAL = 15;

/** The files of `data/`, read by whoever starts the core: it opens none itself. */
export interface GameData {
  /** Nearest first. */
  readonly catalog: readonly CatalogEntry[];
  readonly technologies: readonly TechEntry[];
  readonly discoveries: Readonly<Record<string, DiscoveryEntry>>;
  readonly bank: BankTables;
  /** By their ids. */
  readonly scenarios: Readonly<Record<string, Scenario>>;
}

/** `state` of a save. Shares are from 0 to 100 unless said otherwise. */
export interface GameState {
  generation: number;
  start_year: number;
  funding: number;
  research_points: number;
  message_quality: number;
  public_support: number;
  knowledge_base: number;
  game_over: boolean;
  game_over_reason: Words;
  victory: boolean;
  philosophical_victory: boolean;
  /** Chances of a generation. */
  self_destruct_risk: number;
  ecological_risk: number;
  action_points: number;
  max_action_points: number;
  ap_modifier: number;
  advisor_consulted_this_gen: boolean;
  broadcast_radius: number;
  /** What our technology lets out, from 0 to 1. */
  leakage_multiplier: number;
  actions_this_generation: number;
  /** Generations in a row in which the player did nothing. */
  idle_generations: number;
  news_this_generation: number;
  /** In a row, without news. */
  quiet_generations: number;
  talks_this_generation: number;
  talks_in_a_row: number;
  /** The generation by which promised discoveries are owed, and how many of them were made. */
  pledge_due_gen: number | null;
  pledge_found: number;
}

/** `flags` of a save: what technologies have changed for good. */
export interface GameFlags {
  /** The share of the damage left by our standing defences; the second against probes only. */
  passive_defense_bonus: number;
  von_neumann_defense_bonus: number;
  warning_time_bonus: number;
  has_backup_colonies: boolean;
  cloaking_active: boolean;
  ai_advisor_unlocked: boolean;
  can_contact_post_biological: boolean;
  ultimate_survival: boolean;
  has_solar_sails: boolean;
  has_laser_sails: boolean;
  message_delivery_speed: number;
  has_fusion_propulsion: boolean;
  can_send_heavy_probes: boolean;
}

export type Evidence = "extinction_evidence" | "dark_forest_evidence" | "cooperation_evidence" | "great_filter_evidence";

export const STATS = [
  "messages_sent", "responses_received", "attacks_scheduled", "attacks_survived", "attacks_landed", "info_attacks",
  "swan_songs_found", "systems_discovered", "events_resolved", "techs_researched", "worlds_seeded", "passive_detections",
  "messages_replied", "messages_nobody", "messages_died_in_flight", "messages_silent",
] as const;
export type Stat = (typeof STATS)[number];
/** They move the moment a hidden decision is made, so the player is never shown them. */
export const HIDDEN_STATS: ReadonlySet<string> = new Set<Stat>(["messages_silent", "messages_died_in_flight", "passive_detections"]);

export interface GameEvent {
  kind: string;
  text: Words;
  data: Record<string, unknown>;
  generation: number;
}

/** What the player did this generation: `action`, `summary` and `cost` with their references. */
export type LogRow = Record<string, unknown>;

export interface Game {
  readonly data: GameData;
  /** The one stream every chance of the game is drawn from. It belongs to the session and outlives the game. */
  readonly stream: PyRandom;
  readonly writer: TextProvider;

  seed: number | null;
  /** The seed of the histories of civilizations, which have streams of their own. */
  civ_seed_base: number;
  world: WorldName;
  scenario: { id: string; last_generation: number } | null;
  state: GameState;
  flags: GameFlags;
  /** Names of the catalogue, nearest first. */
  undiscovered: string[];
  /** Who lives at those, as far as it has been asked; never saved (`unlistedStar`). */
  unlisted: Map<string, Star>;
  stars: Map<string, Star>;
  /** The last one is in office. */
  directors: Director[];
  technologies: Map<string, Tech>;
  /** By their English names, which is how a save holds them. */
  active_doctrines: string[];
  threats: Threat[];
  /** Weapons made of words on their way: the star, and the generation they arrive in. */
  info_attacks: [star: string, arrival: number][];
  /** Every change of `leakage_multiplier`; empty until the first. */
  leakage_history: LeakageChange[];
  /** Fleets whose launch nobody on Earth has seen yet. */
  launches: Launch[];
  wow: Wow;
  swan_songs: SwanSongs;
  /** Stars a deep scan found nothing at. */
  scanned: Set<string>;
  integration: Integration;
  /** Entries of the register in force when the game began. */
  discoveries: string[];
  probes: Probe[];
  crises: Map<string, Crisis>;
  pending_crisis: Crisis | null;
  evidence: Record<Evidence, number>;
  genesis: Genesis;
  stats: Record<Stat, number>;
  achievements: string[];
  log: LogRow[];

  /** Not saved: what the last action has to say, and what happened since the player last looked. */
  message: Words;
  events: GameEvent[];
}

export const director = (game: Game): Director => game.directors.at(-1)!;
export const yearNow = (game: Game): number => yearOfGeneration(game.state.generation);
/** A scenario is over when the generation after its last begins. */
export const demoEnded = (game: Game): boolean => game.scenario !== null && game.state.generation > game.scenario.last_generation;
/** How many living civilizations have to answer for the contact victory. */
export const contactsGoal = (game: Game): number => WORLDS[game.world].contacts_goal;
export const atMost100 = (value: number): number => Math.min(100, value);
export const percent100 = (value: number): number => Math.max(0, Math.min(100, value));

export function researched(game: Game, id: string): boolean {
  return game.technologies.get(id)?.researched ?? false;
}
export const allResearched = (game: Game): Tech[] => [...game.technologies.values()].filter((tech) => tech.researched);
/** 1, and the highest tier researched. */
export const techLevel = (game: Game): number => 1 + Math.max(0, ...allResearched(game).map((tech) => tech.tier));

/**
 * Living civilizations, as seen from Earth, that have answered. Where one answer wins the game it
 * has to be a stranger's: our own colonies do not count.
 */
export const contacted = (game: Game): Star[] =>
  [...game.stars.values()].filter(
    (star) => !(star.is_seeded && contactsGoal(game) === 1) && star.has_civilization && !star.is_extinct && star.received_messages.length > 0,
  );

const MAX_EVENTS = 500;

/** Something the player should see. */
export function emit(game: Game, kind: string, words: Words, data: Record<string, unknown> = {}): void {
  game.events.push({ kind, text: words, data, generation: game.state.generation });
  if (game.events.length > MAX_EVENTS) game.events.shift();
}

/** A row of what the player did this generation. */
export function logAction(game: Game, action: string, summary: Words, cost: Words): void {
  game.log.push({ action, ...fields("summary", summary), ...fields("cost", cost) });
}

/** The same, for an action that shows the player is still playing. */
export function noteAction(game: Game, action: string, summary: Words, cost: Words): void {
  game.state.actions_this_generation += 1;
  logAction(game, action, summary, cost);
}

export const ONE_AP = text("cost.ap", "1 AP", { n: 1 });
export const NO_AP = text("cost.no_ap", "no AP");
export const noActionPoints = (): Words => text("message.no_action_points", "Not enough Action Points!");
export const starNotFound = (name: string): Words => text("message.system_not_found", `System ${name} not found in database.`, { system: name });

const EVIDENCE_LABELS: Record<Evidence, string> = {
  extinction_evidence: "Extinction",
  dark_forest_evidence: "Dark Forest",
  cooperation_evidence: "Cooperation",
  great_filter_evidence: "Great Filter",
};
export const totalEvidence = (game: Game): number => Object.values(game.evidence).reduce((total, amount) => total + amount, 0);

/** Evidence nobody is told of where it is found: its message says so. */
export function addEvidence(game: Game, kind: Evidence, amount: number): void {
  game.evidence[kind] += amount;
}

export function announceEvidence(game: Game, kind: Evidence, amount: number, reason: Words): void {
  addEvidence(game, kind, amount);
  const total = totalEvidence(game);
  const words = `🔭 Fermi evidence +${amount} (${EVIDENCE_LABELS[kind]}): ${reason}. Total ${total}/${EVIDENCE_GOAL}.`;
  emit(game, "fermi_evidence", text("event.fermi_evidence", words, { amount, kind, reason, total }), { kind, amount, total, ...keyed("reason", reason) });
}

export function unlockAchievement(game: Game, name: string): void {
  if (game.achievements.includes(name)) return;
  game.achievements.push(name);
  const id = identifier(name);
  emit(game, "achievement", text("event.achievement", `🏆 Achievement unlocked: ${name}`, { id }), { name, id });
}

export function endGame(game: Game, reason: Words, words: Words): void {
  game.state.game_over = true;
  game.state.game_over_reason = reason;
  emit(game, "game_over", words, { ...keyed("reason", reason) });
}

export const upper = (words: Words): string => english(words).toUpperCase();
