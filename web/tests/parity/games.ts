/**
 * The games `scripts/record_parity.py` recorded, read back: one `Step` for the start and one for
 * every action, each with everything the Python engine could be asked for at that point.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import type { StarTable } from "../unit/core/starTable";
import type { WordsTable } from "../unit/core/wordsTable";
import type { ThreatsTable } from "../unit/core/threatsTable";
import type { TimelineRow } from "../unit/core/timelineTable";

const ROOT = resolve(import.meta.dirname, "../../..");
const RECORDED = join(import.meta.dirname, "recorded");

/** Plain JSON, in which a float without a fraction is `{ float: "1.0" }`. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** A draw from the shared random stream, or what was done to the stream itself. */
export type Draw =
  /** A number from 0 to 1 and every chance it was held against: `roll < chance`. */
  | ["random", Json, Json[]]
  | ["below", number, number]
  | ["seed", number]
  /** Put back to the state with this digest, which the stream has been in before. */
  | ["restore", string];

/** What a player of any engine needs to begin the game. Empty: no game yet, and the stream at `seed(0)`. */
export interface Start {
  seed?: number;
  scenario?: string;
  world?: string;
  /** A game begun from a save, whose stream is then seeded with `rng`. */
  save?: Json;
  rng?: number;
}

export interface Step {
  /**
   * The action and its parameters; null for the start. Parameters may be raw text. `@reload`,
   * `@load` and `@new_game` are the session's own `load(save())`, `load` and `new_game`.
   */
  action: [id: string, params: Json] | null;
  /** The answer as it came, but for `state`: whether it carried one. The state itself is `view`. */
  result: Json;
  view: Json;
  save: Json;
  draws: Draw[];
  /** The digest of the stream's state after the action. */
  rng: string;
}

export interface Game {
  name: string;
  start: Start;
  steps: Iterable<Step>;
}

type Change = [path: (string | number)[], value?: Json];

/**
 * `base` with the changes made, as a new value: the parts a change passes through are copied and
 * the rest is shared, so a step already handed out never changes.
 */
function changed(base: Json, changes: Change[]): Json {
  let root = base;
  const fresh = new Set<Json>();
  const own = (value: Json): Json => {
    if (fresh.has(value)) return value;
    const copy = Array.isArray(value) ? [...value] : { ...(value as Record<string, Json>) };
    fresh.add(copy);
    return copy;
  };
  for (const change of changes) {
    const [path] = change;
    if (path.length === 0) {
      root = change[1]!;
      continue;
    }
    root = own(root);
    let holder = root as Record<string | number, Json>;
    for (const key of path.slice(0, -1)) {
      holder[key] = own(holder[key]!);
      holder = holder[key] as Record<string | number, Json>;
    }
    const last = path[path.length - 1]!;
    if (change.length === 1) delete holder[last];
    else holder[last] = change[1]!;
  }
  return root;
}

function read(name: string, file: string): Game {
  const lines = gunzipSync(readFileSync(file)).toString("utf8").trimEnd().split("\n");
  const { start } = JSON.parse(lines[0]!) as { start: Start };
  return {
    name,
    start,
    steps: {
      *[Symbol.iterator]() {
        let view: Json = null;
        let save: Json = null;
        for (const text of lines.slice(1)) {
          const line = JSON.parse(text) as { do: Step["action"]; result: Json; draws: Draw[]; view: Change[]; save: Change[]; rng: string };
          view = changed(view, line.view);
          save = changed(save, line.save);
          yield { action: line.do, result: line.result, view, save, draws: line.draws, rng: line.rng };
        }
      },
    },
  };
}

/** The game kept in git (`scripts/record_parity.py --small`): the unit tests have no other. */
export const readSmallGame = (): Game => read("demo-talker-reply", resolve(import.meta.dirname, "../fixtures/core/demo-talker-reply.jsonl.gz"));

/** Every float in the file of a game, as Python wrote it. */
export function floatsOf(name: string): Set<string> {
  const text = gunzipSync(readFileSync(join(RECORDED, `${name}.jsonl.gz`))).toString("utf8");
  const found = new Set<string>();
  // Outside strings, but for those that stand for a whole float.
  for (const [token, float] of text.matchAll(/"float":"([^"]+)"|"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:e[+-]\d+)?/g)) {
    if (float !== undefined) found.add(float);
    else if (!token.startsWith('"') && /[.e]/.test(token)) found.add(token);
  }
  return found;
}

const readTable = (file: string): unknown => JSON.parse(gunzipSync(readFileSync(join(RECORDED, file))).toString("utf8"));

/** The catalogue as 150 games make it, and how it looks from Earth (`scripts/star_table.py`). */
export const readStarTable = (): StarTable => readTable("stars.json.gz") as StarTable;

/** Histories of civilizations from a thousand games (`scripts/timeline_table.py`). */
export const readTimelines = (): TimelineRow[] => readTable("timelines.json.gz") as TimelineRow[];

/** What the bank wrote, and last messages found, from forty streams (`scripts/words_table.py`). */
export const readWords = (): WordsTable => readTable("words.json.gz") as WordsTable;

/** Six thousand stars that may overhear us and as many fleets (`scripts/threats_table.py`). */
export const readThreats = (): ThreatsTable => readTable("threats.json.gz") as ThreatsTable;

export interface DamagedRow {
  what: "star" | "old star" | "songs" | "threat" | "game";
  path: (string | number)[];
  junk: Json;
  saved: Json;
  /** Null when Python stopped. */
  read: Json;
}
/** Saves damaged in one place each, and what Python made of them (`scripts/damaged_table.py`). */
export const readDamaged = (): DamagedRow[] => readTable("damaged.json.gz") as DamagedRow[];

export const readGame = (name: string): Game => read(name, join(RECORDED, `${name}.jsonl.gz`));
/** The same game played by the engine with one rule of that family broken on purpose. */
export const readMistake = (family: string): Game => read(family, join(RECORDED, "mistakes", `${family}.jsonl.gz`));

export interface Manifest {
  fingerprint: string;
  games: { name: string; steps: number; generation: number; end: string }[];
  mistakes: Record<string, string>;
  /** How many times each action, event, crisis answer, defence and technology was met. */
  met: Record<string, number>;
}

/** The sources a recording depends on: the same digest as `fingerprint` of the recorder. */
function fingerprint(): string {
  const under = (dir: string, extension: string, deep: boolean): string[] =>
    readdirSync(join(ROOT, dir), { recursive: deep, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
      .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)).replace(/\\/g, "/"));
  const files = [...under("src", ".py", true), ...under("data", ".json", true), ...under("scripts", ".py", false), ...under("tests/data/saves", ".json", false), "tests/test_two_worlds.py"];
  const digest = createHash("sha256");
  for (const file of files.sort()) {
    digest.update(`${file}\0`);
    digest.update(readFileSync(join(ROOT, file)).toString("latin1").replace(/\r\n/g, "\n"), "latin1");
    digest.update("\0");
  }
  return digest.digest("hex");
}

/** The games of `scripts/record_many.py`. */
export const readOneOfMany = (name: string): Game => read(name, join(RECORDED, "many", `${name}.jsonl.gz`));
export const manyManifest = (): Manifest & { seldom: string[] } => manifest("many/", "parity:many") as Manifest & { seldom: string[] };

/** What was recorded. Throws when that is not what the engine here would play. */
export function manifest(folder = "", command = "parity"): Manifest {
  const file = join(RECORDED, folder, "manifest.json");
  const again = `run \`npm run ${command}\`, which records the games first`;
  if (!existsSync(file)) throw new Error(`no recorded games: ${again}`);
  const found = JSON.parse(readFileSync(file, "utf8")) as Manifest;
  if (found.fingerprint !== fingerprint()) throw new Error(`the recorded games are of another engine: ${again}`);
  return found;
}
