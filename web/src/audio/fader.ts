/**
 * One gain that only ever moves in straight lines, and always from where it is.
 *
 * Every level change in the layer (volume, the focus gate, the room tone coming and going)
 * goes through here, because a gain that jumps is a click. The fader keeps its own copy of
 * what it scheduled: `AudioParam.value` does not report a running ramp in every browser, and
 * a new ramp has to start from the value the old one had reached.
 */

/** The part of AudioParam the fader uses; a test can stand in for it. */
export interface ParamLike {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  cancelScheduledValues(time: number): unknown;
  cancelAndHoldAtTime?(time: number): unknown;
}

export type FaderPoint = readonly [time: number, value: number];

/**
 * How far ahead of `now` a fade begins. The audio thread runs a little ahead of the time
 * the main thread reads, and a ramp that started in its past would open with a step.
 */
export const FADE_LEAD = 0.02;

export class Fader {
  private points: FaderPoint[];

  constructor(private readonly param: ParamLike, value: number) {
    param.value = value;
    this.points = [[0, value]];
  }

  /** The value at context time `time`, as scheduled. */
  valueAt(time: number): number {
    const points = this.points;
    let previous = points[0] as FaderPoint;
    if (time <= previous[0]) return previous[1];
    for (let i = 1; i < points.length; i += 1) {
      const next = points[i] as FaderPoint;
      if (time < next[0]) {
        const span = next[0] - previous[0];
        return span > 0 ? previous[1] + ((next[1] - previous[1]) * (time - previous[0])) / span : next[1];
      }
      previous = next;
    }
    return previous[1];
  }

  /** Where the fader will come to rest. */
  get target(): number {
    return (this.points[this.points.length - 1] as FaderPoint)[1];
  }

  /**
   * Drops whatever was scheduled after `now`, holds the present value until `start`, then
   * runs straight lines through `points` (absolute times, ascending, after `start`).
   */
  go(now: number, start: number, points: readonly FaderPoint[]): void {
    const from = this.valueAt(now);
    const param = this.param;
    // Where it exists, cancelAndHold cuts a running ramp at `now` instead of rewinding the
    // value to where that ramp began until the anchor below takes over.
    if (typeof param.cancelAndHoldAtTime === "function") param.cancelAndHoldAtTime(now);
    else param.cancelScheduledValues(now);
    param.setValueAtTime(from, now);
    const kept: FaderPoint[] = [[now, from]];
    if (start > now) {
      param.setValueAtTime(from, start);
      kept.push([start, from]);
    }
    for (const [time, value] of points) {
      param.linearRampToValueAtTime(value, time);
      kept.push([time, value]);
    }
    this.points = kept;
  }

  /** A single fade to `target` over `seconds`. */
  fade(now: number, target: number, seconds: number): void {
    this.go(now, now + FADE_LEAD, [[now + FADE_LEAD + seconds, target]]);
  }
}
