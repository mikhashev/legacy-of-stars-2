/**
 * Unit tests for `src/scene/timeline.ts` (run with `npm run unit`).
 *
 * These are the numbers every W4 animation is drawn from, so they are checked against the
 * game's own physics rather than against the implementation: 25 light-years per generation at
 * light speed, and the fraction of c each attack type is labelled with in
 * `docs/reference/web_contract.md` ("fusion strike fleet (0.12c)").
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  LY_PER_GENERATION,
  arkProgress,
  captionSpeedC,
  easeInOut,
  fleetDistanceLy,
  frontOpacity,
  leakageRadiusLy,
  messageFade,
  messageProgress,
  messageRadiusLy,
  replyFade,
  replyProgress,
  replyLaunchGen,
  receiptYear,
  replyRadiusLy,
  travelGenerations,
  yearOfGeneration,
} from "../../../src/scene/timeline";

/** Proxima Centauri, the nearest catalogue star: a message gets there in a fifth of a turn. */
const PROXIMA_LY = 4.24;
/** Vega: 25 LY, i.e. exactly one generation of light travel. */
const VEGA_LY = 25;

describe("scene-time basics", () => {
  it("moves light 25 light-years per generation", () => {
    expect(LY_PER_GENERATION).toBe(25);
    expect(travelGenerations(VEGA_LY)).toBeCloseTo(1, 12);
    expect(travelGenerations(PROXIMA_LY)).toBeCloseTo(0.1696, 4);
  });

  it("eases in and out between the two generations it connects", () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(0.5)).toBeCloseTo(0.5, 12);
    // Clamped, and monotonic in between.
    expect(easeInOut(-3)).toBe(0);
    expect(easeInOut(7)).toBe(1);
    let previous = 0;
    for (let i = 1; i <= 20; i += 1) {
      const value = easeInOut(i / 20);
      expect(value).toBeGreaterThan(previous);
      previous = value;
    }
    // Slow at the ends, fast in the middle.
    expect(easeInOut(0.1)).toBeLessThan(0.1);
    expect(easeInOut(0.9)).toBeGreaterThan(0.9);
  });
});

describe("message light spheres", () => {
  it("has no sphere before the transmission leaves", () => {
    expect(messageRadiusLy(5, VEGA_LY, 4.9)).toBe(0);
    expect(messageRadiusLy(5, VEGA_LY, 5)).toBe(0);
    expect(messageFade(5, VEGA_LY, 4.5)).toBe(0);
  });

  it("expands at 25 LY per generation and stops at the target", () => {
    expect(messageRadiusLy(5, VEGA_LY, 5.5)).toBeCloseTo(12.5, 12);
    expect(messageRadiusLy(5, VEGA_LY, 6)).toBeCloseTo(25, 12);
    // Past the star the light has already arrived: the drawn sphere stops growing.
    expect(messageRadiusLy(5, VEGA_LY, 9)).toBeCloseTo(25, 12);
  });

  it("reaches Proxima Centauri a fifth of the way through one generation", () => {
    expect(messageRadiusLy(1, PROXIMA_LY, 1.1)).toBeCloseTo(2.5, 12);
    expect(messageRadiusLy(1, PROXIMA_LY, 1.17)).toBeCloseTo(PROXIMA_LY, 6);
    expect(messageRadiusLy(1, PROXIMA_LY, 2)).toBeCloseTo(PROXIMA_LY, 12);
  });

  it("dims as it grows and is gone shortly after it lands", () => {
    const early = messageFade(5, VEGA_LY, 5.1);
    const late = messageFade(5, VEGA_LY, 5.9);
    expect(early).toBeGreaterThan(late);
    expect(early).toBeLessThanOrEqual(1);
    // At the moment of arrival it still has something left, and 0.35 generations later none.
    expect(messageFade(5, VEGA_LY, 6)).toBeCloseTo(0.55, 6);
    expect(messageFade(5, VEGA_LY, 6.35)).toBeCloseTo(0, 6);
    expect(messageFade(5, VEGA_LY, 7)).toBe(0);
  });
});

describe("reply spheres", () => {
  it("starts at the star `distance / 25` generations before it lands on Earth", () => {
    // A reply landing in generation 10 from 25 LY away left the star in generation 9.
    expect(replyLaunchGen(10, VEGA_LY)).toBeCloseTo(9, 12);
    expect(replyLaunchGen(10, PROXIMA_LY)).toBeCloseTo(10 - 0.1696, 4);
    // 51 LY, the catalogue's edge: just over two generations of flight.
    expect(replyLaunchGen(20, 51)).toBeCloseTo(20 - 2.04, 6);
  });

  it("is nothing before the launch, and exactly the distance on arrival", () => {
    expect(replyRadiusLy(10, VEGA_LY, 8.5)).toBe(0);
    expect(replyRadiusLy(10, VEGA_LY, 9)).toBe(0);
    expect(replyRadiusLy(10, VEGA_LY, 9.5)).toBeCloseTo(12.5, 12);
    expect(replyRadiusLy(10, VEGA_LY, 10)).toBeCloseTo(VEGA_LY, 12);
    expect(replyRadiusLy(10, VEGA_LY, 11)).toBeCloseTo(VEGA_LY, 12);
  });

  it("fades on the same curve as an outgoing sphere", () => {
    expect(replyFade(10, VEGA_LY, 8.9)).toBe(0);
    expect(replyFade(10, VEGA_LY, 10)).toBeCloseTo(0.55, 6);
    expect(replyFade(10, VEGA_LY, 10.35)).toBeCloseTo(0, 6);
  });
});

describe("fleets", () => {
  it("is drawn exactly where the engine says it must be when the map is at rest", () => {
    // `inferred_distance_ly` is the engine's; at rest nothing is applied to it.
    expect(fleetDistanceLy(null, 16.9, 9, 9, 9)).toBe(16.9);
    expect(fleetDistanceLy(19.9, 16.9, 8, 9, 9)).toBe(16.9);
    expect(fleetDistanceLy(19.9, 16.9, 8, 9, 12)).toBe(16.9);
  });

  it("moves between the two positions the engine gave while scene time glides", () => {
    expect(fleetDistanceLy(19.9, 16.9, 8, 9, 8)).toBe(19.9);
    expect(fleetDistanceLy(19.9, 16.9, 8, 9, 8.5)).toBeCloseTo(18.4, 12);
    // A fleet first seen in this state has no earlier position to come from.
    expect(fleetDistanceLy(null, 16.9, 8, 9, 8.5)).toBe(16.9);
  });

  it("prints a speed only for an attack type it has one for", () => {
    expect(captionSpeedC("fleet")).toBe(0.1);
    expect(captionSpeedC("laser_sail_probe")).toBe(0.175);
    expect(captionSpeedC("fusion_strike")).toBe(0.12);
    expect(captionSpeedC("wow_fleet")).toBe(0.1);
    expect(captionSpeedC("something_new")).toBeNull();
    expect(captionSpeedC(null)).toBeNull();
  });
});

describe("light fronts", () => {
  it("is whole while a transmission of its generation is on its way, and gone when the last has landed", () => {
    // Sent in generation 5; the engine has the last of them arrive in generation 7.
    expect(frontOpacity(5, 7, 5)).toBe(0);
    expect(frontOpacity(5, 7, 5.01)).toBe(1);
    expect(frontOpacity(5, 7, 6)).toBe(1);
    expect(frontOpacity(5, 7, 6.825)).toBeCloseTo(0.5, 6);
    expect(frontOpacity(5, 7, 7)).toBe(0);
    expect(frontOpacity(5, 7, 9)).toBe(0);
  });
});

/**
 * The Lean table (`spec/time_table.csv`, printed by `spec/TimeSpec.lean`): for a distance in
 * hundredths of a light-year, `one_way` is the number of generations the engine gives our
 * signal to arrive. The front the map draws must agree with it at both ends of the glide.
 */
describe("the front against the proved table", () => {
  const rows = readFileSync(resolve(import.meta.dirname, "../../../../spec/time_table.csv"), "utf8")
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split(","))
    .map((cells) => ({ ly: Number(cells[0]) / 100, oneWay: Number(cells[2]) }));

  it("reads the table", () => {
    expect(rows.length).toBeGreaterThan(10);
    for (const row of rows) {
      expect(Number.isFinite(row.ly)).toBe(true);
      expect(Number.isInteger(row.oneWay)).toBe(true);
    }
  });

  it("is 25 light-years out for every whole generation elapsed, capped at the star", () => {
    const sent = 7;
    for (const row of rows) {
      for (let elapsed = 0; elapsed <= row.oneWay + 1; elapsed += 1) {
        expect(messageRadiusLy(sent, row.ly, sent + elapsed)).toBeCloseTo(Math.min(row.ly, LY_PER_GENERATION * elapsed), 9);
      }
    }
  });

  it("has reached the star by the generation the table gives, and not a generation sooner", () => {
    const sent = 3;
    for (const row of rows) {
      expect(messageRadiusLy(sent, row.ly, sent + row.oneWay)).toBeCloseTo(row.ly, 9);
      expect(messageProgress(sent, row.ly, sent + row.oneWay)).toBe(1);
      if (row.oneWay > 1) {
        expect(messageRadiusLy(sent, row.ly, sent + row.oneWay - 1)).toBeLessThan(row.ly);
        expect(messageProgress(sent, row.ly, sent + row.oneWay - 1)).toBeLessThan(1);
      }
    }
  });
});

describe("years", () => {
  it("converts a generation to the year it begins in by the contract's formula", () => {
    // Generation 14 is 2302 when generation 1 is 1977.
    expect(yearOfGeneration(2302, 14, 13)).toBe(2277);
    expect(yearOfGeneration(2302, 14, 1)).toBe(1977);
    expect(yearOfGeneration(1977, 1, 1)).toBe(1977);
  });

  it("recovers the engine's receipt year from the reply year it publishes", () => {
    // Sent 2277 to a star the engine counts 41 years away: a reply is expected in 2359.
    expect(receiptYear(2277, 2359)).toBe(2318);
    expect(receiptYear(1977, 1985)).toBe(1981);
  });
});

describe("Genesis arks", () => {
  it("interpolates between the engine's seed and arrival generations", () => {
    expect(arkProgress(4, 12, 4)).toBe(0);
    expect(arkProgress(4, 12, 8)).toBeCloseTo(0.5, 12);
    expect(arkProgress(4, 12, 12)).toBe(1);
    expect(arkProgress(4, 12, 30)).toBe(1);
    expect(arkProgress(4, 12, 1)).toBe(0);
  });
});

describe("the leakage front", () => {
  it("is the engine's broadcast radius at the generation it describes", () => {
    expect(leakageRadiusLy(100, 4, 4)).toBeCloseTo(100, 12);
  });

  it("lags 25 LY per generation of scene time behind it", () => {
    expect(leakageRadiusLy(100, 4, 3.5)).toBeCloseTo(87.5, 12);
    expect(leakageRadiusLy(100, 4, 3)).toBeCloseTo(75, 12);
    // Never negative: the front did not exist before the programme started transmitting.
    expect(leakageRadiusLy(25, 1, -5)).toBe(0);
  });
});

describe("message and reply pulses", () => {
  it("does not leave Earth before the generation it was sent in", () => {
    expect(messageProgress(3, PROXIMA_LY, 2)).toBe(0);
    expect(messageProgress(3, PROXIMA_LY, 3)).toBe(0);
  });

  it("covers 25 light-years of the trip per generation", () => {
    // Vega is exactly one generation of light travel away.
    expect(messageProgress(1, VEGA_LY, 1.5)).toBeCloseTo(0.5, 12);
    expect(messageProgress(1, VEGA_LY, 2)).toBe(1);
    // Proxima at 4.24 LY is reached a sixth of the way through the generation.
    expect(messageProgress(1, PROXIMA_LY, 1 + 4.24 / 25)).toBeCloseTo(1, 12);
    expect(messageProgress(1, PROXIMA_LY, 1.05)).toBeCloseTo((25 * 0.05) / 4.24, 12);
  });

  it("stops at the star and stays there", () => {
    expect(messageProgress(1, PROXIMA_LY, 4)).toBe(1);
    expect(messageProgress(1, VEGA_LY, 99)).toBe(1);
  });

  it("agrees with the expanding sphere it belongs to", () => {
    for (const t of [1.1, 1.4, 1.9, 2.3]) {
      expect(messageProgress(1, VEGA_LY, t)).toBeCloseTo(messageRadiusLy(1, VEGA_LY, t) / VEGA_LY, 12);
    }
  });

  it("walks a reply back from the arrival generation the engine states", () => {
    // A reply landing in generation 5 from 25 LY away left the star in generation 4.
    expect(replyProgress(5, VEGA_LY, 4)).toBe(0);
    expect(replyProgress(5, VEGA_LY, 3)).toBe(0);
    expect(replyProgress(5, VEGA_LY, 4.5)).toBeCloseTo(0.5, 12);
    expect(replyProgress(5, VEGA_LY, 5)).toBe(1);
    expect(replyProgress(5, VEGA_LY, 6)).toBe(1);
  });

  it("treats a zero distance as arrived the moment it is sent", () => {
    expect(messageProgress(2, 0, 1)).toBe(0);
    expect(messageProgress(2, 0, 2)).toBe(1);
  });
});
