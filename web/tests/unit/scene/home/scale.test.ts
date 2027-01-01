/**
 * Unit tests for the Home view's arithmetic and data (run with `npm run unit`): orbit radii
 * are logarithmic in the semi-major axis, light times are 499.0048 s per astronomical unit, and
 * every body drawn says where its distance was read.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { AU_MILLION_KM, HOME_BODIES, drawableBodies } from "../../../../src/scene/home/bodies";
import {
  type Duration,
  INNER_AU,
  LIGHT_SECONDS_PER_AU,
  OUTER_AU,
  duration,
  lightSeconds,
  orbitRadius,
} from "../../../../src/scene/home/scale";

/** The seconds a `Duration` stands for, to compare a label with the number it was made from. */
function durationSeconds(value: Duration): number {
  if (value.unit === "seconds") return value.seconds;
  if (value.unit === "minutes") return value.minutes * 60 + value.seconds;
  return value.hours * 3600 + value.minutes * 60;
}

describe("the bodies", () => {
  it("each carry the page their distance was read from, and only those are drawn", () => {
    expect(HOME_BODIES.length).toBeGreaterThanOrEqual(9);
    for (const body of HOME_BODIES) expect(body.source, body.id).toMatch(/^https:\/\//);
    expect(drawableBodies()).toEqual([...HOME_BODIES]);
    const unsourced = { ...HOME_BODIES[0]!, id: "nowhere", source: "" };
    expect(drawableBodies([...HOME_BODIES, unsourced]).some((body) => body.id === "nowhere")).toBe(false);
  });

  it("have a semi-major axis that is the source's distance in astronomical units", () => {
    for (const body of HOME_BODIES) {
      expect(body.semiMajorAxisAu, body.id).toBeCloseTo(body.sunDistanceMillionKm / AU_MILLION_KM, 12);
    }
    const earth = HOME_BODIES.find((body) => body.id === "earth")!;
    // The source prints 149.6 million km: one astronomical unit to the digits it gives.
    expect(earth.semiMajorAxisAu).toBeCloseTo(1, 4);
    const ids = HOME_BODIES.map((body) => body.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (let i = 1; i < HOME_BODIES.length; i += 1) {
      expect(HOME_BODIES[i]!.semiMajorAxisAu).toBeGreaterThan(HOME_BODIES[i - 1]!.semiMajorAxisAu);
    }
  });
});

describe("orbit radii", () => {
  it("are proportional to the logarithm of the semi-major axis", () => {
    const k = 1 / Math.log(OUTER_AU / INNER_AU);
    for (const a of HOME_BODIES) {
      for (const b of HOME_BODIES) {
        // The difference of two radii is the same multiple of the difference of the logarithms.
        expect(orbitRadius(a.semiMajorAxisAu) - orbitRadius(b.semiMajorAxisAu)).toBeCloseTo(
          k * (Math.log(a.semiMajorAxisAu) - Math.log(b.semiMajorAxisAu)),
          12,
        );
      }
    }
  });

  it("keep every body inside the drawing, in order", () => {
    expect(orbitRadius(INNER_AU)).toBe(0);
    expect(orbitRadius(OUTER_AU)).toBeCloseTo(1, 12);
    let previous = 0;
    for (const body of HOME_BODIES) {
      const r = orbitRadius(body.semiMajorAxisAu);
      expect(r).toBeGreaterThan(previous);
      expect(r).toBeLessThan(1);
      previous = r;
    }
  });
});

describe("light times", () => {
  it("are 499.0048 seconds for every astronomical unit", () => {
    expect(lightSeconds(1)).toBe(LIGHT_SECONDS_PER_AU);
    for (const body of HOME_BODIES) expect(lightSeconds(body.semiMajorAxisAu)).toBe(LIGHT_SECONDS_PER_AU * body.semiMajorAxisAu);
    expect(LIGHT_SECONDS_PER_AU).toBeCloseTo(499.0048, 4);
  });

  it("match the table the Lean specification prints, to the millisecond it rounds up to", () => {
    const rows = readFileSync(resolve(import.meta.dirname, "../../../../../spec/signal_table.csv"), "utf8")
      .split(/\r?\n/)
      .filter((line) => line.startsWith("light_ms,"))
      .map((line) => line.split(",").map(Number) as [number, number, number]);
    expect(rows.length).toBe(800);
    for (const [, millionKm, ms] of rows) {
      const shown = lightSeconds(millionKm / AU_MILLION_KM) * 1000;
      expect(shown, `${millionKm} million km`).toBeLessThanOrEqual(ms + 1e-6);
      expect(shown, `${millionKm} million km`).toBeGreaterThan(ms - 1 - 1e-6);
    }
  });

  it("are shown within the rounding of the smaller unit shown", () => {
    for (const body of HOME_BODIES) {
      const exact = lightSeconds(body.semiMajorAxisAu);
      const shown = duration(exact);
      const tolerance = shown.unit === "hours" ? 30 : 0.5;
      expect(Math.abs(durationSeconds(shown) - exact), `${body.id}: ${JSON.stringify(shown)}`).toBeLessThanOrEqual(tolerance);
    }
    expect(duration(499.005)).toEqual({ unit: "minutes", minutes: 8, seconds: 19 });
    expect(duration(59.4)).toEqual({ unit: "seconds", seconds: 59 });
    expect(duration(59.6)).toEqual({ unit: "minutes", minutes: 1, seconds: 0 });
    expect(duration(3599.6)).toEqual({ unit: "hours", hours: 1, minutes: 0 });
    expect(duration(4 * 3600 + 10 * 60 + 40)).toEqual({ unit: "hours", hours: 4, minutes: 11 });
  });

  it("give the source's range from Earth, which real orbits widen past that of two circles", () => {
    for (const body of HOME_BODIES) {
      if (body.id === "earth") {
        expect(body.earthRangeAu).toBeNull();
        continue;
      }
      const { nearest, farthest } = body.earthRangeAu!;
      // Within the eccentricities of the two orbits (Pluto's is 0.25) of |a - 1| and a + 1.
      const slack = 0.26 * body.semiMajorAxisAu + 0.02;
      expect(Math.abs(nearest - Math.abs(body.semiMajorAxisAu - 1)), body.id).toBeLessThan(slack);
      expect(Math.abs(farthest - (body.semiMajorAxisAu + 1)), body.id).toBeLessThan(slack);
    }
    const mars = HOME_BODIES.find((body) => body.id === "mars")!.earthRangeAu!;
    expect(duration(lightSeconds(mars.nearest))).toEqual({ unit: "minutes", minutes: 3, seconds: 2 });
    expect(duration(lightSeconds(mars.farthest))).toEqual({ unit: "minutes", minutes: 22, seconds: 19 });
  });
});
