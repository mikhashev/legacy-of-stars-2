/**
 * The Light Ribbon as data (`src/ui/ribbonModel.ts`): which dates a `ViewState` puts on the
 * axis, and that nothing but the view decides them.
 */
import { describe, expect, it } from "vitest";
import { KIND_PRIORITY, arrivalYear, ribbonModel, ribbonPosition, visibleCaptions, yearOfGeneration } from "../../../src/ui/ribbonModel";
import type { SentMessage, StarSystem, Threat, ViewState } from "../../../src/types";

function message(partial: Partial<SentMessage>): SentMessage {
  return { text: "", generation: 1, arrival_gen: 2, ...partial };
}

function star(name: string, distance: number, messages: SentMessage[]): StarSystem {
  return { name, distance, messages_sent: messages } as unknown as StarSystem;
}

function view(partial: Partial<ViewState>): ViewState {
  return {
    generation: 1,
    year: 1977,
    start_year: 1977,
    systems: [],
    threats: [],
    genesis: { unlocked: false, summary: "", worlds: [], targets: [] },
    wow: { decided: true, replied: false, outcome: null },
    ...partial,
  } as unknown as ViewState;
}

const WOW = "Wow! source (Chi Sagittarii)";
const WOW_UNDER_WAY = { decided: true, replied: true, outcome: null, source: WOW, arrival_year: 3777, expected_reply_year: 5577 };

describe("ribbonModel", () => {
  it("runs eight handovers ahead of the current year, one tick each", () => {
    const model = ribbonModel(view({ year: 2052, generation: 4 }));
    expect([model.from, model.to]).toEqual([2052, 2252]);
    expect(model.ticks).toEqual([2052, 2077, 2102, 2127, 2152, 2177, 2202, 2227, 2252]);
  });

  it("a message in flight gives three dates: it lands, a reply becomes possible, the all-clear", () => {
    // Pollux, 33.8 ly, sent in 2027: lands 2061, earliest reply 2095, all-clear 2402.
    const sent = message({ generation: 3, arrival_gen: 5, expected_reply_year: 2095, fate: "in_flight", all_clear_year: 2402 });
    const model = ribbonModel(view({ year: 2052, generation: 4, systems: [star("Pollux", 33.8, [sent])] }));
    expect(model.items).toEqual([
      { kind: "message", system: "Pollux", year: 2061, sentYear: 2027 },
      { kind: "reply-window", system: "Pollux", year: 2095, sentYear: 2027 },
    ]);
    expect(model.beyond).toEqual([{ kind: "all-clear", system: "Pollux", year: 2402, sentYear: 2027 }]);
    expect(model.windows).toEqual([]);
  });

  it("the landing year is the midpoint of two engine years, and falls back to the arrival generation", () => {
    const state = view({});
    expect(arrivalYear(state, message({ generation: 3, expected_reply_year: 2095 }))).toBe(2061);
    expect(arrivalYear(state, message({ generation: 3, arrival_gen: 5 }))).toBe(yearOfGeneration(state, 5));
    // An odd span rounds up: whole years, never early.
    expect(arrivalYear(state, message({ generation: 1, expected_reply_year: 1986 }))).toBe(1982);
  });

  it("a reply window that has opened is a bar until the all-clear, not a mark", () => {
    const sent = message({ generation: 3, expected_reply_year: 2095, fate: "unanswered", all_clear_year: 2402 });
    const model = ribbonModel(view({ year: 2227, generation: 11, systems: [star("Pollux", 33.8, [sent])] }));
    expect(model.windows).toEqual([{ system: "Pollux", openYear: 2095, untilYear: 2402 }]);
    expect(model.items.map((item) => item.kind)).toEqual(["all-clear"]);
  });

  it("an answered message keeps only its all-clear; a message to nobody leaves nothing", () => {
    const answered = message({ generation: 1, expected_reply_year: 1986, fate: "replied", all_clear_year: 2027 });
    const nobody = message({ generation: 1, expected_reply_year: 1986, fate: "nobody", all_clear_year: 2027 });
    const model = ribbonModel(view({ year: 2002, generation: 2, systems: [star("A", 4.4, [answered]), star("B", 4.4, [nobody])] }));
    expect(model.items).toEqual([{ kind: "all-clear", system: "A", year: 2027, sentYear: 1977 }]);
    expect(model.windows).toEqual([]);
  });

  it("the ribbon is the same whether or not a reply is coming: fate in flight is all it reads", () => {
    const a = message({ generation: 2, expected_reply_year: 2052, fate: "in_flight", all_clear_year: 2302 });
    const first = ribbonModel(view({ year: 2002, generation: 2, systems: [star("X", 25, [a])] }));
    const second = ribbonModel(view({ year: 2002, generation: 2, systems: [star("X", 25, [{ ...a }])] }));
    expect(second).toEqual(first);
  });

  it("a threat is a fleet at its arrival year; its launch light sits at now while it is news", () => {
    const threat = { source: "Luyten 726-8", arrival_year: 2302, launch_year: 2211, launch_seen_year: 2220 } as unknown as Threat;
    const fresh = ribbonModel(view({ year: 2227, generation: 11, threats: [threat] }));
    expect(fresh.items).toEqual([
      { kind: "launch-light", system: "Luyten 726-8", year: 2227, sentYear: 2211 },
      { kind: "fleet", system: "Luyten 726-8", year: 2302 },
    ]);
    const later = ribbonModel(view({ year: 2252, generation: 12, threats: [threat] }));
    expect(later.items.map((item) => item.kind)).toEqual(["fleet"]);
  });

  it("no all-clear beside a fleet already listed from the same star: the fleet's own date says more", () => {
    const sent = message({ generation: 9, expected_reply_year: 2195, fate: "unanswered", all_clear_year: 2302 });
    const threat = { source: "Luyten 726-8", arrival_year: 2352 } as unknown as Threat;
    const systems = [star("Luyten 726-8", 8.7, [sent]), star("Pollux", 33.8, [message({ generation: 3, expected_reply_year: 2095, fate: "unanswered", all_clear_year: 2402 })])];
    const model = ribbonModel(view({ year: 2227, generation: 11, systems, threats: [threat] }));
    expect(model.items.filter((item) => item.kind === "all-clear").map((item) => item.system)).toEqual(["Pollux"]);
    // Its reply window stays open to the end of the axis: there is no date to close it on.
    expect(model.windows.find((open) => open.system === "Luyten 726-8")?.untilYear).toBe(model.to);
  });

  it("a fleet due past the last tick is held at the end of the axis, never left off it", () => {
    const threat = { source: "Vega", arrival_year: 2500 } as unknown as Threat;
    const model = ribbonModel(view({ year: 2227, generation: 11, threats: [threat] }));
    expect(model.items).toEqual([{ kind: "fleet", system: "Vega", year: 2500, beyond: true }]);
    expect(model.beyond).toEqual([]);
  });

  it("a threat without the new date fields is still a fleet on the ribbon", () => {
    const threat = { source: "Proxima Centauri", arrival_year: 2077 } as unknown as Threat;
    const model = ribbonModel(view({ year: 2052, generation: 4, threats: [threat] }));
    expect(model.items).toEqual([{ kind: "fleet", system: "Proxima Centauri", year: 2077 }]);
  });

  it("an ark in transit and the 1977 reply are on it; what lies past the edge is counted", () => {
    const model = ribbonModel(
      view({
        year: 2027,
        generation: 3,
        genesis: {
          unlocked: true,
          summary: "",
          targets: [],
          worlds: [
            { system_name: "Tau Ceti", seed_gen: 3, arrival_gen: 8, evolution_stage: 0, is_hostile: false, is_destroyed: false, resolved: false, outcome: null },
          ],
        },
        wow: WOW_UNDER_WAY,
      }),
    );
    expect(model.items).toEqual([{ kind: "ark", system: "Tau Ceti", year: 2152 }]);
    expect(model.beyond).toEqual([{ kind: "wow", system: "Wow! source (Chi Sagittarii)", year: 3777 }]);
  });

  it("the 1977 reply is awaited in any game: first its landing, then the earliest answer, then nothing", () => {
    expect(ribbonModel(view({ wow: WOW_UNDER_WAY })).beyond).toEqual([{ kind: "wow", system: WOW, year: 3777 }]);
    const landed = ribbonModel(view({ year: 3777, generation: 73, wow: WOW_UNDER_WAY }));
    expect([...landed.items, ...landed.beyond]).toEqual([{ kind: "reply-window", system: WOW, year: 5577, sentYear: 1977 }]);
    const known = ribbonModel(view({ year: 5577, generation: 145, wow: { ...WOW_UNDER_WAY, outcome: "silence", source: null, arrival_year: null, expected_reply_year: null } }));
    expect([...known.items, ...known.beyond]).toEqual([]);
  });

  it("places a year along the axis and clamps what is outside it", () => {
    const model = { from: 2000, to: 2200 };
    expect(ribbonPosition(model, 2000)).toBe(0);
    expect(ribbonPosition(model, 2050)).toBe(0.25);
    expect(ribbonPosition(model, 2300)).toBe(1);
    expect(ribbonPosition(model, 1900)).toBe(0);
  });
});

describe("visibleCaptions", () => {
  it("of two captions that would overlap, the more urgent one is drawn", () => {
    const boxes = [
      { left: 0, width: 200, priority: KIND_PRIORITY["launch-light"] },
      { left: 80, width: 200, priority: KIND_PRIORITY.message },
      { left: 500, width: 200, priority: KIND_PRIORITY.fleet },
    ];
    expect(visibleCaptions(boxes, 18)).toEqual([false, true, true]);
  });

  it("captions with clear space between them are all drawn", () => {
    const boxes = [
      { left: 0, width: 100, priority: 1 },
      { left: 120, width: 100, priority: 1 },
    ];
    expect(visibleCaptions(boxes, 18)).toEqual([true, true]);
    expect(visibleCaptions(boxes, 30)).toEqual([true, false]);
  });
});
