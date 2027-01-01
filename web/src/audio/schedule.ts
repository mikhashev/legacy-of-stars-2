/**
 * Which of the cues asked for in one moment are played, and when.
 *
 * One handover can deliver several replies, a launch warning and a strike in the same tick.
 * Played as asked they would land on one sample and add up. So: the same cue is played once,
 * a first reply stands for the ordinary replies that came with it, the cues of one moment
 * follow each other instead of coinciding, and there is a limit on how many voices exist at
 * once. What does not fit is dropped, never kept for later: a sound that arrives late reports
 * something the screen showed long ago.
 *
 * Pure: times are context seconds, and the number of voices alive, handed in by the caller.
 */
import { CUES } from "./cues";
import type { CueName } from "./names";

/**
 * Cue voices that may exist at once: sounding, fading or waiting for their turn. Play as it
 * can happen stays under it (a handover that brings everything is four); it is the bound on
 * what a flood can build, and with it on the nodes alive at any moment.
 */
export const MAX_VOICES = 8;
/** A cue that would have to wait longer than this for its turn is dropped. */
export const MAX_WAIT = 4;
/** Cues start this far ahead, so the audio thread never receives a start time it has passed. */
export const LOOKAHEAD = 0.03;

export interface PlannedCue {
  name: CueName;
  /** Context time of the first sample. */
  at: number;
}

export interface Plan {
  starts: PlannedCue[];
  /** How many requests were merged into another or dropped. */
  dropped: number;
}

export class CueScheduler {
  /** The latest start given to each cue, which may still be ahead. */
  private readonly last = new Map<CueName, number>();

  /** `alive` is how many cue voices exist as this is called (Mixer.voiceCount). */
  plan(requested: readonly CueName[], now: number, alive: number): Plan {
    const names = [...new Set(requested)];
    // A first reply is a reply: the chord stands for it and for the others of that moment.
    const wanted = names.includes("contact") ? names.filter((name) => name !== "arrival") : names;

    const starts: PlannedCue[] = [];
    let cursor = now + LOOKAHEAD;
    for (const name of wanted) {
      const spec = CUES[name];
      const at = cursor;
      const previous = this.last.get(name);
      if (previous !== undefined && at < previous + spec.lead) continue;
      if (at - now > MAX_WAIT) continue;
      if (alive + starts.length >= MAX_VOICES) continue;
      starts.push({ name, at });
      this.last.set(name, at);
      cursor = at + spec.lead;
    }
    return { starts, dropped: requested.length - starts.length };
  }

  /** Forgets what was planned: the voices it stood for have been released. */
  reset(): void {
    this.last.clear();
  }
}
