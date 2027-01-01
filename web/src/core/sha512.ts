/**
 * SHA-512 (FIPS 180-4), synchronous. Python mixes it into every seed given as text, and the
 * browser's own version answers only asynchronously. The constants are worked out, not typed in:
 * the first 64 fractional bits of the square and cube roots of the first primes.
 */
const MASK = (1n << 64n) - 1n;

function primes(count: number): bigint[] {
  const found: bigint[] = [];
  for (let n = 2n; found.length < count; n += 1n) if (found.every((p) => n % p !== 0n)) found.push(n);
  return found;
}

/** The whole part of the `degree`-th root of `value`. */
function root(value: bigint, degree: bigint): bigint {
  let low = 0n;
  let high = 1n << 80n;
  while (low < high) {
    const middle = (low + high + 1n) >> 1n;
    if (middle ** degree <= value) low = middle;
    else high = middle - 1n;
  }
  return low;
}

const PRIMES = primes(80);
const INITIAL = PRIMES.slice(0, 8).map((p) => root(p << 128n, 2n) & MASK);
const ROUND = PRIMES.map((p) => root(p << 192n, 3n) & MASK);

const rotate = (x: bigint, n: bigint): bigint => ((x >> n) | (x << (64n - n))) & MASK;

export function sha512(message: Uint8Array): Uint8Array {
  const length = Math.ceil((message.length + 17) / 128) * 128;
  const padded = new Uint8Array(length);
  padded.set(message);
  padded[message.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setBigUint64(length - 8, BigInt(message.length) * 8n);

  const hash = [...INITIAL];
  const w = new Array<bigint>(80);
  for (let block = 0; block < length; block += 128) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getBigUint64(block + i * 8);
    for (let i = 16; i < 80; i += 1) {
      const a = w[i - 15]!;
      const b = w[i - 2]!;
      const s0 = rotate(a, 1n) ^ rotate(a, 8n) ^ (a >> 7n);
      const s1 = rotate(b, 19n) ^ rotate(b, 61n) ^ (b >> 6n);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) & MASK;
    }
    let [a, b, c, d, e, f, g, h] = hash as [bigint, bigint, bigint, bigint, bigint, bigint, bigint, bigint];
    for (let i = 0; i < 80; i += 1) {
      const s1 = rotate(e, 14n) ^ rotate(e, 18n) ^ rotate(e, 41n);
      const t1 = (h + s1 + ((e & f) ^ (~e & MASK & g)) + ROUND[i]! + w[i]!) & MASK;
      const s0 = rotate(a, 28n) ^ rotate(a, 34n) ^ rotate(a, 39n);
      const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) & MASK;
      [h, g, f, e, d, c, b, a] = [g, f, e, (d + t1) & MASK, c, b, a, (t1 + t2) & MASK];
    }
    [a, b, c, d, e, f, g, h].forEach((value, i) => {
      hash[i] = (hash[i]! + value) & MASK;
    });
  }
  const out = new Uint8Array(64);
  const outView = new DataView(out.buffer);
  hash.forEach((value, i) => outView.setBigUint64(i * 8, value));
  return out;
}
