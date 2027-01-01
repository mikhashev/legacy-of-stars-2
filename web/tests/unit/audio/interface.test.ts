/**
 * The sound layer's interface (DEMO_PLAN 8.6): four calls whose signatures are fixed, silent
 * until a layer is installed.
 */
import { describe, expect, it } from "vitest";
import { CUE_NAMES, cue, resume, setAudio, setVolume, suspend } from "../../../src/audio/index";

describe("the sound interface", () => {
  it("is silent, and harmless, with no layer installed", () => {
    expect(() => {
      for (const name of CUE_NAMES) cue(name);
      setVolume(0.5);
      suspend();
      resume();
    }).not.toThrow();
  });

  it("passes every call through to the layer that is installed", () => {
    const calls: string[] = [];
    setAudio({
      cue: (name) => calls.push(`cue:${name}`),
      setVolume: (volume) => calls.push(`volume:${volume}`),
      suspend: () => calls.push("suspend"),
      resume: () => calls.push("resume"),
    });
    cue("transmit");
    setVolume(0.25);
    suspend();
    resume();
    setAudio(null);
    cue("strike");
    expect(calls).toEqual(["cue:transmit", "volume:0.25", "suspend", "resume"]);
  });

  it("names the six cues of the demo", () => {
    expect(CUE_NAMES).toEqual(["transmit", "handover", "arrival", "contact", "launch_light", "strike"]);
  });
});
