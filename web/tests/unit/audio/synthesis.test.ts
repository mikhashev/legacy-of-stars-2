/**
 * The arithmetic under the sound that needs no browser: the ceiling's curve, the envelopes,
 * the stated figures of each cue, the volume taper and the measuring itself.
 */
import { describe, expect, it } from "vitest";
import { CUES, STRIKE_SILENCE, close, envelope, fall, rise } from "../../../src/audio/cues";
import { CEILING, KNEE, RANGE, limiterCurve, softClip } from "../../../src/audio/limiter";
import { AUDIBLE, decibels, level, measure } from "../../../src/audio/measure";
import { gainForVolume } from "../../../src/audio/mixer";
import { CUE_NAMES } from "../../../src/audio/names";

describe("the ceiling", () => {
  it("leaves everything below the knee exactly as it was", () => {
    for (const x of [0, 0.001, -0.25, 0.4999, KNEE, -KNEE]) expect(softClip(x)).toBe(x);
  });

  it("never returns more than the ceiling, which is under -1 dBFS", () => {
    expect(decibels(CEILING)).toBeLessThan(-1);
    for (let x = -10; x <= 10; x += 0.01) expect(Math.abs(softClip(x))).toBeLessThanOrEqual(CEILING);
  });

  it("rises all the way and is the same shape for both signs", () => {
    for (let x = 0; x < 3; x += 0.01) {
      expect(softClip(x + 0.01)).toBeGreaterThanOrEqual(softClip(x));
      expect(softClip(-x)).toBeCloseTo(-softClip(x), 12);
    }
  });

  it("has a point exactly on silence, and covers sums up to RANGE", () => {
    const curve = limiterCurve();
    expect(curve.length % 2).toBe(1);
    expect(curve[(curve.length - 1) / 2]).toBe(0);
    expect(curve[curve.length - 1]).toBeCloseTo(softClip(RANGE), 6);
    expect(curve[0]).toBeCloseTo(softClip(-RANGE), 6);
  });
});

describe("envelopes", () => {
  it("open from zero and close to zero, whatever the shape", () => {
    for (const shape of [() => 1, (t: number) => rise(t, 0.01), (t: number) => close(t, 1, 0.2)]) {
      const values = envelope(1, 0.5, shape);
      expect(values[0]).toBe(0);
      expect(values[values.length - 1]).toBe(0);
    }
  });

  it("stay between zero and the stated peak", () => {
    const values = envelope(1.5, 0.24, (t) => rise(t, 0.012) * fall(t, 0.012, 0.32) * close(t, 1.5, 0.25));
    for (const value of values) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(0.24);
    }
  });

  it("are sampled finely enough for a 4 ms attack", () => {
    const values = envelope(0.45, 1, (t) => rise(t, 0.004));
    const within = [...values].filter((value) => value > 0 && value < 1).length;
    expect(within).toBeGreaterThanOrEqual(6);
  });
});

describe("the stated figures of each cue", () => {
  it.each(CUE_NAMES)("%s: an audible range inside its length, and a lead", (name) => {
    const spec = CUES[name];
    expect(spec.audible[0]).toBeGreaterThan(0);
    expect(spec.audible[0]).toBeLessThan(spec.audible[1]);
    expect(spec.audible[1]).toBeLessThanOrEqual(spec.length);
    expect(spec.lead).toBeGreaterThan(0);
  });

  it("the strike's lead covers its hit and the silence after it", () => {
    expect(CUES.strike.lead).toBeGreaterThanOrEqual(CUES.strike.length + STRIKE_SILENCE);
    expect(STRIKE_SILENCE).toBe(1);
  });
});

describe("the volume control", () => {
  it("is silent at 0, full at 1, clamped outside, and quieter than linear in between", () => {
    expect(gainForVolume(0)).toBe(0);
    expect(gainForVolume(1)).toBe(1);
    expect(gainForVolume(-3)).toBe(0);
    expect(gainForVolume(7)).toBe(1);
    expect(gainForVolume(0.5)).toBe(0.25);
  });
});

describe("measuring", () => {
  const RATE = 48000;
  const tone = (hz: number, amplitude: number, seconds: number, silence = 0.1): Float32Array => {
    const samples = new Float32Array(Math.round((seconds + 2 * silence) * RATE));
    const from = Math.round(silence * RATE);
    for (let i = 0; i < Math.round(seconds * RATE); i += 1) samples[from + i] = amplitude * Math.sin((2 * Math.PI * hz * i) / RATE);
    return samples;
  };

  it("finds the peak, the RMS, the audible stretch and the pitch of a plain tone", () => {
    const report = measure(tone(1000, 0.5, 1), RATE);
    expect(report.peak).toBeCloseTo(0.5, 3);
    expect(report.peakDb).toBeCloseTo(-6.02, 1);
    expect(report.rmsDb).toBeCloseTo(-9.03, 1);
    expect(report.duration).toBeCloseTo(1, 2);
    expect(report.start).toBeCloseTo(0.1, 3);
    expect(Math.abs(report.dominantHz - 1000)).toBeLessThan(6);
    expect(report.dominantShare).toBeGreaterThan(0.99);
    expect(Math.abs(report.dc)).toBeLessThan(1e-4);
    // 1 kHz is a band edge; a tone well inside a band has all its energy there.
    expect(measure(tone(2000, 0.5, 1), RATE).bands.from1kto4k).toBeGreaterThan(0.99);
    expect(measure(tone(80, 0.5, 1), RATE).bands.below200).toBeGreaterThan(0.99);
  });

  it("sees a click as a step no smooth sound of that pitch could make", () => {
    const smooth = tone(100, 0.4, 0.5);
    const clicked = Float32Array.from(smooth);
    // The tone cut off in mid-swing: what stopping a source outside silence does.
    clicked.fill(0, Math.round(0.3525 * RATE));
    expect(measure(smooth, RATE).maxStep).toBeLessThan(0.006);
    expect(measure(clicked, RATE).maxStep).toBeGreaterThan(0.3);
    expect(measure(clicked, RATE).closeStep).toBeGreaterThan(0.3);
  });

  it("reports silence as silence", () => {
    const report = measure(new Float32Array(RATE), RATE);
    expect(report.peak).toBe(0);
    expect(report.rms).toBe(0);
    expect(report.rmsDb).toBe(-Infinity);
    expect(report.duration).toBe(0);
    expect(level(new Float32Array(8)).maxStep).toBe(0);
    expect(decibels(AUDIBLE)).toBeCloseTo(-60, 9);
  });
});
