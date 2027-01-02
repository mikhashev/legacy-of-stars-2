/** The first place two games differ, strictly: one digit, one space or one extra draw is a difference. */
import type { Json, Step } from "./games";

export interface Difference {
  /** 0 is the start of the game. */
  step: number;
  action: Step["action"];
  /** Such as `save.star_systems[3].knowledge`. */
  where: string;
  want: unknown;
  got: unknown;
}

/** The number of a recorded whole float, `{ float: "1.0" }`. */
const wholeFloat = (value: unknown): number | null =>
  typeof value === "object" && value !== null && "float" in value && typeof value.float === "string" ? Number(value.float) : null;

/**
 * Where `got` first departs from `want`, or null. Two games of the Python engine are told apart by
 * 50 and 50.0 too. The TypeScript core has numbers only, and its 50 is either: the engine was seen
 * to play on the same from saves without that difference (`tests/test_save_load.py`).
 */
export function differs(want: unknown, got: unknown, path = ""): Pick<Difference, "where" | "want" | "got"> | null {
  if (Object.is(want, got) || (typeof got === "number" && Object.is(wholeFloat(want), got))) return null;
  const objects = typeof want === "object" && typeof got === "object" && want !== null && got !== null;
  if (!objects || Array.isArray(want) !== Array.isArray(got)) return { where: path, want, got };
  if (Array.isArray(want)) {
    const other = got as unknown[];
    for (let i = 0; i < Math.max(want.length, other.length); i += 1) {
      const found = differs(want[i], other[i], `${path}[${i}]`);
      if (found) return found;
    }
    return null;
  }
  const a = want as Record<string, unknown>;
  const b = got as Record<string, unknown>;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const found = differs(a[key], b[key], path ? `${path}.${key}` : key);
    if (found) return found;
  }
  return null;
}

/** What a step is compared by, in the order that names the cause before its consequences. */
const PARTS = ["action", "draws", "result", "save", "view", "rng"] as const;

/** The first step at which an engine, asked for the same actions, answered otherwise. */
export function firstDifference(want: Iterable<Step>, got: Iterable<Step>): Difference | null {
  const others = got[Symbol.iterator]();
  let step = 0;
  for (const expected of want) {
    const next = others.next();
    if (next.done) return { step, action: expected.action, where: "the game ended early", want: expected.action, got: undefined };
    for (const part of PARTS) {
      const found = differs(expected[part], next.value[part], part);
      if (found) return { step, action: expected.action, ...found };
    }
    step += 1;
  }
  const extra = others.next();
  return extra.done ? null : { step, action: extra.value.action, where: "the game went on", want: undefined, got: extra.value.action };
}

/** A recorded value as the plain JSON a front end receives: a whole float is then just a number. */
export function plain(value: Json): unknown {
  if (Array.isArray(value)) return value.map(plain);
  if (value === null || typeof value !== "object") return value;
  const keys = Object.keys(value);
  if (keys.length === 1 && typeof value.float === "string") return Number(value.float);
  return Object.fromEntries(keys.map((key) => [key, plain(value[key]!)]));
}
