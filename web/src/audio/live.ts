/**
 * The layer that is actually heard: one AudioContext, opened by the player's first gesture.
 *
 * Three rules shape it.
 *
 * A browser lets sound start only after a gesture, and warns in the console about a context
 * made before one. So nothing is created until a gesture has happened, and a cue asked for
 * before that is dropped: played late it would report something long gone from the screen.
 * The room tone is a state, not an event, so it does begin with the first gesture.
 *
 * A window without focus is silent. The gate fades out, sounding cues are released, and only
 * then is the context suspended: a context suspended mid-sound resumes mid-sound.
 *
 * Cues of one tick are planned together (schedule.ts), which is why `cue` only collects and
 * a microtask plays: the bus delivers a handover's events one after another in one task.
 */
import { reportError } from "../debug";
import type { AudioLayer } from "./index";
import { level } from "./measure";
import { FADE_LEAD } from "./fader";
import { GATE_CLOSE, Mixer, RELEASE } from "./mixer";
import { CUE_NAMES, type CueName } from "./names";
import { CueScheduler } from "./schedule";

/** Events that can carry the activation a browser asks for before sound. */
const GESTURES = ["keydown", "mousedown", "pointerdown", "pointerup", "touchend"] as const;

/** Key presses that no browser takes for a gesture. */
const PASSIVE_KEYS: ReadonlySet<string> = new Set(["Escape", "Shift", "Control", "Alt", "AltGraph", "Meta", "CapsLock"]);

/** Why the output is held: the window is not in front, or the caller asked. */
type Hold = "focus" | "caller";

/**
 * How much context time passes between the output being held and the context being
 * suspended: the gate's fade and the release of every voice, whichever is longer, and a
 * margin for their sources to stop. A voice still alive at the suspension would be frozen
 * in it and finish when the window came back.
 */
const SLEEP_AFTER = FADE_LEAD + Math.max(GATE_CLOSE, RELEASE) + 0.05;

export interface LiveInfo {
  [key: string]: unknown;
  muted: false;
  /** `"none"` until the first gesture. */
  context: AudioContextState | "none";
  sampleRate: number | null;
  volume: number;
  held: Hold[];
  room: boolean;
  /** Cue voices alive in the graph right now. */
  voices: number;
  started: Record<CueName, number>;
  /** Requests not played: before the first gesture, while held, merged or over the limit. */
  dropped: number;
  /** Peak and RMS of the last 2048 output samples; null when not measured. */
  output: { peak: number; rms: number } | null;
}

export class LiveAudio implements AudioLayer {
  private ctx: AudioContext | null = null;
  private mixer: Mixer | null = null;
  private analyser: AnalyserNode | null = null;
  private probeBuffer: Float32Array<ArrayBuffer> | null = null;
  private volume: number;
  private room = false;
  private failed = false;
  private gestureSeen = false;
  private readonly holds = new Set<Hold>();
  private readonly scheduler = new CueScheduler();
  private batch: CueName[] = [];
  private sleepTimer: number | null = null;
  /** Context time from which the held context may be suspended. */
  private sleepAt = 0;
  private dropped = 0;
  private readonly started = Object.fromEntries(CUE_NAMES.map((name) => [name, 0])) as Record<CueName, number>;

  /**
   * @param Context the browser's AudioContext constructor
   * @param probe   keep an analyser on the output so a test can read the live level
   */
  constructor(
    private readonly Context: typeof AudioContext,
    volume: number,
    private readonly probe: boolean,
  ) {
    this.volume = volume;
  }

  /** Starts listening for the first gesture and for focus. Creates no audio object. */
  install(): void {
    for (const type of GESTURES) window.addEventListener(type, this.onGesture, { capture: true, passive: true });
    window.addEventListener("blur", () => this.hold("focus", true));
    window.addEventListener("focus", () => this.hold("focus", document.visibilityState === "hidden"));
    document.addEventListener("visibilitychange", () => {
      this.hold("focus", document.visibilityState === "hidden" || !document.hasFocus());
    });
    if (document.visibilityState === "hidden") this.holds.add("focus");
  }

  /* ------------------------------------------------------------ AudioLayer */

  cue(name: CueName): void {
    if (!this.canPlay()) {
      this.dropped += 1;
      return;
    }
    this.batch.push(name);
    if (this.batch.length === 1) queueMicrotask(this.flush);
  }

  setVolume(volume: number): void {
    if (!Number.isFinite(volume)) return;
    this.volume = Math.min(1, Math.max(0, volume));
    this.mixer?.setVolume(this.volume);
  }

  suspend(): void {
    this.hold("caller", true);
  }

  resume(): void {
    // A caller may be the first to know of a gesture (a button's own handler).
    this.open();
    this.hold("caller", false);
  }

  /* ------------------------------------------------------------ for the layer's own wiring */

  /** A game is on screen (the room tone plays) or not. Either way the old game's cues end. */
  setGame(on: boolean): void {
    this.room = on;
    this.mixer?.setRoom(on);
    this.silenceCues();
  }

  info(): LiveInfo {
    return {
      muted: false,
      context: this.ctx?.state ?? "none",
      sampleRate: this.ctx?.sampleRate ?? null,
      volume: this.volume,
      held: [...this.holds],
      room: this.room,
      voices: this.mixer?.voiceCount ?? 0,
      started: { ...this.started },
      dropped: this.dropped,
      output: this.measureOutput(),
    };
  }

  /* ------------------------------------------------------------ the first gesture */

  private readonly onGesture = (event: Event): void => {
    // Not every one of these events grants activation: the start of a touch does not, nor
    // Escape or a modifier key on its own. `gestureSeen` is the layer's own count of those
    // that do, for a browser that cannot be asked (`activated`).
    const passive = event.type === "pointerdown" || (event instanceof KeyboardEvent && PASSIVE_KEYS.has(event.key));
    if (!passive) this.gestureSeen = true;
    this.open();
  };

  /** Whether the browser would let a context made now start: its own word where it gives one. */
  private activated(): boolean {
    const activation = navigator.userActivation;
    return activation ? activation.hasBeenActive : this.gestureSeen;
  }

  private open(): void {
    if (this.ctx || this.failed || !this.activated()) return;
    for (const type of GESTURES) window.removeEventListener(type, this.onGesture, { capture: true });

    let ctx: AudioContext;
    try {
      ctx = new this.Context({ latencyHint: "interactive" });
    } catch (error) {
      // No output device, or the browser's limit on contexts: the game goes on in silence.
      this.failed = true;
      reportError(`audio: the AudioContext could not be created (${String(error)})`);
      return;
    }
    this.ctx = ctx;
    // The gate starts closed and `settle` opens it, so the first sample is silence.
    const mixer = new Mixer(ctx, this.volume, false);
    mixer.output.connect(ctx.destination);
    if (this.probe) {
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.probeBuffer = new Float32Array(this.analyser.fftSize);
      mixer.output.connect(this.analyser);
    }
    this.mixer = mixer;
    if (this.room) mixer.setRoom(true);
    this.settle();
  }

  /* ------------------------------------------------------------ focus */

  private hold(reason: Hold, on: boolean): void {
    if (on === this.holds.has(reason)) return;
    if (on) this.holds.add(reason);
    else this.holds.delete(reason);
    this.settle();
  }

  /** Brings the context and the gate in line with `holds`. */
  private settle(): void {
    const ctx = this.ctx;
    const mixer = this.mixer;
    if (!ctx || !mixer) return;

    if (this.holds.size > 0) {
      if (mixer.gateTarget !== 0) mixer.setGate(false);
      this.silenceCues();
      this.sleepAt = ctx.currentTime + SLEEP_AFTER;
      if (this.sleepTimer === null) this.sleepTimer = window.setTimeout(this.sleep, SLEEP_AFTER * 1000);
      return;
    }

    if (this.sleepTimer !== null) {
      window.clearTimeout(this.sleepTimer);
      this.sleepTimer = null;
    }
    const open = (): void => {
      if (this.holds.size === 0 && mixer.gateTarget !== 1) mixer.setGate(true);
    };
    if (ctx.state === "running") open();
    // A rejection means the context was closed under us; there is nothing to resume.
    else ctx.resume().then(open, () => {});
  }

  private readonly sleep = (): void => {
    this.sleepTimer = null;
    const ctx = this.ctx;
    const mixer = this.mixer;
    if (!ctx || !mixer || this.holds.size === 0 || ctx.state !== "running") return;
    if (ctx.currentTime < this.sleepAt) {
      // The fades have not been rendered to their end yet; suspending now would cut them.
      this.sleepTimer = window.setTimeout(this.sleep, 30);
      return;
    }
    ctx.suspend().catch(() => {});
  };

  /* ------------------------------------------------------------ cues */

  private canPlay(): boolean {
    return this.ctx !== null && this.ctx.state === "running" && this.holds.size === 0;
  }

  private readonly flush = (): void => {
    const asked = this.batch;
    this.batch = [];
    const ctx = this.ctx;
    const mixer = this.mixer;
    if (!ctx || !mixer || !this.canPlay()) {
      this.dropped += asked.length;
      return;
    }
    const plan = this.scheduler.plan(asked, ctx.currentTime, mixer.voiceCount);
    this.dropped += plan.dropped;
    for (const start of plan.starts) {
      mixer.start(start.name, start.at);
      this.started[start.name] += 1;
    }
  };

  /** Ends every cue, sounding or still to come, and forgets the plan they belonged to. */
  private silenceCues(): void {
    this.dropped += this.batch.length;
    this.batch = [];
    this.scheduler.reset();
    this.mixer?.releaseAll();
  }

  private measureOutput(): { peak: number; rms: number } | null {
    if (!this.analyser || !this.probeBuffer) return null;
    this.analyser.getFloatTimeDomainData(this.probeBuffer);
    const measured = level(this.probeBuffer);
    return { peak: measured.peak, rms: measured.rms };
  }
}
