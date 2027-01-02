/** A recorded game played again by the TypeScript core, through the calls an interface makes. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { GameData } from "../../src/core/game";
import { PyRandom, type RandomState } from "../../src/core/random";
import { Refusal, Session } from "../../src/core/session";
import { english, ref } from "../../src/core/textkeys";
import { TABLES } from "../unit/core/wordsTable";
import { plain } from "./compare";
import type { Draw, Game, Json, Start, Step } from "./games";

const DATA = resolve(import.meta.dirname, "../../../data");
const json = <T>(file: string): T => JSON.parse(readFileSync(join(DATA, file), "utf8")) as T;

export const DATA_FILES: GameData = {
  catalog: [...json<{ stars: GameData["catalog"] }>("star_catalog.json").stars].sort((a, b) => a.distance - b.distance),
  technologies: json<{ technologies: GameData["technologies"] }>("tech_tree.json").technologies,
  discoveries: json("discoveries.json"),
  bank: TABLES,
  scenarios: { first_300_years: json("scenarios/first_300_years.json") },
};

export const digest = ({ words, index }: RandomState): string =>
  createHash("sha512").update(new Uint8Array(Uint32Array.from([...words, index]).buffer)).digest("hex").slice(0, 16);

/** The shared stream, watched as the recorder watches Python's. */
class WatchedStream extends PyRandom {
  // Not set while the constructor of `PyRandom` seeds it.
  private draws?: Draw[] = [];

  override random(): number {
    const value = super.random();
    this.draws?.push(["random", value, []]);
    return value;
  }
  override held(...bounds: number[]): number {
    const at = super.held(...bounds);
    this.draws?.splice(-1, 1, ["random", this.draws.at(-1)![1] as number, bounds.slice(0, at + 1)]);
    return at;
  }
  protected override below(n: number): number {
    const value = super.below(n);
    this.draws?.push(["below", n, value]);
    return value;
  }
  override seed(seed: number | bigint | string): void {
    super.seed(seed);
    this.draws?.push(["seed", seed as number]);
  }
  override setState(state: RandomState): void {
    super.setState(state);
    this.draws?.push(["restore", digest(state)]);
  }
  take(): Draw[] {
    const taken = this.draws!;
    this.draws = [];
    return taken;
  }
}

const isFloat = (value: Json): value is { float: string } => typeof value === "object" && value !== null && "float" in value;
/**
 * Two kinds of parameter no interface sends are read by Python alone, and are given here as what
 * comes to the same: a digit of another script is a digit, and `0.0` is no whole number.
 */
const parameter = (value: Json): unknown => (isFloat(value) ? 0.5 : value === "\u0660" || value === "\uff10" ? "0" : plain(value));
const parameters = (params: Json): string =>
  typeof params === "string" ? params : JSON.stringify(Object.fromEntries(Object.entries(params as Record<string, Json>).map(([name, value]) => [name, parameter(value)])));

/** The words of a parser belong to its language. */
const withoutParser = (message: unknown): unknown => (typeof message === "string" ? message.replace(/^(params is not valid JSON) \(.*\)$/s, "$1") : message);

/** The first view, which Python recorded as it was given: to look at a game once more forgets names of no star. */
function begin(session: Session, stream: PyRandom, { seed, scenario, save, rng }: Start): string | null {
  if (save !== undefined) {
    stream.seed(rng!);
    return session.load(JSON.stringify({ format_version: 1, program: plain(save) }));
  }
  if (seed !== undefined || scenario !== undefined) return session.newGame({ seed, scenario });
  stream.seed(0);
  return null;
}

/** `save`, `load` and `new_game`, which answer with a view or refuse. */
function otherCall(session: Session, action: string, params: Json): Record<string, unknown> {
  try {
    if (action === "@new_game") session.newGame(plain(params) as { seed?: number });
    else session.load(action === "@load" ? (params as string) : session.save());
    return { ok: true };
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    const key = ref(error.words)?.key;
    return { ok: false, message: english(error.words), ...(key === undefined ? {} : { message_key: key }) };
  }
}

/**
 * How much of a damaged file was read before it was refused is the engine's own affair: the stream
 * is put back, and only that is compared.
 */
const isRefusedLoad = (action: Step["action"], result: unknown): boolean => action?.[0] === "@load" && (result as { ok: boolean }).ok === false;

/** The steps the core answers with, asked for the same actions. */
export function* replay(game: Game): Generator<Step> {
  const stream = new WatchedStream(0);
  const session = new Session(DATA_FILES, stream, { entropy: () => 0, now: () => new Date(1977, 7, 15, 23, 16, 1) });
  const seen = (): { view: Json; save: Json } => {
    try {
      const file = JSON.parse(session.save()) as { program: Json };
      return { view: JSON.parse(session.state()) as Json, save: file.program };
    } catch (error) {
      if (error instanceof Refusal) return { view: null, save: null };
      throw error;
    }
  };
  for (const { action } of game.steps) {
    let result: Record<string, unknown> | null = null;
    let first: string | null = null;
    if (action === null) first = begin(session, stream, game.start);
    else if (action[0].startsWith("@")) result = otherCall(session, ...action);
    else {
      result = JSON.parse(session.perform(action[0], parameters(action[1]))) as Record<string, unknown>;
      if (String(result.message).startsWith("internal error")) throw new Error(`${game.name}, ${JSON.stringify(action)}: ${String(result.message)}`);
      result.message = withoutParser(result.message);
      result.state = result.state !== null;
    }
    const draws = stream.take();
    if (isRefusedLoad(action, result)) draws.splice(0, draws.length - 1);
    yield { action, result: result as Json, ...seen(), ...(first !== null && { view: JSON.parse(first) as Json }), draws, rng: digest(stream.getState()) };
  }
}

/** A recorded game with the words of Python's parser left out too. */
export function* recorded(game: Game): Generator<Step> {
  for (const step of game.steps) {
    const { action, result } = step;
    if (isRefusedLoad(action, result)) yield { ...step, draws: step.draws.slice(-1) };
    else yield typeof result === "object" && result !== null && "message" in result ? { ...step, result: { ...result, message: withoutParser(result.message) as Json } } : step;
  }
}
