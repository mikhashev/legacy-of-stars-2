/**
 * The cues without a sound card: each one rendered through an OfflineAudioContext by the
 * same mixer the live layer uses, and measured (measure.ts). Registered with `__los` as part
 * of the `"audio"` provider, so a test can ask for any render by name.
 *
 * Beside the six cues and the room tone there are scenes: situations whose result is a
 * claim of this layer (no pile-up above the ceiling, a second of silence after a strike, no
 * click when the volume or the gate moves), each with the windows a test has to look at.
 */
import { CUES, STRIKE_SILENCE } from "./cues";
import { CUE_NAMES, type CueName } from "./names";
import { type Measurement, decibels, level, measure } from "./measure";
import { Mixer } from "./mixer";
import { CueScheduler, type PlannedCue } from "./schedule";

export const SCENE_NAMES = ["room_tone", "handover_burst", "pile_up", "strike_in_room", "volume_step", "gate"] as const;
export type SceneName = (typeof SCENE_NAMES)[number];
export type RenderName = CueName | SceneName;

export interface RenderOptions {
  /** The volume control's value, 0 to 1 (default 1). */
  volume?: number;
  sampleRate?: number;
  /** Also return the samples themselves (for writing a WAV). */
  samples?: boolean;
}

export interface WindowLevel {
  from: number;
  to: number;
  peak: number;
  rms: number;
  rmsDb: number;
  maxStep: number;
}

export interface RenderReport extends Measurement {
  name: RenderName;
  volume: number;
  /** For a scene with the scheduler in it: what it decided. */
  plan?: PlannedCue[];
  /** Named stretches of a scene, measured on their own. */
  windows: Record<string, WindowLevel>;
  samples?: Float32Array;
}

/** A cue is rendered with this much silence before it and after its last source has stopped. */
const LEAD_IN = 0.05;
const LEAD_OUT = 0.25;

/** When a scene's event happens: late enough for the room tone to have come in fully. */
const SCENE_AT = 3;

interface Scene {
  seconds: number;
  windows: Record<string, readonly [from: number, to: number]>;
  plan?: PlannedCue[];
  /** Schedules the scene on a mixer whose context has not started. */
  run(mixer: Mixer, volume: number): void;
}

/** Everything one handover can deliver, asked for in one tick. */
const BURST: readonly CueName[] = ["handover", "arrival", "arrival", "contact", "arrival", "launch_light", "strike", "transmit"];

function scene(name: SceneName): Scene {
  switch (name) {
    case "room_tone":
      return { seconds: 8, windows: { settled: [3, 8] }, run: (mixer) => mixer.setRoom(true, 0) };

    case "handover_burst": {
      // As the scheduler places them, with nothing else sounding.
      const plan = new CueScheduler().plan(BURST, SCENE_AT, 0).starts;
      const end = Math.max(...plan.map((cue) => cue.at + CUES[cue.name].length));
      return {
        seconds: end + 3,
        windows: {},
        plan,
        run(mixer) {
          mixer.setRoom(true, 0);
          for (const cue of plan) mixer.start(cue.name, cue.at, 0);
        },
      };
    }

    case "pile_up":
      // What the scheduler exists to prevent: every cue twice on the same sample. The strike
      // goes first so it does not cut the others; the ceiling alone has to hold.
      return {
        seconds: SCENE_AT + 5,
        windows: { pile: [SCENE_AT, SCENE_AT + 1] },
        run(mixer) {
          mixer.setRoom(true, 0);
          const others = CUE_NAMES.filter((cue) => cue !== "strike");
          for (const cue of ["strike", ...others, ...others] as const) mixer.start(cue, SCENE_AT, 0);
        },
      };

    case "strike_in_room": {
      // A handover's long breath is still sounding when the strike lands half a second later.
      const quiet = SCENE_AT + CUES.strike.length;
      return {
        seconds: quiet + STRIKE_SILENCE + 3,
        windows: {
          before: [SCENE_AT - 0.4, SCENE_AT],
          cut: [SCENE_AT, SCENE_AT + 0.2],
          silence: [quiet, quiet + STRIKE_SILENCE],
          after: [quiet + STRIKE_SILENCE + 1.6, quiet + STRIKE_SILENCE + 3],
        },
        run(mixer) {
          mixer.setRoom(true, 0);
          mixer.start("handover", SCENE_AT - 0.5, 0);
          mixer.start("strike", SCENE_AT, 0);
        },
      };
    }

    case "volume_step":
      // The control dragged from full to a third and back while the fullest steady sound plays.
      return {
        seconds: SCENE_AT + 4,
        windows: { before: [SCENE_AT + 0.5, SCENE_AT + 0.8], down: [SCENE_AT + 0.8, SCENE_AT + 1], up: [SCENE_AT + 1.4, SCENE_AT + 1.6] },
        run(mixer, volume) {
          mixer.setRoom(true, 0);
          mixer.start("contact", SCENE_AT, 0);
          mixer.setVolume(0.3 * volume, SCENE_AT + 0.8);
          mixer.setVolume(volume, SCENE_AT + 1.4);
        },
      };

    case "gate":
      // The window loses focus in the middle of the chord and gets it back a second later.
      return {
        seconds: SCENE_AT + 4,
        windows: {
          before: [SCENE_AT + 0.5, SCENE_AT + 0.8],
          closing: [SCENE_AT + 0.8, SCENE_AT + 0.9],
          closed: [SCENE_AT + 0.9, SCENE_AT + 1.8],
          opening: [SCENE_AT + 1.8, SCENE_AT + 2.2],
        },
        run(mixer) {
          mixer.setRoom(true, 0);
          mixer.start("contact", SCENE_AT, 0);
          mixer.setGate(false, SCENE_AT + 0.8);
          mixer.setGate(true, SCENE_AT + 1.8);
        },
      };
  }
}

/** One cue alone, with a little silence either side. */
function single(name: CueName): Scene {
  return {
    seconds: LEAD_IN + CUES[name].length + LEAD_OUT,
    windows: {},
    run: (mixer) => mixer.start(name, LEAD_IN, 0),
  };
}

const isCue = (name: string): name is CueName => (CUE_NAMES as readonly string[]).includes(name);
const isScene = (name: string): name is SceneName => (SCENE_NAMES as readonly string[]).includes(name);

export async function render(name: RenderName, options: RenderOptions = {}): Promise<RenderReport> {
  const sampleRate = options.sampleRate ?? 48000;
  const volume = options.volume ?? 1;
  if (!isCue(name) && !isScene(name)) throw new Error(`audio: nothing to render called "${String(name)}"`);
  const staged = isCue(name) ? single(name) : scene(name);

  const ctx = new OfflineAudioContext(1, Math.ceil(staged.seconds * sampleRate), sampleRate);
  const mixer = new Mixer(ctx, volume, true);
  mixer.output.connect(ctx.destination);
  staged.run(mixer, volume);

  const samples = (await ctx.startRendering()).getChannelData(0);
  const windows: Record<string, WindowLevel> = {};
  for (const [label, [from, to]] of Object.entries(staged.windows)) {
    const measured = level(samples, Math.round(from * sampleRate), Math.min(samples.length, Math.round(to * sampleRate)));
    windows[label] = { from, to, peak: measured.peak, rms: measured.rms, rmsDb: decibels(measured.rms), maxStep: measured.maxStep };
  }
  const report: RenderReport = { name, volume, ...measure(samples, sampleRate), windows };
  if (staged.plan) report.plan = staged.plan;
  if (options.samples) report.samples = samples;
  return report;
}
