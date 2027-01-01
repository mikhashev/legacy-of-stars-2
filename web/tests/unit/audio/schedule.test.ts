/**
 * The scheduler's promises: cues of one moment do not coincide, a repeat is merged, nothing
 * is kept for later, and the number of voices is bounded however many are asked for.
 */
import { describe, expect, it } from "vitest";
import { CUES } from "../../../src/audio/cues";
import { CUE_NAMES, type CueName } from "../../../src/audio/names";
import { CueScheduler, LOOKAHEAD, MAX_VOICES, MAX_WAIT } from "../../../src/audio/schedule";

/** How many of the planned voices exist at `now`: begun or still to begin, and not yet over. */
const alive = (planned: Array<{ name: CueName; at: number }>, now: number): number =>
  planned.filter((cue) => cue.at + CUES[cue.name].length > now).length;

describe("the cue scheduler", () => {
  it("starts a single cue at once, a moment ahead of now", () => {
    const plan = new CueScheduler().plan(["transmit"], 10, 0);
    expect(plan).toEqual({ starts: [{ name: "transmit", at: 10 + LOOKAHEAD }], dropped: 0 });
  });

  it("plays the cues of one moment one after another, each after the lead of the one before", () => {
    const { starts } = new CueScheduler().plan(["handover", "arrival", "launch_light"], 0, 0);
    expect(starts.map((cue) => cue.name)).toEqual(["handover", "arrival", "launch_light"]);
    expect(starts[1]?.at).toBeCloseTo(LOOKAHEAD + CUES.handover.lead, 9);
    expect(starts[2]?.at).toBeCloseTo(LOOKAHEAD + CUES.handover.lead + CUES.arrival.lead, 9);
  });

  it("merges the same cue asked for several times in one moment", () => {
    const plan = new CueScheduler().plan(["arrival", "arrival", "arrival"], 0, 0);
    expect(plan.starts).toHaveLength(1);
    expect(plan.dropped).toBe(2);
  });

  it("lets a first reply stand for the ordinary replies that came with it", () => {
    const plan = new CueScheduler().plan(["handover", "arrival", "contact", "arrival"], 0, 0);
    expect(plan.starts.map((cue) => cue.name)).toEqual(["handover", "contact"]);
  });

  it("keeps the second after a strike free of the cues of the same moment", () => {
    const { starts } = new CueScheduler().plan(["strike", "arrival"], 0, 0);
    const strike = starts[0]?.at ?? NaN;
    expect((starts[1]?.at ?? NaN) - strike).toBeGreaterThanOrEqual(CUES.strike.length + 1);
  });

  it("does not repeat a cue that began, or is about to begin, less than its lead ago", () => {
    const scheduler = new CueScheduler();
    expect(scheduler.plan(["handover", "arrival"], 0, 0).starts).toHaveLength(2);
    // The arrival is still ahead (it waits for the handover's lead): a second request merges into it.
    expect(scheduler.plan(["arrival"], 0.2, 2).starts).toHaveLength(0);
    expect(scheduler.plan(["handover"], 0.5, 2).starts).toHaveLength(0);
    expect(scheduler.plan(["handover"], LOOKAHEAD + CUES.handover.lead, 2).starts).toHaveLength(1);
  });

  it("drops what would have to wait too long instead of keeping it for later", () => {
    const asked: CueName[] = ["handover", "contact", "launch_light", "strike", "transmit"];
    const { starts, dropped } = new CueScheduler().plan(asked, 0, 0);
    for (const cue of starts) expect(cue.at).toBeLessThanOrEqual(MAX_WAIT);
    expect(starts.map((cue) => cue.name)).not.toContain("transmit");
    expect(dropped).toBe(1);
  });

  it("admits nothing once MAX_VOICES exist, and only as many as there is room for", () => {
    expect(new CueScheduler().plan(["handover", "arrival"], 0, MAX_VOICES).starts).toHaveLength(0);
    expect(new CueScheduler().plan(["handover", "arrival", "launch_light"], 0, MAX_VOICES - 2).starts.map((cue) => cue.name)).toEqual(["handover", "arrival"]);
  });

  it("never has more than MAX_VOICES in existence, whatever is thrown at it", () => {
    const scheduler = new CueScheduler();
    const all: Array<{ name: CueName; at: number }> = [];
    let most = 0;
    // Every cue asked for every 50 ms for a minute: far beyond anything a game produces.
    for (let tick = 0; tick < 1200; tick += 1) {
      const now = tick * 0.05;
      all.push(...scheduler.plan(CUE_NAMES, now, alive(all, now)).starts);
      most = Math.max(most, alive(all, now));
    }
    expect(all.length).toBeGreaterThan(20);
    expect(most).toBeLessThanOrEqual(MAX_VOICES);
    expect(most, "the limit is what held it back").toBe(MAX_VOICES);
  });

  it("starts afresh after a reset", () => {
    const scheduler = new CueScheduler();
    scheduler.plan(["handover"], 0, 0);
    scheduler.reset();
    expect(scheduler.plan(["handover"], 0.1, 0).starts).toHaveLength(1);
  });
});
