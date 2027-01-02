/**
 * Python's `random.Random`, bit for bit: the engine's games are a seed plus a list of actions,
 * so a TypeScript core must draw exactly the numbers the Python one draws.
 *
 * Mersenne Twister (MT19937) with CPython's seeding and CPython's way of turning its words into
 * floats, ranges, choices and samples (Lib/random.py, Modules/_randommodule.c). Held to numbers
 * printed by Python itself: tests/unit/core/random.test.ts.
 */
import { sha512 } from "./sha512";

const N = 624;
const M = 397;

/** The magnitude of an integer as 32-bit words, least significant first: what `seed(int)` uses. */
function words(value: bigint): number[] {
  let rest = value < 0n ? -value : value;
  const out: number[] = [];
  do {
    out.push(Number(rest & 0xffffffffn));
    rest >>= 32n;
  } while (rest > 0n);
  return out;
}

/** `int.from_bytes(text + sha512(text), "big")`: how Python turns a string into a seed. */
function textSeed(text: string): bigint {
  const bytes = new TextEncoder().encode(text);
  let value = 0n;
  for (const part of [bytes, sha512(bytes)]) for (const byte of part) value = (value << 8n) | BigInt(byte);
  return value;
}

export interface RandomState {
  readonly words: readonly number[];
  readonly index: number;
}

export class PyRandom {
  private mt = new Uint32Array(N);
  private index = N;

  constructor(seed: number | bigint | string) {
    this.seed(seed);
  }

  seed(seed: number | bigint | string): void {
    if (typeof seed === "number" && !Number.isSafeInteger(seed)) throw new RangeError(`not a whole seed: ${seed}`);
    this.initByArray(words(typeof seed === "string" ? textSeed(seed) : BigInt(seed)));
  }

  getState(): RandomState {
    return { words: [...this.mt], index: this.index };
  }

  setState(state: RandomState): void {
    if (state.words.length !== N) throw new RangeError("not a generator state");
    this.mt = Uint32Array.from(state.words);
    this.index = state.index;
  }

  private initByArray(key: readonly number[]): void {
    const mt = this.mt;
    mt[0] = 19650218;
    for (let i = 1; i < N; i += 1) {
      const previous = mt[i - 1]! ^ (mt[i - 1]! >>> 30);
      mt[i] = Math.imul(1812433253, previous) + i;
    }
    let i = 1;
    let j = 0;
    for (let k = Math.max(N, key.length); k > 0; k -= 1) {
      const previous = mt[i - 1]! ^ (mt[i - 1]! >>> 30);
      mt[i] = (mt[i]! ^ Math.imul(previous, 1664525)) + key[j]! + j;
      i += 1;
      j += 1;
      if (i >= N) {
        mt[0] = mt[N - 1]!;
        i = 1;
      }
      if (j >= key.length) j = 0;
    }
    for (let k = N - 1; k > 0; k -= 1) {
      const previous = mt[i - 1]! ^ (mt[i - 1]! >>> 30);
      mt[i] = (mt[i]! ^ Math.imul(previous, 1566083941)) - i;
      i += 1;
      if (i >= N) {
        mt[0] = mt[N - 1]!;
        i = 1;
      }
    }
    mt[0] = 0x80000000;
    this.index = N;
  }

  private nextWord(): number {
    const mt = this.mt;
    if (this.index >= N) {
      for (let k = 0; k < N; k += 1) {
        const y = (mt[k]! & 0x80000000) | (mt[(k + 1) % N]! & 0x7fffffff);
        mt[k] = mt[(k + M) % N]! ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
      }
      this.index = 0;
    }
    let y = mt[this.index]!;
    this.index += 1;
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }

  /** A float in [0, 1) with 53 random bits. */
  random(): number {
    const a = this.nextWord() >>> 5;
    const b = this.nextWord() >>> 6;
    return (a * 67108864 + b) / 9007199254740992;
  }

  /** `bits` random bits, at most 32: every range the engine draws from is far smaller. */
  getrandbits(bits: number): number {
    if (!Number.isInteger(bits) || bits < 0 || bits > 32) throw new RangeError(`getrandbits(${bits})`);
    return bits === 0 ? 0 : this.nextWord() >>> (32 - bits);
  }

  /**
   * Draws a number and holds it against each bound in turn: the place of the first it is below,
   * or how many there are. Every chance of the game goes through here, so that the chance itself
   * can be compared with Python's and not only what came of it.
   */
  held(...bounds: number[]): number {
    const roll = this.random();
    const at = bounds.findIndex((bound) => roll < bound);
    return at < 0 ? bounds.length : at;
  }

  /** `random() < probability`. */
  chance(probability: number): boolean {
    return this.held(probability) === 0;
  }

  protected below(n: number): number {
    if (!Number.isInteger(n) || n <= 0 || n > 0xffffffff) throw new RangeError(`empty or too wide range: ${n}`);
    const bits = 32 - Math.clz32(n);
    let r = this.getrandbits(bits);
    while (r >= n) r = this.getrandbits(bits);
    return r;
  }

  /** A whole number from `start` up to but not including `stop`. */
  randrange(start: number, stop?: number): number {
    return stop === undefined ? this.below(start) : start + this.below(stop - start);
  }

  /** A whole number from `low` to `high`, both included. */
  randint(low: number, high: number): number {
    return low + this.below(high - low + 1);
  }

  uniform(low: number, high: number): number {
    return low + (high - low) * this.random();
  }

  choice<T>(items: readonly T[]): T {
    return items[this.below(items.length)]!;
  }

  /** `k` draws with replacement; without weights every item is as likely. */
  choices<T>(items: readonly T[], weights?: readonly number[], k = 1): T[] {
    const n = items.length;
    if (!weights) return Array.from({ length: k }, () => items[Math.floor(this.random() * n)]!);
    if (weights.length !== n) throw new RangeError("as many weights as items");
    const cumulative: number[] = [];
    let total = 0;
    for (const weight of weights) cumulative.push((total += weight));
    if (!(total > 0) || !Number.isFinite(total)) throw new RangeError("the weights must add up to more than zero");
    return Array.from({ length: k }, () => {
      const at = this.random() * total;
      let index = 0;
      while (index < n - 1 && at >= cumulative[index]!) index += 1;
      return items[index]!;
    });
  }

  /** `k` different items in the order drawn. */
  sample<T>(items: readonly T[], k: number): T[] {
    const n = items.length;
    if (k < 0 || k > n) throw new RangeError("sample larger than what it is drawn from");
    // CPython draws differently for small and large pools, and the draws must match.
    let setSize = 21;
    if (k > 5) setSize += 4 ** Math.ceil(Math.log(k * 3) / Math.log(4));
    const out: T[] = [];
    if (n <= setSize) {
      const pool = [...items];
      for (let i = 0; i < k; i += 1) {
        const j = this.below(n - i);
        out.push(pool[j]!);
        pool[j] = pool[n - i - 1]!;
      }
      return out;
    }
    const taken = new Set<number>();
    for (let i = 0; i < k; i += 1) {
      let j = this.below(n);
      while (taken.has(j)) j = this.below(n);
      taken.add(j);
      out.push(items[j]!);
    }
    return out;
  }
}
