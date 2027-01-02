/** The stars the programme knows: the first five, those found later, and what each year's light changes. */
import { announceEvidence, allResearched, emit, yearNow, type Game } from "./game";
import { noteNews } from "./interest";
import { formatYear, hearsSwanSong, observed, observedYear, recordObservation, refreshObservation, skyChange, stagePhrase, type SkyChange } from "./observed";
import { fixed, round, sum } from "./python";
import { PyRandom } from "./random";
import { newStar, rollProfile, type CatalogEntry, type Star } from "./star";
import { WATCHED_FROM } from "./starView";
import { addSwanSong } from "./swanSongs";
import { text, type Words } from "./textkeys";
import { yearOfGeneration } from "./time";
import type { CivState } from "./timeline";
import { CROWDED, WORLDS } from "./worlds";

/** Brings what Earth sees of a star up to date, and notes the beacon of a death that has become visible. */
export function observe(game: Game, star: Star): void {
  refreshObservation(star, yearNow(game));
  if (star.has_civilization && star.is_extinct && star.has_swan_song && !game.swan_songs.songs.has(star.name))
    addSwanSong(game.swan_songs, game.stream, star.name, star.extinct_years_ago ?? 0, star.civilization_age, star.civilization_type);
}

/** A new generation has brought 25 years of light: whoever watches a star may see it change. */
export function observeSky(game: Game): void {
  const year = yearNow(game);
  const before = year - 25;
  for (const star of game.stars.values()) {
    const was = star.timeline && observed(star, before);
    observe(game, star);
    if (!was || star.knowledge < WATCHED_FROM) continue;
    const is = observed(star, year);
    const change = skyChange(was, is, hearsSwanSong(star, year));
    if (!change) continue;
    const seen = observedYear(star, year);
    recordObservation(star, year, true);
    noteNews(game);
    const entered = change === "stage_up" && is.stage ? { observed_stage: is.stage } : {};
    emit(game, "sky_change", changeWords(star.name, seen, change, is), { system: star.name, observed_year: seen, change, ...entered });
    if (change === "extinction" || change === "silence")
      announceEvidence(game, "extinction_evidence", 1, text("fermi.reason.fell_silent", `${star.name} observed to fall silent`, { system: star.name }));
  }
}

function changeWords(system: string, year: number, change: SkyChange, after: CivState): Words {
  const what = {
    stage_up: `they have entered the ${stagePhrase(after.stage)}.`,
    silence: "their broadcasts have stopped; only an automated beacon still carries.",
    extinction: "their broadcasts have stopped, and nothing has followed.",
    activity: "artificial signals have appeared where the sky was quiet.",
  }[change];
  const params = { system, year, ...(change === "stage_up" ? { stage: after.stage } : {}) };
  return text(`event.sky_change.${change}`, `🔭 New light from ${system} (as of ${formatYear(year)}): ${what}`, params);
}

// ---------------------------------------------------------------------------------- finding stars

/** How far the telescopes resolve a new star, by the highest tier of Detection; further with a fourth. */
const REACH_LY = [20, 35, 60, 100];
export const reachLy = (game: Game): number =>
  REACH_LY[Math.max(0, ...allResearched(game).filter((tech) => tech.entry.category === "Detection").map((tech) => tech.tier))] ?? Infinity;

/** Chance of a generation to find a new star. */
export const discoveryChance = (game: Game): number => Math.min(0.85, 0.1 + sum(allResearched(game).map((tech) => tech.entry.detection_bonus ?? 0)));

/** The stars not found yet, nearest first; names the catalogue no longer has are dropped. */
export function pendingStars(game: Game): CatalogEntry[] {
  const catalog = new Map(game.data.catalog.map((entry) => [entry.name, entry]));
  game.undiscovered = game.undiscovered.filter((name) => !game.stars.has(name) && catalog.has(name));
  return game.undiscovered.map((name) => catalog.get(name)!);
}
export const withinReach = (game: Game): number => pendingStars(game).filter((entry) => entry.distance <= reachLy(game)).length;

/** Takes the nearest star in reach that `wanted` agrees to off the list. */
export function takeNearest(game: Game, wanted: (entry: CatalogEntry) => boolean = () => true): CatalogEntry | null {
  const entry = pendingStars(game).find((candidate) => candidate.distance <= reachLy(game) && wanted(candidate));
  if (!entry) return null;
  game.undiscovered = game.undiscovered.filter((name) => name !== entry.name);
  return entry;
}

const make = (game: Game, entry: CatalogEntry): Star => newStar(entry, game.stream, game.civ_seed_base, WORLDS[game.world]);

/**
 * A star not on our list yet, and whoever has lived there all along. Its people come from a stream
 * of their own, so they are the same whenever the star is found, and a save needs to hold nothing
 * of them: whether they have noticed us shows in what they have sent.
 */
export function unlistedStar(game: Game, entry: CatalogEntry): Star {
  const { name } = entry;
  let star = game.unlisted.get(name);
  if (!star) {
    star = newStar(entry, new PyRandom(`unlisted:${game.civ_seed_base}:${name}`), game.civ_seed_base, WORLDS[game.world]);
    star.has_detected_earth = game.launches.some((sent) => sent.system === name) || game.info_attacks.some(([sender]) => sender === name);
    game.unlisted.set(name, star);
  }
  return star;
}

function join(game: Game, star: Star): Star {
  game.stars.set(star.name, star);
  observe(game, star);
  return star;
}
const addStar = (game: Game, entry: CatalogEntry): Star => join(game, unlistedStar(game, entry));
/** One the game begins with: its people are rolled from the game's own stream, like those of the first five. */
export const addStartingStar = (game: Game, entry: CatalogEntry): Star => join(game, make(game, entry));

/** Something has come from a star we had not listed: now we have. */
export function listSender(game: Game, name: string): void {
  if (!game.undiscovered.includes(name)) return;
  const entry = pendingStars(game).find((candidate) => candidate.name === name);
  if (!entry) return;
  game.undiscovered = game.undiscovered.filter((other) => other !== name);
  const star = addStar(game, entry);
  star.has_detected_earth = true; // what it sent has left the queue, and a loaded game knew it only from there
  const { distance } = star;
  game.stats.systems_discovered += 1;
  const shown = fixed(distance, 1);
  const words = `🔭 ${name} (${shown} LY) was not on our target list. It is now: something from there has reached us.`;
  emit(game, "system_discovered", text("event.system_revealed", words, { system: name, distance: Number(shown) }), { system: name, distance });
}

/** Telescopes look for new stars, twice when they are good enough. */
export function discoverStars(game: Game): void {
  const chance = discoveryChance(game);
  for (const roll of chance > 0.6 ? [chance, chance / 2] : [chance]) {
    if (game.undiscovered.length === 0) break;
    if (!game.stream.chance(roll)) continue;
    const entry = takeNearest(game);
    if (!entry) continue;
    const { name, distance, spectral_type } = addStar(game, entry);
    game.stats.systems_discovered += 1;
    const shown = fixed(distance, 1);
    const words = `🔭 ADDED TO SETI TARGET LIST: ${name} (${shown} LY, ${spectral_type || "unknown type"}). Focus Research to learn whether anyone lives there.`;
    const params = { system: name, distance: Number(shown) };
    const found = spectral_type ? text("event.system_discovered", words, { ...params, spectral_type }) : text("event.system_discovered_untyped", words, params);
    emit(game, "system_discovered", found, { system: name, distance });
  }
}

// ---------------------------------------------------------------------------------- the first five

const FIRST_STARS = 5;
const CHOSEN_FROM = 8;
/**
 * The silence has to end: among the first five there should be a civilization near enough to study
 * whose next step is seen from Earth between generations 8 and 30. Where there is none, one star
 * at a time is rolled again from a stream of its own, so that no other roll of the game moves.
 * Every star stays an ordinary roll, and after the last attempt the game begins without it.
 * Only the crowded world promises: where neighbours are old or few, the sky may stay as it is.
 */
const ATTEMPTS = 100;
const PROMISED = { from: yearOfGeneration(8), to: yearOfGeneration(30), withinLy: 20 };

const keepsPromise = (star: Star): boolean =>
  star.has_civilization &&
  !star.is_extinct &&
  star.distance <= PROMISED.withinLy &&
  (star.timeline?.events ?? []).some((event) => {
    const seen = event.year + round(star.distance);
    return event.kind === "stage" && seen >= PROMISED.from && seen <= PROMISED.to;
  });

export function firstStars(game: Game): void {
  const { catalog } = game.data;
  const chosen = game.stream.sample(catalog.slice(0, CHOSEN_FROM), FIRST_STARS).sort((a, b) => a.distance - b.distance);
  const stars = chosen.map((entry) => make(game, entry));
  game.stars = new Map(stars.map((star) => [star.name, star]));
  game.undiscovered = catalog.map((entry) => entry.name).filter((name) => !game.stars.has(name));
  for (let attempt = 1; game.world === CROWDED && attempt < ATTEMPTS && !stars.some(keepsPromise); attempt += 1) {
    const star = stars[(attempt - 1) % stars.length]!;
    rollProfile(star, new PyRandom(`gen8_30_guarantee:${game.civ_seed_base}:${attempt}:${star.name}`), game.civ_seed_base, WORLDS[game.world]);
  }
  for (const star of stars) observe(game, star);
}
