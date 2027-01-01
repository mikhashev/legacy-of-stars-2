/**
 * What can be said about a rendered sound without hearing it: level, length, how it opens
 * and closes, the largest step between two samples (a click is a step the spectrum does not
 * explain) and where its energy lies. Pure arithmetic on samples; no Web Audio.
 */

/** -60 dBFS: below this a sample does not count as sound. */
export const AUDIBLE = 0.001;

export interface Bands {
  /** Shares of the energy, 0 to 1, summing to 1 for any sound. */
  below200: number;
  from200to1k: number;
  from1kto4k: number;
  above4k: number;
}

export interface Measurement {
  sampleRate: number;
  /** Rendered length in seconds, silence included. */
  seconds: number;
  peak: number;
  peakDb: number;
  /** RMS over the audible stretch (first to last sample above -60 dBFS); 0 for silence. */
  rms: number;
  rmsDb: number;
  /** Time of the first audible sample, and the length of the audible stretch. */
  start: number;
  duration: number;
  firstSample: number;
  lastSample: number;
  /** The largest difference between two neighbouring samples, and when. */
  maxStep: number;
  maxStepAt: number;
  /** The largest step in the 2 ms that open the audible stretch, and in the 2 ms that close it. */
  openStep: number;
  closeStep: number;
  /** From 10 % to 90 % of the peak, the first time each is reached, in milliseconds. */
  attackMs: number;
  /** From the last sample above 10 % of the peak to the last audible one, in milliseconds. */
  tailMs: number;
  /** Mean of the samples: an offset here would thump at every start and stop. */
  dc: number;
  /** Energy-weighted mean frequency, and the strongest frequency, in hertz. */
  centroidHz: number;
  dominantHz: number;
  /** Share of the energy within 3 % of the strongest frequency. */
  dominantShare: number;
  bands: Bands;
}

export function decibels(linear: number): number {
  return linear > 0 ? 20 * Math.log10(linear) : -Infinity;
}

/** Peak, RMS and largest step of `samples[from, to)`. */
export function level(samples: Float32Array, from = 0, to = samples.length): { peak: number; rms: number; maxStep: number } {
  let peak = 0;
  let squares = 0;
  let maxStep = 0;
  for (let i = from; i < to; i += 1) {
    const value = samples[i] as number;
    const size = Math.abs(value);
    if (size > peak) peak = size;
    squares += value * value;
    if (i > from) {
      const step = Math.abs(value - (samples[i - 1] as number));
      if (step > maxStep) maxStep = step;
    }
  }
  return { peak, rms: to > from ? Math.sqrt(squares / (to - from)) : 0, maxStep };
}

/** In-place radix-2 FFT; `re.length` must be a power of two. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const r = re[i] as number;
      re[i] = re[j] as number;
      re[j] = r;
      const m = im[i] as number;
      im[i] = im[j] as number;
      im[j] = m;
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const angle = (-2 * Math.PI) / size;
    const stepRe = Math.cos(angle);
    const stepIm = Math.sin(angle);
    for (let block = 0; block < n; block += size) {
      let wRe = 1;
      let wIm = 0;
      for (let k = 0; k < size / 2; k += 1) {
        const a = block + k;
        const b = a + size / 2;
        const tRe = (re[b] as number) * wRe - (im[b] as number) * wIm;
        const tIm = (re[b] as number) * wIm + (im[b] as number) * wRe;
        re[b] = (re[a] as number) - tRe;
        im[b] = (im[a] as number) - tIm;
        re[a] = (re[a] as number) + tRe;
        im[a] = (im[a] as number) + tIm;
        const nextRe = wRe * stepRe - wIm * stepIm;
        wIm = wRe * stepIm + wIm * stepRe;
        wRe = nextRe;
      }
    }
  }
}

const FRAME = 8192;

/** Power per frequency bin, averaged over half-overlapping Hann frames. */
export function powerSpectrum(samples: Float32Array): Float64Array {
  const power = new Float64Array(FRAME / 2);
  const re = new Float64Array(FRAME);
  const im = new Float64Array(FRAME);
  for (let from = 0; from < Math.max(1, samples.length - FRAME / 2); from += FRAME / 2) {
    for (let i = 0; i < FRAME; i += 1) {
      const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME);
      re[i] = (from + i < samples.length ? (samples[from + i] as number) : 0) * window;
      im[i] = 0;
    }
    fft(re, im);
    for (let bin = 0; bin < FRAME / 2; bin += 1) {
      power[bin] = (power[bin] as number) + (re[bin] as number) ** 2 + (im[bin] as number) ** 2;
    }
  }
  return power;
}

function spectrumFigures(samples: Float32Array, sampleRate: number): Pick<Measurement, "centroidHz" | "dominantHz" | "dominantShare" | "bands"> {
  const power = powerSpectrum(samples);
  const binHz = sampleRate / FRAME;
  let total = 0;
  let weighted = 0;
  let strongest = 1;
  const bands: Bands = { below200: 0, from200to1k: 0, from1kto4k: 0, above4k: 0 };
  // Bin 0 is the offset, reported separately as `dc`.
  for (let bin = 1; bin < power.length; bin += 1) {
    const value = power[bin] as number;
    const hz = bin * binHz;
    total += value;
    weighted += value * hz;
    if (value > (power[strongest] as number)) strongest = bin;
    if (hz < 200) bands.below200 += value;
    else if (hz < 1000) bands.from200to1k += value;
    else if (hz < 4000) bands.from1kto4k += value;
    else bands.above4k += value;
  }
  if (total === 0) return { centroidHz: 0, dominantHz: 0, dominantShare: 0, bands };
  const dominantHz = strongest * binHz;
  let near = 0;
  // Three bins either side at least: a Hann window spreads one pure tone that far.
  const reach = Math.max(3, Math.round((dominantHz * 0.03) / binHz));
  for (let bin = Math.max(1, strongest - reach); bin <= Math.min(power.length - 1, strongest + reach); bin += 1) {
    near += power[bin] as number;
  }
  bands.below200 /= total;
  bands.from200to1k /= total;
  bands.from1kto4k /= total;
  bands.above4k /= total;
  return { centroidHz: weighted / total, dominantHz, dominantShare: near / total, bands };
}

export function measure(samples: Float32Array, sampleRate: number): Measurement {
  const whole = level(samples);
  let first = -1;
  let last = -1;
  let sum = 0;
  let maxStepAt = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const value = samples[i] as number;
    sum += value;
    if (Math.abs(value) > AUDIBLE) {
      if (first < 0) first = i;
      last = i;
    }
    if (i > 0 && Math.abs(value - (samples[i - 1] as number)) === whole.maxStep) maxStepAt = i;
  }

  let attackMs = 0;
  let tailMs = 0;
  if (first >= 0) {
    let tenth = -1;
    let ninety = -1;
    let lastTenth = first;
    for (let i = first; i <= last; i += 1) {
      const size = Math.abs(samples[i] as number);
      if (tenth < 0 && size >= 0.1 * whole.peak) tenth = i;
      if (ninety < 0 && size >= 0.9 * whole.peak) ninety = i;
      if (size >= 0.1 * whole.peak) lastTenth = i;
    }
    attackMs = ((ninety - tenth) / sampleRate) * 1000;
    tailMs = ((last - lastTenth) / sampleRate) * 1000;
  }

  const audible = first >= 0 ? level(samples, first, last + 1) : { peak: 0, rms: 0, maxStep: 0 };
  const edge = Math.round(0.002 * sampleRate);
  // One sample outside the stretch on each side: a click is the step into or out of it.
  const openStep = first >= 0 ? level(samples, Math.max(0, first - 1), Math.min(samples.length, first + edge)).maxStep : 0;
  const closeStep = first >= 0 ? level(samples, Math.max(0, last - edge), Math.min(samples.length, last + 2)).maxStep : 0;
  return {
    sampleRate,
    seconds: samples.length / sampleRate,
    peak: whole.peak,
    peakDb: decibels(whole.peak),
    rms: audible.rms,
    rmsDb: decibels(audible.rms),
    start: first >= 0 ? first / sampleRate : 0,
    duration: first >= 0 ? (last - first + 1) / sampleRate : 0,
    firstSample: samples.length > 0 ? (samples[0] as number) : 0,
    lastSample: samples.length > 0 ? (samples[samples.length - 1] as number) : 0,
    maxStep: whole.maxStep,
    maxStepAt: maxStepAt / sampleRate,
    openStep,
    closeStep,
    attackMs,
    tailMs,
    dc: samples.length > 0 ? sum / samples.length : 0,
    ...spectrumFigures(samples, sampleRate),
  };
}
