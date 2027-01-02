/**
 * A save file as it is read: by Python's rules, for the old engine reads the same files. What
 * Python converts is converted (`"7"` is a year, `1` is true) and what it stops at is refused, by
 * the name of the field. So is a value of a kind no engine writes, which Python would keep and
 * stumble over years later: a damaged file is refused when it is opened or not at all.
 */
import { int, toFloat, toInt } from "./python";
import { restore, type Param, type Words } from "./textkeys";

/** Words for a developer; the player hears that the file is damaged. */
export class SaveError extends Error {
  constructor(field: string, value: unknown) {
    super(`the save is damaged: ${field} is ${value === undefined ? "missing" : JSON.stringify(value)}`);
    this.name = "SaveError";
  }
}

export const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** `bool(value)`: an empty list and an empty object are false too. */
const truthy = (value: unknown): boolean =>
  Array.isArray(value) ? value.length > 0 : isObject(value) ? Object.keys(value).length > 0 : Boolean(value);

/** `int(value)`. */
export function whole(field: string, value: unknown): number {
  const number = typeof value === "string" ? toInt(value) : typeof value === "boolean" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isFinite(number)) throw new SaveError(field, value);
  return int(number);
}

/** `float(value)`. */
export function float(field: string, value: unknown): number {
  const number = typeof value === "string" ? toFloat(value) : typeof value === "boolean" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isFinite(number)) throw new SaveError(field, value);
  return number;
}

/** `restore` of saved words and the reference beside them. */
export function words(field: string, value: unknown, reference: unknown): Words {
  if (typeof value !== "string") throw new SaveError(field, value);
  if (!truthy(reference)) return value;
  if (!isObject(reference)) throw new SaveError(`the reference of ${field}`, reference);
  const params = truthy(reference.params) ? reference.params : {};
  if (!isObject(params)) throw new SaveError(`the reference of ${field}`, reference);
  return typeof reference.key === "string" ? restore(value, { key: reference.key, params: params as Record<string, Param> }) : value;
}

/** An entry of two or more, such as `[text, generation]`. */
export function pair(value: unknown, field: string): [unknown, unknown] {
  if (!Array.isArray(value) || value.length < 2) throw new SaveError(field, value);
  return [value[0], value[1]];
}

/**
 * One object of a save. Every reader takes what stands for a field that is missing, and without
 * it the field has to be there; `null` is a value like any other.
 */
export class Saved {
  private readonly values: Record<string, unknown>;

  constructor(
    values: unknown,
    private readonly where: string,
  ) {
    if (!isObject(values)) throw new SaveError(where, values);
    this.values = values;
  }

  private field(name: string): string {
    return `${this.where}.${name}`;
  }

  damaged(name: string): SaveError {
    return new SaveError(this.field(name), this.values[name]);
  }

  private read<T>(name: string, missing: T | undefined, convert: (value: unknown) => T): T {
    const value = this.values[name];
    return value === undefined && missing !== undefined ? missing : convert(value);
  }

  /** Converted by `int`. */
  whole(name: string, missing?: number): number {
    return this.read(name, missing, (value) => whole(this.field(name), value));
  }

  /** Converted by `float`. */
  float(name: string, missing?: number): number {
    return this.read(name, missing, (value) => float(this.field(name), value));
  }

  /** One that counts something: it has no fraction, and is not read from words. */
  count(name: string, missing?: number): number {
    return this.read(name, missing, (value) => {
      if (!Number.isInteger(value)) throw this.damaged(name);
      return value as number;
    });
  }

  /** By truth, as `bool` does. */
  flag(name: string): boolean {
    return truthy(this.values[name]);
  }

  number(name: string, missing?: number): number {
    return this.read(name, missing, (value) => {
      if (typeof value !== "number" || !Number.isFinite(value)) throw this.damaged(name);
      return value;
    });
  }

  text(name: string, missing?: string): string {
    return this.read(name, missing, (value) => {
      if (typeof value !== "string") throw this.damaged(name);
      return value;
    });
  }

  /** What `read` makes of it, and null for null and for what is missing. */
  orNull<T>(name: string, read: (name: string) => T): T | null {
    return (this.values[name] ?? null) === null ? null : read.call(this, name);
  }

  oneOf<T extends string>(name: string, known: readonly T[]): T {
    const found = known.find((one) => one === this.values[name]);
    if (found === undefined) throw this.damaged(name);
    return found;
  }

  /** What `read` makes of it, and null for anything that is false. */
  ifAny<T>(name: string, read: (name: string) => T): T | null {
    return truthy(this.values[name]) ? read.call(this, name) : null;
  }

  /** Null for anything that is false. */
  object(name: string): Saved | null {
    return truthy(this.values[name]) ? new Saved(this.values[name], this.field(name)) : null;
  }

  /** It has to be there, and an object. */
  nested(name: string): Saved {
    return new Saved(this.values[name], this.field(name));
  }

  /** Each item read by `read`, which is told where it is. */
  list<T>(name: string, read: (item: unknown, where: string, at: number) => T): T[] {
    return this.read(name, [], (value) => {
      if (!Array.isArray(value)) throw this.damaged(name);
      return value.map((item, at) => read(item, `${this.field(name)}[${at}]`, at));
    });
  }

  /** The raw value, for what is passed on as it came. */
  raw(name: string): unknown {
    return this.values[name];
  }
}
