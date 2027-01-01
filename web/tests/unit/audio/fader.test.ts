/** A fader moves only in straight lines and always from where it is (fader.ts). */
import { describe, expect, it } from "vitest";
import { FADE_LEAD, Fader, type ParamLike } from "../../../src/audio/fader";

function recorder(withHold: boolean): ParamLike & { calls: string[] } {
  const calls: string[] = [];
  const param: ParamLike & { calls: string[] } = {
    calls,
    value: -1,
    setValueAtTime: (value, time) => calls.push(`set ${value.toFixed(3)} @${time.toFixed(3)}`),
    linearRampToValueAtTime: (value, time) => calls.push(`ramp ${value.toFixed(3)} @${time.toFixed(3)}`),
    cancelScheduledValues: (time) => calls.push(`cancel @${time.toFixed(3)}`),
  };
  if (withHold) param.cancelAndHoldAtTime = (time) => calls.push(`hold @${time.toFixed(3)}`);
  return param;
}

describe("a fader", () => {
  it("sets its starting value on the parameter", () => {
    const param = recorder(false);
    const fader = new Fader(param, 0.25);
    expect(param.value).toBe(0.25);
    expect(fader.valueAt(100)).toBe(0.25);
    expect(fader.target).toBe(0.25);
  });

  it("anchors a fade at the present value and begins it a moment ahead", () => {
    const param = recorder(false);
    const fader = new Fader(param, 1);
    fader.fade(5, 0, 0.1);
    expect(param.calls).toEqual(["cancel @5.000", "set 1.000 @5.000", `set 1.000 @${(5 + FADE_LEAD).toFixed(3)}`, `ramp 0.000 @${(5.1 + FADE_LEAD).toFixed(3)}`]);
    expect(fader.valueAt(5 + FADE_LEAD + 0.05)).toBeCloseTo(0.5, 9);
    expect(fader.valueAt(9)).toBe(0);
    expect(fader.target).toBe(0);
  });

  it("turns round in mid-fade from the value it had reached, not from either end", () => {
    const param = recorder(true);
    const fader = new Fader(param, 1);
    fader.fade(0, 0, 1);
    param.calls.length = 0;
    const turn = FADE_LEAD + 0.25;
    fader.fade(turn, 1, 1);
    expect(param.calls[0]).toBe(`hold @${turn.toFixed(3)}`);
    expect(param.calls[1]).toBe(`set 0.750 @${turn.toFixed(3)}`);
    expect(fader.valueAt(turn)).toBeCloseTo(0.75, 9);
    expect(fader.valueAt(turn + FADE_LEAD + 0.5)).toBeCloseTo(0.875, 9);
  });

  it("runs a path of several lines after holding until its start", () => {
    const fader = new Fader(recorder(false), 1);
    fader.go(0, 2, [[2.1, 0], [4, 0], [5, 1]]);
    expect(fader.valueAt(1.9)).toBe(1);
    expect(fader.valueAt(2.05)).toBeCloseTo(0.5, 9);
    expect(fader.valueAt(3)).toBe(0);
    expect(fader.valueAt(4.5)).toBeCloseTo(0.5, 9);
    expect(fader.valueAt(6)).toBe(1);
  });
});
