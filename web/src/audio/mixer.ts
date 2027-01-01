/**
 * The mix: cues and the room tone into one ceiling, one volume and one gate.
 *
 *   cues ─┐
 *         ├─ sum ─ ceiling (limiter.ts) ─ volume ─ gate ─ output
 *   room ─┘
 *
 * It takes any BaseAudioContext, so the live layer and the offline renderer run the same
 * code. It decides nothing about when a cue plays (schedule.ts) or whether the context runs
 * (live.ts).
 */
import { CUES, STRIKE_SILENCE, buildCue, buildRoomTone, makeNoise, type Voice } from "./cues";
import { Fader } from "./fader";
import type { CueName } from "./names";
import { RANGE, limiterCurve } from "./limiter";

/** Seconds a volume change takes. */
const VOLUME_FADE = 0.08;
/** The room tone comes in slowly and leaves a little faster. */
const ROOM_IN = 2.5;
const ROOM_OUT = 1;
/** A voice that is cut short fades over this long. */
export const RELEASE = 0.12;
/** After a strike's silence the room returns over this long. */
const ROOM_BACK = 1.5;
/** Closing the gate (focus lost) is quick; opening it is gentler. */
export const GATE_CLOSE = 0.06;
export const GATE_OPEN = 0.3;

/** The slider is linear; loudness is not. Squaring puts half the slider near a quarter of the gain. */
export function gainForVolume(volume: number): number {
  const clamped = Math.min(1, Math.max(0, volume));
  return clamped * clamped;
}

export class Mixer {
  /** The last node of the chain; the owner connects it to the destination. */
  readonly output: GainNode;
  private readonly noise: AudioBuffer;
  private readonly sum: GainNode;
  private readonly volume: Fader;
  private readonly gate: Fader;
  private readonly roomFade: Fader;
  private readonly roomDuck: Fader;
  private readonly roomInput: GainNode;
  private roomBuilt = false;
  private readonly voices = new Set<Voice>();

  constructor(
    private readonly ctx: BaseAudioContext,
    volume: number,
    gateOpen: boolean,
  ) {
    this.noise = makeNoise(ctx);

    this.sum = ctx.createGain();
    this.sum.gain.value = 1 / RANGE;
    const ceiling = ctx.createWaveShaper();
    ceiling.curve = limiterCurve() as Float32Array<ArrayBuffer>;
    const volumeNode = ctx.createGain();
    this.volume = new Fader(volumeNode.gain, gainForVolume(volume));
    this.output = ctx.createGain();
    this.gate = new Fader(this.output.gain, gateOpen ? 1 : 0);
    this.sum.connect(ceiling);
    ceiling.connect(volumeNode);
    volumeNode.connect(this.output);

    // Two gains for the room, so the strike's silence and a game ending never fight over one.
    this.roomInput = ctx.createGain();
    this.roomFade = new Fader(this.roomInput.gain, 0);
    const duck = ctx.createGain();
    this.roomDuck = new Fader(duck.gain, 1);
    this.roomInput.connect(duck);
    duck.connect(this.sum);
  }

  get voiceCount(): number {
    return this.voices.size;
  }

  get gateTarget(): number {
    return this.gate.target;
  }

  setVolume(volume: number, now = this.ctx.currentTime): void {
    this.volume.fade(now, gainForVolume(volume), VOLUME_FADE);
  }

  setGate(open: boolean, now = this.ctx.currentTime): void {
    this.gate.fade(now, open ? 1 : 0, open ? GATE_OPEN : GATE_CLOSE);
  }

  /** The room tone on or off. Its sources are built once and then only faded. */
  setRoom(on: boolean, now = this.ctx.currentTime): void {
    if (on && !this.roomBuilt) {
      this.roomBuilt = true;
      buildRoomTone(this.ctx, this.noise, now).connect(this.roomInput);
    }
    if (this.roomFade.target === (on ? 1 : 0)) return;
    this.roomFade.fade(now, on ? 1 : 0, on ? ROOM_IN : ROOM_OUT);
  }

  /** Starts a cue with its first sample at `at`. */
  start(name: CueName, at: number, now = this.ctx.currentTime): void {
    this.sweep(now);
    const voice = buildCue(this.ctx, name, at, this.noise);
    if (name === "strike") {
      // The hit lands alone and leaves the room silent: what was sounding is cut, and the
      // room tone stays down for a second after the hit has died away.
      for (const other of this.voices) this.release(other, at);
      const quiet = at + CUES.strike.length + STRIKE_SILENCE;
      this.roomDuck.go(now, at, [
        [at + RELEASE, 0],
        [quiet, 0],
        [quiet + ROOM_BACK, 1],
      ]);
    }
    voice.out.connect(this.sum);
    this.voices.add(voice);
    voice.tail.onended = () => this.drop(voice);
  }

  /** Fades every voice out from `at` and stops it; one that had not begun never sounds. */
  releaseAll(at = this.ctx.currentTime): void {
    for (const voice of this.voices) this.release(voice, at);
  }

  private release(voice: Voice, at: number): void {
    if (voice.released !== null && voice.released <= at) return;
    voice.released = at;
    const gain = voice.out.gain;
    gain.cancelScheduledValues(at);
    gain.setValueAtTime(1, at);
    gain.linearRampToValueAtTime(0, at + RELEASE);
    const stop = at + RELEASE + 0.005;
    if (stop >= voice.end) return;
    voice.end = stop;
    for (const source of voice.sources) source.stop(stop);
  }

  private drop(voice: Voice): void {
    if (!this.voices.delete(voice)) return;
    voice.tail.onended = null;
    voice.out.disconnect();
  }

  /** `ended` is what normally frees a voice; this catches one whose event never came. */
  private sweep(now: number): void {
    for (const voice of this.voices) if (voice.end + 0.25 < now) this.drop(voice);
  }
}
