/** A whole game in a save, both ways. What older versions wrote otherwise is named where it is read. */
import { readCrises, writeCrises } from "./crises";
import { newDirector, readDirector, writeDirector } from "./director";
import type { Probe } from "./discoveries";
import { STATS, type Evidence, type Game, type GameData, type GameFlags, type GameState, type LogRow } from "./game";
import { readGenesis, writeGenesis } from "./genesis";
import { readIntegration, writeIntegration } from "./integration";
import { noteOf, type Launch } from "./launches";
import { emptyGame } from "./newGame";
import type { PyRandom } from "./random";
import { Saved, SaveError, float, isObject, pair, whole, words } from "./saved";
import { observe } from "./sky";
import { readStar, writeStar } from "./starSave";
import { readSwanSongs, writeSwanSongs } from "./swanSongs";
import { readTechnologies, writeTechnologies } from "./techTree";
import { english, ref } from "./textkeys";
import { readThreat, writeThreat } from "./threats";
import { START_YEAR } from "./time";
import { STAGES } from "./timeline";
import { readWow, writeWow } from "./wow";
import { CROWDED, WORLD_NAMES } from "./worlds";

/** Nothing in it is shared with the game: what is played on does not change it. */
export const writeGame = (game: Game): Record<string, unknown> => ({
  seed: game.seed,
  civ_seed_base: game.civ_seed_base,
  world: game.world,
  scenario: game.scenario && { ...game.scenario },
  state: { ...game.state, game_over_reason: english(game.state.game_over_reason) },
  flags: { ...game.flags },
  undiscovered: [...game.undiscovered],
  star_systems: [...game.stars.values()].map(writeStar),
  directors: game.directors.map(writeDirector),
  technologies: writeTechnologies(game.technologies),
  active_doctrines: [...game.active_doctrines],
  pending_attack_warnings: game.threats.map(writeThreat),
  leakage_history: game.leakage_history.map((change) => [...change]),
  pending_info_attacks: game.info_attacks.map((sent) => [...sent]),
  pending_launches: game.launches.map(({ news, ...sent }) => (news === undefined ? sent : { ...sent, news: english(news), news_ref: ref(news) })),
  wow_signal: writeWow(game.wow),
  swan_songs: writeSwanSongs(game.swan_songs),
  scanned_for_swan_song: [...game.scanned].sort(),
  integration: writeIntegration(game.integration),
  discoveries: [...game.discoveries],
  probes: game.probes.map((probe) => ({ ...probe })),
  philosophical_events: writeCrises(game.crises),
  pending_philosophical_event: game.pending_crisis?.id ?? null,
  fermi_evidence: { ...game.evidence },
  genesis: writeGenesis(game.genesis),
  stats: { ...game.stats },
  achievements: [...game.achievements],
  generation_log: game.log.map((row) => ({ ...row })),
  game_over_reason_ref: ref(game.state.game_over_reason),
});

const text = (item: unknown, where: string): string => {
  if (typeof item !== "string") throw new SaveError(where, item);
  return item;
};
const object = (item: unknown, where: string): Record<string, unknown> => {
  if (!isObject(item)) throw new SaveError(where, item);
  return { ...item };
};

/** Each number, truth or year of `known` that the save has, by the kind it is there. */
function readInto<T extends object>(known: T, saved: Saved, except: readonly (keyof T)[] = []): void {
  for (const name of Object.keys(known) as (keyof T & string)[]) {
    if (except.includes(name) || saved.raw(name) === undefined) continue;
    const value: unknown = known[name];
    known[name] = (typeof value === "boolean" ? saved.flag(name) : value === null ? saved.orNull(name, saved.number) : saved.number(name)) as T[typeof name];
  }
}

function readState(state: GameState, saved: Saved, reference: unknown): void {
  readInto(state, saved, ["game_over_reason"]);
  state.game_over_reason = words("state.game_over_reason", saved.text("game_over_reason", ""), reference);
  // Every date of a game is counted from it, and no version began in another year.
  if (state.start_year !== START_YEAR) throw saved.damaged("start_year");
  if (!Number.isSafeInteger(state.generation) || state.generation < 1) throw saved.damaged("generation");
}

/** A fleet nobody has seen yet. In the first version of the queue all of them followed a bait. */
function readLaunch(item: unknown, where: string, known: (star: string) => boolean): Launch | null {
  const saved = new Saved(item, where);
  const system = saved.raw("system");
  if (typeof system === "object" && system !== null) throw saved.damaged("system");
  if (typeof system !== "string" || !known(system)) return null;
  const news = saved.raw("news") ?? null;
  return {
    system,
    detect_gen: saved.whole("detect_gen"),
    arrival_gen: saved.whole("arrival_gen"),
    source_stage: saved.orNull("source_stage", (name) => saved.oneOf(name, STAGES)),
    attack_type: saved.text("attack_type", "fleet"),
    note: saved.text("note", noteOf("trap")),
    launch_year: saved.orNull("launch_year", saved.whole),
    ...(news === null ? {} : { news: words(`${where}.news`, news, saved.raw("news_ref")) }),
  };
}

const readProbe = (item: unknown, where: string): Probe => {
  const saved = new Saved(item, where);
  return { ...object(item, where), discovery: saved.text("discovery"), distance_ly: saved.number("distance_ly"), report_gen: saved.number("report_gen") };
};

/**
 * Throws `SaveError` for what is no game. `entropy` is asked only for a save that does not say
 * what its histories were rolled from. Reading may draw from the stream: a beacon heard for the
 * first time, a director an old save does not name.
 */
export function readGame(data: GameData, stream: PyRandom, program: unknown, entropy: () => number): Game {
  const saved = new Saved(program, "program");
  const seed = saved.orNull("seed", saved.count);
  const historySeed = saved.raw("civ_seed_base") === undefined ? seed : saved.orNull("civ_seed_base", saved.whole);
  /** Before there was a choice all games were played in this one. */
  const world = saved.raw("world") === undefined ? CROWDED : saved.oneOf("world", WORLD_NAMES);
  const game = emptyGame(data, stream, seed, historySeed ?? entropy(), world);
  /** One that is missing is empty; null is no part at all. */
  const part = (name: string): unknown => (saved.raw(name) === undefined ? {} : saved.raw(name));

  const scenario = saved.raw("scenario");
  if (isObject(scenario) && typeof scenario.id === "string" && Object.hasOwn(data.scenarios, scenario.id))
    game.scenario = { id: scenario.id, last_generation: whole("scenario.last_generation", scenario.last_generation) };
  readState(game.state, new Saved(part("state"), "state"), saved.raw("game_over_reason_ref"));
  readInto<GameFlags>(game.flags, new Saved(part("flags"), "flags"));

  game.stars = new Map(saved.list("star_systems", readStar).map((star) => [star.name, star]));
  if (game.stars.size === 0) throw saved.damaged("star_systems");
  game.undiscovered = saved.list("undiscovered", text).filter((name) => !game.stars.has(name));
  game.directors = saved.list("directors", readDirector);
  if (game.directors.length === 0) game.directors.push(newDirector(stream, game.state.generation));
  readTechnologies(game.technologies, saved.raw("technologies"));
  game.active_doctrines = saved.list("active_doctrines", text);

  game.threats = saved.list("pending_attack_warnings", (item, at) => readThreat(item, game.stars, at)).filter((threat) => threat !== null);
  // A save without it: whoever can hear us hears Earth as quiet as it was when saved.
  game.leakage_history = saved.list("leakage_history", (item, at) => {
    const [year, leaking] = pair(item, at);
    return [whole(at, year), float(at, leaking)];
  });
  game.info_attacks = saved.list("pending_info_attacks", (item, at) => {
    const [star, arrival] = pair(item, at);
    return [text(star, at), whole(at, arrival)];
  });
  const queue = saved.raw("pending_launches") === undefined ? "pending_trap_attacks" : "pending_launches";
  game.launches = saved.list(queue, (item, at) => readLaunch(item, at, (star) => game.stars.has(star) || game.undiscovered.includes(star))).filter((sent) => sent !== null);

  game.wow = readWow(game, part("wow_signal"));
  game.swan_songs = readSwanSongs(part("swan_songs"));
  game.scanned = new Set(saved.list("scanned_for_swan_song", text));
  for (const star of game.stars.values()) observe(game, star);
  game.integration = readIntegration(part("integration"));

  // A game older than the register goes on without it.
  const registered = (name: string): boolean => Object.hasOwn(data.discoveries, name);
  game.discoveries = saved.list("discoveries", text).filter(registered);
  game.probes = saved.list("probes", readProbe).filter((probe) => registered(probe.discovery));
  readCrises(game.crises, part("philosophical_events"));
  game.pending_crisis = game.crises.get(saved.ifAny("pending_philosophical_event", saved.text) ?? "") ?? null;

  readInto<Record<Evidence, number>>(game.evidence, new Saved(part("fermi_evidence"), "fermi_evidence"));
  game.genesis = readGenesis(part("genesis"));
  const stats = new Saved(part("stats"), "stats");
  for (const name of STATS) game.stats[name] = stats.number(name, 0);
  game.achievements = saved.list("achievements", text);
  game.log = saved.list("generation_log", (item) => item).filter((row): row is LogRow => isObject(row)).map((row) => ({ ...row }));
  game.events = [];
  return game;
}
