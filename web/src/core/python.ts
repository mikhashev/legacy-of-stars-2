/**
 * Python's numbers and strings where JavaScript's differ. The engine's texts, chances and saves
 * were all made with Python's, and a core that plays the same games has to write, round, add and
 * cut as it does. Held to a table Python printed: tests/unit/core/python.test.ts.
 *
 * What is not carried over is the difference between 50 and 50.0. JavaScript has one kind of
 * number, and the engine plays on the same from a save whose whole floats were made integers. So
 * the place that writes a number says which it is: `repr` for what Python holds as a float,
 * `String` for an integer.
 */

/** `repr(x)` and `f"{x}"` of a float: `1.0`, `0.1`, `1e-05`, `1e+16`. */
export function repr(x: number): string {
  if (!Number.isFinite(x)) return Number.isNaN(x) ? "nan" : x > 0 ? "inf" : "-inf";
  const sign = x < 0 || Object.is(x, -0) ? "-" : "";
  const [mantissa, power] = Math.abs(x).toExponential().split("e") as [string, string];
  const digits = mantissa.replace(".", "");
  const exponent = Number(power);
  if (exponent < -4 || exponent >= 16) return `${sign}${mantissa}e${exponent < 0 ? "-" : "+"}${String(Math.abs(exponent)).padStart(2, "0")}`;
  if (exponent < 0) return `${sign}0.${"0".repeat(-exponent - 1)}${digits}`;
  const whole = digits.slice(0, exponent + 1).padEnd(exponent + 1, "0");
  return `${sign}${whole}.${digits.slice(exponent + 1) || "0"}`;
}

const view = new DataView(new ArrayBuffer(8));

/** |x| times a power of ten as a whole number, half to even: exact, on the number x really is. */
function scaled(x: number, digits: number): bigint {
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  const stored = Number((bits >> 52n) & 0x7ffn);
  const mantissa = (bits & 0xfffffffffffffn) | (stored ? 1n << 52n : 0n);
  const exponent = Math.max(stored, 1) - 1075;
  const value = mantissa * 10n ** BigInt(digits);
  if (exponent >= 0) return value << BigInt(exponent);
  const shift = BigInt(-exponent);
  const whole = value >> shift;
  const twice = (value - (whole << shift)) << 1n;
  const one = 1n << shift;
  return twice > one || (twice === one && whole & 1n) ? whole + 1n : whole;
}

/** `f"{x:.2f}"`, and with `signed` `f"{x:+.2f}"`. A rounded-off minus stays, as in Python: `-0`. */
export function fixed(x: number, digits: number, signed = false): string {
  if (!Number.isFinite(x)) return (signed && !(x < 0) ? "+" : "") + repr(x);
  const sign = x < 0 || Object.is(x, -0) ? "-" : signed ? "+" : "";
  const text = scaled(x, digits).toString().padStart(digits + 1, "0");
  return sign + (digits ? `${text.slice(0, -digits)}.${text.slice(-digits)}` : text);
}

/** `f"{x:.1%}"`. */
export const percent = (x: number, digits: number): string => `${fixed(x * 100, digits)}%`;

/** A whole number of Python has no minus zero, which JavaScript makes of -0.4. */
const whole = (x: number): number => x + 0;

/** `round(x, digits)`, and without digits the integer `round(x)`: half to even, where `Math.round` goes up. */
export function round(x: number, digits?: number): number {
  if (!Number.isFinite(x)) return x;
  return digits === undefined ? whole(Number(fixed(x, 0))) : Number(fixed(x, digits));
}

/** `int(x)`: towards zero. */
export const int = (x: number): number => whole(Math.trunc(x));

/**
 * `sum(...)`. From 3.12 on Python keeps what each addition of floats loses and adds it at the
 * end, so that ten times 0.1 is 1. For integers it is the plain sum.
 */
export function sum(values: Iterable<number>): number {
  let total = 0;
  let lost = 0;
  for (const value of values) {
    const next = total + value;
    lost += Math.abs(total) >= Math.abs(value) ? total - next + value : value - next + total;
    total = next;
  }
  return lost && Number.isFinite(lost) ? total + lost : total;
}

/**
 * JSON as it leaves the core. Python stops at a division by zero, where JavaScript goes on with
 * `Infinity` or `NaN` and would write them as `null`: here the core stops too.
 */
export function toJson(value: unknown, indent?: number): string {
  const checked = (key: string, item: unknown): unknown => {
    if (typeof item === "number" && !Number.isFinite(item)) throw new RangeError(`${key || "the value"} is ${item}`);
    return item;
  };
  return JSON.stringify(value, checked, indent);
}

/** What `str.strip()` takes for a space: not the byte order mark `trim` takes, but the separators it leaves. */
const SPACE = "[\\t-\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]+";
const TRAILING = new RegExp(`${SPACE}$`);
const LEADING = new RegExp(`^${SPACE}`);

export const rstrip = (text: string): string => text.replace(TRAILING, "");
export const strip = (text: string): string => rstrip(text.replace(LEADING, ""));

/** `len(text)`: characters, where JavaScript counts an emoji as two. */
export const length = (text: string): number => [...text].length;

/** `text[:count]`, in characters. */
export const first = (text: string, count: number): string => (text.length <= count ? text : [...text].slice(0, count).join(""));

/** `text.split()`. */
export const split = (text: string): string[] => text.split(new RegExp(SPACE)).filter(Boolean);

const INTEGER = /^[+-]?\d+(?:_\d+)*$/;
const FLOAT = /^[+-]?(?:\d+(?:_\d+)*(?:\.(?:\d+(?:_\d+)*)?)?|\.\d+(?:_\d+)*)(?:[eE][+-]?\d+(?:_\d+)*)?$/;
const written = (text: string, form: RegExp): number | null => {
  const number = strip(text);
  return form.test(number) ? Number(number.replaceAll("_", "")) : null;
};

/** `int(text)`, null where Python raises. Digits of other scripts are not read. */
export const toInt = (text: string): number | null => {
  const number = written(text, INTEGER);
  return number === null ? null : whole(number);
};
/** `float(text)`, null where Python raises, and for `nan` and `inf`, which no file of the game holds. */
export const toFloat = (text: string): number | null => written(text, FLOAT);
