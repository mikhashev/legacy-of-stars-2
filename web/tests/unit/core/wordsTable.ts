/** What Python's bank wrote (`scripts/words_table.py`), and the same asked of the TypeScript core. */
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { Bank, type BankTables } from "../../../src/core/bank";
import type { TextRequest } from "../../../src/core/provider";
import { PyRandom } from "../../../src/core/random";
import { addSwanSong, existence, noSwanSongs, rewards, scan, takeDiscount, writeSwanSongs } from "../../../src/core/swanSongs";
import { english, ref, type Words } from "../../../src/core/textkeys";

interface TextRow {
  bank: "real" | "made up";
  seed: string;
  request: [kind: TextRequest["kind"], intent: string | null, voice: string | null];
  context: number;
  [found: string]: unknown;
}
type SongStep = { star: string; add: [silent: number, age: number, type: string | null] } | { star: string; scan: number } | { saved: unknown };
export interface WordsTable {
  contexts: Record<string, unknown>[];
  made_up: Record<string, object>;
  texts: TextRow[];
  songs: { seed: number; steps: SongStep[] }[];
}

const DATA = resolve(import.meta.dirname, "../../../../data");
const json = (file: string): Record<string, never> => JSON.parse(readFileSync(join(DATA, file), "utf8")) as Record<string, never>;

const ENGLISH = Object.assign({}, ...readdirSync(join(DATA, "templates")).filter((file) => file.endsWith(".en.json")).map((file) => json(`templates/${file}`))) as Record<string, string>;
/** The bank of the game. */
export const TABLES: BankTables = {
  alien_replies: json("templates/alien_replies.json"),
  swan_songs: json("templates/swan_songs.json"),
  wow_responses: json("templates/wow_responses.json"),
  special_messages: json("templates/special_messages.json"),
  english: ENGLISH,
  people: new Set(Object.keys(json("i18n/en.json")).filter((key) => key.startsWith("person."))),
};

const said = (words: Words): object => ({ text: english(words), ref: ref(words) });

export function wordsInTypeScript({ contexts, made_up, texts, songs }: WordsTable): WordsTable {
  // Python has the texts for an empty group in its code, here they are texts like the others.
  const fallbacks = json("templates/fallbacks.en.json");
  const madeUp = { ...TABLES, ...made_up, english: { ...fallbacks, ...made_up["alien_replies.en"], ...made_up["swan_songs.en"] } } as BankTables;
  return {
    contexts,
    made_up,
    texts: texts.map(({ bank, seed, request, context }) => {
      const stream = new PyRandom(seed);
      const [kind, intent, voice] = request;
      const words = new Bank(bank === "real" ? TABLES : madeUp, stream).compose({ kind, intent, voice, context: contexts[context]! });
      return { bank, seed, request, context, ...said(words), next: stream.random() };
    }),
    songs: songs.map(({ seed, steps }) => {
      const stream = new PyRandom(seed);
      const bank = new Bank(TABLES, stream);
      const all = noSwanSongs();
      const again = steps.map((step) => {
        if ("add" in step) {
          const song = addSwanSong(all, stream, step.star, ...step.add);
          const { words, years } = existence(song.civ_age);
          return { star: step.star, add: step.add, rewards: rewards(song), duration: words, years };
        }
        if ("scan" in step) {
          const found = scan(all, step.star, step.scan, stream, bank);
          const words = "error" in found ? found.error : found.message;
          const { message: _, ...rest } = "error" in found ? { message: null } : found;
          return { star: step.star, scan: step.scan, ...said(words), found: "error" in found ? null : rest, discount: all.next_tech_discount };
        }
        return { saved: JSON.parse(JSON.stringify(writeSwanSongs(all))) as unknown, taken: takeDiscount(all), left: all.next_tech_discount, next: stream.random() };
      });
      return { seed, steps: again };
    }),
  };
}
