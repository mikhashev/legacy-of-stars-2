/**
 * The last messages of dead civilizations: `src/swan_song_messages.py`. What one is about is
 * drawn when its beacon is first heard; the words are written when the player finds it.
 */
import type { TextProvider } from "./provider";
import { int } from "./python";
import type { PyRandom } from "./random";
import { Saved } from "./saved";
import { english, text, type Text, type Words } from "./textkeys";

/** What a message is about, how often, and what finding it brings. */
const CATEGORIES = {
  warning: { weight: 0.3, rewards: { knowledge: 20, research_points: 100, public_support: -5, message: "Dark Forest evidence... public fears grow." } },
  archive: { weight: 0.25, rewards: { knowledge: 30, research_points: 150, tech_hint: true, message: "Vast knowledge archive recovered!" } },
  technical: { weight: 0.2, rewards: { research_points: 250, tech_discount: 0.25, message: "Technical schematics decoded! Research accelerated." } },
  plea: {
    weight: 0.15,
    rewards: { knowledge: 15, research_points: 50, public_support: -10, message: "Their desperation is... haunting. Public morale affected." },
  },
  philosophy: {
    weight: 0.1,
    rewards: { knowledge: 10, public_support: 10, research_points: 75, message: "Their wisdom inspires humanity. Public support increases." },
  },
} satisfies Record<string, { weight: number; rewards: Rewards }>;
type Category = keyof typeof CATEGORIES;
const NAMES = Object.keys(CATEGORIES) as Category[];

export interface Rewards {
  knowledge?: number;
  research_points: number;
  /** In per cent. */
  public_support?: number;
  tech_hint?: boolean;
  /** Off the next technology, as a share of its cost. */
  tech_discount?: number;
  message: string;
}

export interface SwanSong {
  readonly system_name: string;
  /** Of a damaged save it may be any word. */
  readonly category: string;
  readonly extinct_years_ago: number;
  readonly civ_age: number;
  readonly civ_type: string | null;
  discovered: boolean;
  /** Null until it is found. */
  message: Words | null;
}

/** By the name of the star. */
export interface SwanSongs {
  next_tech_discount: number;
  songs: Map<string, SwanSong>;
}
export const noSwanSongs = (): SwanSongs => ({ next_tech_discount: 0, songs: new Map() });

/** A civilization this old left more behind. */
const ANCIENT = 100_000;

export function rewards(song: SwanSong): Rewards {
  const { rewards: usual } = CATEGORIES[NAMES.find((name) => name === song.category) ?? "philosophy"];
  if (song.civ_age <= ANCIENT) return { ...usual };
  return { ...usual, research_points: usual.research_points + 100, message: `${usual.message} (Ancient civilization bonus!)` };
}

/** How long they lasted, in words and as the number the words state: no language learns a more exact age. */
export function existence(age: number): { words: string; years: number } {
  if (age < 10_000) return { words: `${int(age)} years`, years: int(age) };
  return { words: `${int(age / 1000)} thousand years`, years: int(age / 1000) * 1000 };
}

/** The record of a beacon just heard. */
export function addSwanSong(all: SwanSongs, stream: PyRandom, star: string, extinctYearsAgo: number, age: number, type: string | null): SwanSong {
  const weights = NAMES.map((name) => CATEGORIES[name].weight);
  const category = stream.choices(NAMES, weights)[0]!;
  const song = { system_name: star, category, extinct_years_ago: extinctYearsAgo, civ_age: age, civ_type: type, discovered: false, message: null };
  all.songs.set(star, song);
  return song;
}

/** The words, written once. */
function wordsOf(song: SwanSong, writer: TextProvider): Words {
  if (song.message === null || english(song.message) === "") {
    const { words, years } = existence(song.civ_age);
    const context = { system: song.system_name, existence_duration: words, existence_years: years, extinct_years_ago: song.extinct_years_ago };
    song.message = writer.compose({ kind: "swan_song", intent: song.category, voice: song.civ_type, context });
  }
  return song.message;
}

export type Scan =
  | { error: Text }
  | { message: Words; rewards: Rewards; system: string; category: string; civ_type: string | null };

/** One deep scan of a star for its last message. Never below 20 % of knowledge, sure from 60 %. */
export function scan(all: SwanSongs, star: string, knowledge: number, stream: PyRandom, writer: TextProvider): Scan {
  const song = all.songs.get(star);
  if (!song) return { error: text("message.scan.no_song", "No swan song exists for this system") };
  if (song.discovered) return { error: text("message.scan.already_found", "Swan song already discovered") };
  if (knowledge < 20)
    return { error: text("message.scan.too_little_knowledge", "Insufficient knowledge. Need 20%+ to detect artifacts.", { percent: 20 }) };
  const chance = Math.min(1, ((knowledge - 20) / 40) * 0.5 + 0.5);
  if (stream.random() > chance) {
    const percent = int(chance * 100);
    return { error: text("message.scan.in_progress", `Deep scan in progress... (${percent}% detection probability)`, { percent }) };
  }
  const message = wordsOf(song, writer);
  song.discovered = true;
  const found = rewards(song);
  all.next_tech_discount += found.tech_discount ?? 0;
  return { message, rewards: found, system: star, category: song.category, civ_type: song.civ_type };
}

/** The discount saved up, which is then used up. */
export function takeDiscount(all: SwanSongs): number {
  const discount = all.next_tech_discount;
  all.next_tech_discount = 0;
  return discount;
}

export const writeSwanSongs = (all: SwanSongs): Record<string, unknown> => ({
  next_tech_discount: all.next_tech_discount,
  swan_songs: [...all.songs.values()].map((song) => ({ ...song, message: song.message && english(song.message) })),
});

/** Throws `SaveError` for what Python would stop at. */
export function readSwanSongs(data: unknown, where = "swan_songs"): SwanSongs {
  const saved = new Saved(data, where);
  const songs = saved.list("swan_songs", (item, at): [string, SwanSong] => {
    const song = new Saved(item, at);
    const name = song.text("system_name");
    return [
      name,
      {
        system_name: name,
        category: song.text("category"),
        extinct_years_ago: song.number("extinct_years_ago", 0),
        civ_age: song.number("civ_age", 0),
        civ_type: song.orNull("civ_type", song.text),
        discovered: song.flag("discovered"),
        message: song.orNull("message", song.text),
      },
    ];
  });
  return { next_tech_discount: saved.float("next_tech_discount", 0), songs: new Map(songs) };
}
