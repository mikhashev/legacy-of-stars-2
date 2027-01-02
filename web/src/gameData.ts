/**
 * The files of `data/` as the TypeScript core takes them. The core opens no files itself; the
 * worker (`coreWorker.ts`) and the tests both hand it these.
 */
import discoveries from "../../data/discoveries.json";
import catalogue from "../../data/i18n/en.json";
import firstCenturies from "../../data/scenarios/first_300_years.json";
import stars from "../../data/star_catalog.json";
import tree from "../../data/tech_tree.json";
import replies from "../../data/templates/alien_replies.json";
import repliesEnglish from "../../data/templates/alien_replies.en.json";
import fallbacksEnglish from "../../data/templates/fallbacks.en.json";
import special from "../../data/templates/special_messages.json";
import specialEnglish from "../../data/templates/special_messages.en.json";
import songs from "../../data/templates/swan_songs.json";
import songsEnglish from "../../data/templates/swan_songs.en.json";
import wow from "../../data/templates/wow_responses.json";
import wowEnglish from "../../data/templates/wow_responses.en.json";
import type { BankTables } from "./core/bank";
import type { GameData } from "./core/game";

const BANK: BankTables = {
  alien_replies: replies,
  swan_songs: songs,
  wow_responses: wow,
  special_messages: special,
  english: { ...repliesEnglish, ...fallbacksEnglish, ...specialEnglish, ...songsEnglish, ...wowEnglish },
  people: new Set(Object.keys(catalogue).filter((key) => key.startsWith("person."))),
};

// The compiler reads a JSON file's lists as `string[]` and `number[]`, wider than what the core
// asks for; `tests/parity` plays recorded games with these very files.
export const GAME_DATA = {
  catalog: [...stars.stars].sort((a, b) => a.distance - b.distance),
  technologies: tree.technologies,
  discoveries,
  bank: BANK,
  scenarios: { first_300_years: firstCenturies },
} as unknown as GameData;
