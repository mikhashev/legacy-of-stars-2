/**
 * The six cues and the room tone as Web Audio graphs. There is no audio file: every sound is
 * oscillators and one buffer of seeded noise, shaped by envelopes computed here.
 *
 * The same functions build a cue in the live context and in an OfflineAudioContext, so what
 * the tests measure is what is played. Each cue is written to the character the design
 * document gives it (GDD section 9); whether it is pleasant is for an ear to say, not for
 * this file.
 *
 * Two rules keep a cue free of clicks. Every envelope is a curve whose first and last points
 * are zero, so a source is only ever started and stopped in silence. And the last node of
 * every chain is an envelope, so the cue ends in exact zeros and not in a filter's ringing.
 */
import type { CueName } from "./names";

export interface CueSpec {
  /** Seconds from the first sample until every source has stopped. */
  length: number;
  /** The stated range, in seconds, of the stretch that is above -60 dBFS. */
  audible: readonly [min: number, max: number];
  /** How long the cue holds the foreground: the next cue of the same moment waits this long. */
  lead: number;
}

/** After its hit the strike keeps the room silent for this long (GDD: "then silence for a second"). */
export const STRIKE_SILENCE = 1;

export const CUES: Readonly<Record<CueName, CueSpec>> = {
  transmit: { length: 1.6, audible: [0.9, 1.6], lead: 0.5 },
  handover: { length: 3.4, audible: [2.2, 3.4], lead: 1.0 },
  arrival: { length: 1.5, audible: [1.0, 1.5], lead: 0.6 },
  contact: { length: 3.6, audible: [2.8, 3.6], lead: 1.4 },
  launch_light: { length: 1.45, audible: [1.0, 1.45], lead: 1.1 },
  // The lead covers the hit and the silence after it, so nothing of the same moment fills it.
  strike: { length: 0.9, audible: [0.5, 0.9], lead: 0.9 + STRIKE_SILENCE },
};

/* ---------------------------------------------------------------- noise */

const NOISE_SECONDS = 6;
const NOISE_SEED = 0x1977;

/**
 * White noise from a fixed seed (mulberry32), so two renders of a cue are the same samples.
 * White on purpose: its loop seam is one more random step among random steps, where a
 * filtered buffer would tick once per loop. The colour comes from filter nodes.
 */
export function makeNoise(ctx: BaseAudioContext): AudioBuffer {
  const length = Math.round(NOISE_SECONDS * ctx.sampleRate);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let state = NOISE_SEED;
  for (let i = 0; i < length; i += 1) {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    data[i] = ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1;
  }
  return buffer;
}

/* ---------------------------------------------------------------- envelopes */

export type Shape = (seconds: number) => number;

/** Envelope points per second: 0.5 ms apart, fine enough for a 4 ms attack. */
const CURVE_RATE = 2000;

/** 0 to 1 over `attack`, with no corner at either end. */
export const rise = (t: number, attack: number): number =>
  t <= 0 ? 0 : t >= attack ? 1 : 0.5 - 0.5 * Math.cos((Math.PI * t) / attack);

/** 1 until `from`, then an exponential decay with time constant `tau`. */
export const fall = (t: number, from: number, tau: number): number => (t <= from ? 1 : Math.exp(-(t - from) / tau));

/** 1, then down to 0 over the last `fade` seconds before `total`. */
export const close = (t: number, total: number, fade: number): number =>
  t >= total ? 0 : t <= total - fade ? 1 : 0.5 + 0.5 * Math.cos((Math.PI * (t - (total - fade))) / fade);

/** `shape` sampled over `seconds` and scaled by `peak`; the two end points are zero by construction. */
export function envelope(seconds: number, peak: number, shape: Shape): Float32Array {
  const count = Math.max(3, Math.ceil(seconds * CURVE_RATE) + 1);
  const values = new Float32Array(count);
  for (let i = 1; i < count - 1; i += 1) values[i] = peak * shape((i / (count - 1)) * seconds);
  return values;
}

/** A cue's envelopes never change, so each is computed once for the whole session. */
const envelopes = new Map<string, Float32Array>();

function cachedEnvelope(key: string, seconds: number, peak: number, shape: Shape): Float32Array {
  let values = envelopes.get(key);
  if (!values) {
    values = envelope(seconds, peak, shape);
    envelopes.set(key, values);
  }
  return values;
}

/* ---------------------------------------------------------------- a voice */

/** Sources run this long past the end of their envelope, in silence. */
const STOP_MARGIN = 0.02;

/** One playing cue: everything needed to connect it, cut it short and let go of it. */
export interface Voice {
  name: CueName;
  at: number;
  /** Context time after which nothing of the voice is running. */
  end: number;
  /** Unity gain in front of the mix; a release fades it. */
  out: GainNode;
  sources: AudioScheduledSourceNode[];
  /** The source that stops last; its `ended` is the voice's end. */
  tail: AudioScheduledSourceNode;
  /** Context time a release began at, or null. */
  released: number | null;
}

interface Glide {
  /** Where the frequency arrives, exponentially. */
  to?: number;
  /** In how many seconds; the part's whole length when absent. */
  over?: number;
  /** Seconds after the cue's start. */
  delay?: number;
  cents?: number;
}

class VoiceBuilder {
  readonly out: GainNode;
  readonly sources: AudioScheduledSourceNode[] = [];
  private tailStop = 0;
  private tailSource: AudioScheduledSourceNode | null = null;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly name: CueName,
    private readonly at: number,
    private readonly noiseBuffer: AudioBuffer,
  ) {
    this.out = ctx.createGain();
  }

  get tail(): AudioScheduledSourceNode {
    if (!this.tailSource) throw new Error(`cue "${this.name}" has no source`);
    return this.tailSource;
  }

  private run(source: AudioScheduledSourceNode, start: number, seconds: number, offset?: number): void {
    if (offset === undefined) source.start(start);
    else (source as AudioBufferSourceNode).start(start, offset);
    const stop = start + seconds + STOP_MARGIN;
    source.stop(stop);
    this.sources.push(source);
    if (stop > this.tailStop) {
      this.tailStop = stop;
      this.tailSource = source;
    }
  }

  osc(type: OscillatorType, hz: number, seconds: number, glide: Glide = {}): OscillatorNode {
    const start = this.at + (glide.delay ?? 0);
    const node = this.ctx.createOscillator();
    node.type = type;
    node.frequency.value = hz;
    if (glide.to !== undefined) {
      node.frequency.setValueAtTime(hz, start);
      node.frequency.exponentialRampToValueAtTime(glide.to, start + (glide.over ?? seconds));
    }
    if (glide.cents) node.detune.value = glide.cents;
    this.run(node, start, seconds);
    return node;
  }

  /** `offset` is where in the shared buffer this part reads, so two parts do not share a grain. */
  noise(seconds: number, offset: number, delay = 0): AudioBufferSourceNode {
    const node = this.ctx.createBufferSource();
    node.buffer = this.noiseBuffer;
    node.loop = true;
    this.run(node, this.at + delay, seconds, offset);
    return node;
  }

  filter(type: BiquadFilterType, hz: number, q: number, glide: Glide = {}): BiquadFilterNode {
    const node = this.ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = hz;
    node.Q.value = q;
    if (glide.to !== undefined && glide.over !== undefined) {
      const start = this.at + (glide.delay ?? 0);
      node.frequency.setValueAtTime(hz, start);
      node.frequency.exponentialRampToValueAtTime(glide.to, start + glide.over);
    }
    return node;
  }

  /** A gain that is zero outside the part and follows `peak * shape` inside it. */
  env(part: string, seconds: number, peak: number, shape: Shape, delay = 0): GainNode {
    const node = this.ctx.createGain();
    node.gain.value = 0;
    node.gain.setValueCurveAtTime(cachedEnvelope(`${this.name}/${part}`, seconds, peak, shape), this.at + delay, seconds);
    return node;
  }
}

function chain(...nodes: AudioNode[]): void {
  for (let i = 1; i < nodes.length; i += 1) (nodes[i - 1] as AudioNode).connect(nodes[i] as AudioNode);
}

/* ---------------------------------------------------------------- the six cues */

/** D major with the ninth on top, low and spread: [frequency, weight]. */
const CONTACT_CHORD: ReadonlyArray<readonly [number, number]> = [
  [146.83, 1],
  [220.0, 0.8],
  [293.66, 0.7],
  [369.99, 0.75],
  [440.0, 0.5],
  [659.26, 0.28],
];

/** A tritone apart, the second lower: [frequency, seconds after the start]. */
const LAUNCH_TONES: ReadonlyArray<readonly [number, number]> = [
  [1046.5, 0],
  [739.99, 0.42],
];

const GRAPHS: Readonly<Record<CueName, (v: VoiceBuilder) => void>> = {
  /** A short rising pulse, and a tail that goes on rising and thins into noise. */
  transmit(v) {
    chain(
      v.osc("sine", 330, 0.42, { to: 1320, over: 0.2 }),
      v.env("pulse", 0.42, 0.3, (t) => rise(t, 0.01) * fall(t, 0.15, 0.05) * close(t, 0.42, 0.08)),
      v.out,
    );
    chain(
      v.noise(1.6, 0.11),
      v.filter("bandpass", 1300, 1.4, { to: 5200, over: 1.5 }),
      v.env("tail", 1.6, 0.42, (t) => rise(t - 0.08, 0.16) * fall(t, 0.24, 0.36) * close(t, 1.6, 0.3)),
      v.out,
    );
  },

  /** A low thud, then a long breath out while the light front crosses the map. */
  handover(v) {
    chain(
      v.osc("sine", 92, 1.3, { to: 46, over: 0.32 }),
      v.env("thud", 1.3, 0.3, (t) => rise(t, 0.008) * fall(t, 0.03, 0.26) * close(t, 1.3, 0.2)),
      v.out,
    );
    // An octave above the thud, for speakers that cannot move air at 46 Hz.
    chain(
      v.osc("triangle", 184, 1.0, { to: 92, over: 0.32 }),
      v.filter("lowpass", 420, 0.7),
      v.env("knock", 1.0, 0.14, (t) => rise(t, 0.008) * fall(t, 0.02, 0.14) * close(t, 1.0, 0.2)),
      v.out,
    );
    chain(
      v.noise(3.4, 0.37),
      v.filter("lowpass", 1500, 0.6, { to: 240, over: 3.0 }),
      v.filter("highpass", 110, 0.7),
      v.env("breath", 3.4, 0.4, (t) => rise(t - 0.04, 0.55) * fall(t, 0.7, 0.85) * close(t, 3.4, 0.6)),
      v.out,
    );
  },

  /** One clean tone. */
  arrival(v) {
    chain(
      v.osc("sine", 659.26, 1.5),
      v.env("tone", 1.5, 0.24, (t) => rise(t, 0.012) * fall(t, 0.012, 0.32) * close(t, 1.5, 0.25)),
      v.out,
    );
    chain(
      v.osc("sine", 1318.51, 0.9),
      v.env("octave", 0.9, 0.025, (t) => rise(t, 0.012) * fall(t, 0.012, 0.16) * close(t, 0.9, 0.2)),
      v.out,
    );
  },

  /** A chord that swells in slowly: the one warm sound of the set. */
  contact(v) {
    const warm = v.filter("lowpass", 1400, 0.5);
    CONTACT_CHORD.forEach(([hz, weight], index) => {
      const delay = index * 0.05;
      const seconds = 3.5 - delay;
      const note = v.env(`note${index}`, seconds, 0.07 * weight, (t) => rise(t, 0.32) * fall(t, 1.0, 0.7), delay);
      v.osc("triangle", hz, seconds, { delay, cents: -5 }).connect(note);
      v.osc("sine", hz, seconds, { delay, cents: 5 }).connect(note);
      note.connect(warm);
    });
    chain(warm, v.env("close", 3.6, 1, (t) => close(t, 3.6, 0.6)), v.out);
  },

  /** Two cold tones, each a pair of sines beating slowly, nothing below them. No glide: not a siren. */
  launch_light(v) {
    const cold = v.filter("highpass", 600, 0.7);
    LAUNCH_TONES.forEach(([hz, delay], index) => {
      const tone = v.env(`tone${index}`, 1.0, 0.105, (t) => rise(t, 0.006) * fall(t, 0.006, 0.2) * close(t, 1.0, 0.2), delay);
      v.osc("sine", hz, 1.0, { delay }).connect(tone);
      v.osc("sine", hz * 1.004, 1.0, { delay }).connect(tone);
      // A partial that belongs to no harmonic series, as struck glass has.
      const glint = v.env(`glint${index}`, 0.5, 0.02, (t) => rise(t, 0.004) * fall(t, 0.004, 0.07) * close(t, 0.5, 0.1), delay);
      v.osc("sine", hz * 2.76, 0.5, { delay }).connect(glint);
      tone.connect(cold);
      glint.connect(cold);
    });
    chain(cold, v.env("close", 1.45, 1, (t) => close(t, 1.45, 0.05)), v.out);
  },

  /** A dull low hit with nothing above a few hundred hertz. The silence after it is the mixer's. */
  strike(v) {
    const dull = v.filter("lowpass", 380, 0.6);
    chain(
      v.osc("sine", 66, 0.9, { to: 34, over: 0.24 }),
      v.env("hit", 0.9, 0.215, (t) => rise(t, 0.006) * fall(t, 0.02, 0.2) * close(t, 0.9, 0.2)),
      dull,
    );
    chain(
      v.osc("triangle", 150, 0.7, { to: 75, over: 0.24 }),
      v.env("body", 0.7, 0.14, (t) => rise(t, 0.006) * fall(t, 0.01, 0.11) * close(t, 0.7, 0.2)),
      dull,
    );
    // Two octaves above the hit and very short: what a small speaker can still show of it.
    chain(
      v.osc("triangle", 260, 0.5, { to: 130, over: 0.2 }),
      v.env("knock", 0.5, 0.14, (t) => rise(t, 0.005) * fall(t, 0.008, 0.07) * close(t, 0.5, 0.15)),
      dull,
    );
    chain(
      v.noise(0.45, 0.83),
      v.filter("lowpass", 320, 0.7),
      v.env("thump", 0.45, 0.315, (t) => rise(t, 0.004) * fall(t, 0.004, 0.08) * close(t, 0.45, 0.15)),
      dull,
    );
    chain(dull, v.env("close", 0.9, 1, (t) => close(t, 0.9, 0.12)), v.out);
  },
};

/** Builds one cue with its first sample at context time `at`. Nothing is connected to the mix yet. */
export function buildCue(ctx: BaseAudioContext, name: CueName, at: number, noise: AudioBuffer): Voice {
  const builder = new VoiceBuilder(ctx, name, at, noise);
  GRAPHS[name](builder);
  return {
    name,
    at,
    end: at + CUES[name].length + STOP_MARGIN,
    out: builder.out,
    sources: builder.sources,
    tail: builder.tail,
    released: null,
  };
}

/* ---------------------------------------------------------------- the room tone */

/** The stated range of the room tone's level at full volume, as RMS in dBFS. */
export const ROOM_RMS_DB: readonly [min: number, max: number] = [-44, -34];

const ROOM_LEVEL = 0.08;

/**
 * The steady background of an equipment room: air handling (dark broadband noise), a duct
 * (a narrow band read at half speed, so it never lines up with the air), and a trace of
 * mains hum. No pitch moves and nothing repeats sooner than the noise buffer, read at two
 * speeds under a slow drift, comes round.
 */
export function buildRoomTone(ctx: BaseAudioContext, noise: AudioBuffer, at: number): AudioNode {
  const out = ctx.createGain();
  out.gain.value = ROOM_LEVEL;

  const air = ctx.createBufferSource();
  air.buffer = noise;
  air.loop = true;
  const airLow = ctx.createBiquadFilter();
  airLow.type = "lowpass";
  airLow.frequency.value = 650;
  airLow.Q.value = 0.5;
  const airHigh = ctx.createBiquadFilter();
  airHigh.type = "highpass";
  airHigh.frequency.value = 80;
  airHigh.Q.value = 0.5;
  const airLevel = ctx.createGain();
  chain(air, airLow, airHigh, airLevel, out);

  const duct = ctx.createBufferSource();
  duct.buffer = noise;
  duct.loop = true;
  duct.playbackRate.value = 0.5;
  const ductBand = ctx.createBiquadFilter();
  ductBand.type = "bandpass";
  ductBand.frequency.value = 230;
  ductBand.Q.value = 3;
  const ductLevel = ctx.createGain();
  ductLevel.gain.value = 0.6;
  chain(duct, ductBand, ductLevel, out);

  // A transformer hums at twice the mains frequency; 50 Hz mains gives 100 and 200.
  for (const [hz, level] of [[100, 0.05], [200, 0.02]] as const) {
    const hum = ctx.createOscillator();
    hum.frequency.value = hz;
    const humLevel = ctx.createGain();
    humLevel.gain.value = level;
    chain(hum, humLevel, out);
    hum.start(at);
  }

  // The air drifts by a few per cent over about nine seconds, so the room is not a frozen loop.
  const drift = ctx.createOscillator();
  drift.frequency.value = 0.11;
  const driftDepth = ctx.createGain();
  driftDepth.gain.value = 0.07;
  chain(drift, driftDepth);
  driftDepth.connect(airLevel.gain);
  drift.start(at);

  air.start(at, 0);
  duct.start(at, 2.9);
  return out;
}
