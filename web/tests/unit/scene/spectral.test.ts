/**
 * Unit tests for `src/scene/spectral.ts` (run with `npm run unit`): a star's colour is the
 * colour of a blackbody at its temperature, and the function agrees with the look bible's
 * table (DEMO_PLAN 4.2) to one unit per channel.
 */
import { describe, expect, it } from "vitest";
import { DWARF_SEQUENCE, blackbodySrgb, physical, starScale, starSizePx } from "../../../src/scene/spectral";

/** "#ffe8d4" for a colour with channels 0 to 1. */
function hexOf(rgb: readonly [number, number, number]): string {
  return `#${rgb.map((c) => Math.round(c * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** DEMO_PLAN 4.2: type, effective temperature in kelvin, sRGB. */
const LOOK_BIBLE: readonly (readonly [type: string, teff: number, hex: string])[] = [
  ["O9 V", 33300, "#a1baff"],
  ["B5 V", 15700, "#b3c7ff"],
  ["A0 V", 9700, "#d0dbff"],
  ["A1 V", 9300, "#d3ddff"],
  ["A7 V", 7760, "#e6eaff"],
  ["F5 V", 6550, "#fff9ff"],
  ["G2 V", 5770, "#fff1ea"],
  ["G8 V", 5480, "#ffede1"],
  ["K0 V", 5270, "#ffeada"],
  ["K2 V", 5100, "#ffe8d4"],
  ["K5 V", 4440, "#ffddba"],
  ["M0 V", 3850, "#ffd19e"],
  ["M2 V", 3560, "#ffc98f"],
  ["M4 V", 3210, "#ffc07b"],
  ["M5.5 V", 2930, "#ffb669"],
  ["M8 V", 2570, "#ffa94f"],
];

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
}

describe("true colour by spectral class", () => {
  it("gives each class of the look bible's table its temperature", () => {
    for (const [type, teff] of LOOK_BIBLE) {
      expect(physical(type.replace(" ", "")).teff, type).toBeCloseTo(teff, 6);
      // The catalogue also writes the type with a space ("G8.5 V").
      expect(physical(type).teff, type).toBeCloseTo(teff, 6);
    }
  });

  it("gives each class of the look bible's table its colour, within one unit per channel", () => {
    for (const [type, , hex] of LOOK_BIBLE) {
      const got = channels(hexOf(blackbodySrgb(physical(type.replace(" ", "")).teff)));
      const want = channels(hex);
      for (let i = 0; i < 3; i += 1) {
        expect(Math.abs(got[i]! - want[i]!), `${type}: ${hexOf(blackbodySrgb(physical(type).teff))} against ${hex}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it("keeps true colours pale: a G star is nearly white and an M dwarf is peach, not red", () => {
    const [, sunG, sunB] = blackbodySrgb(5770);
    expect(sunG).toBeGreaterThan(0.9);
    expect(sunB).toBeGreaterThan(0.85);
    const [mR, mG, mB] = blackbodySrgb(2930);
    expect(mR).toBeCloseTo(1, 12);
    expect(mG).toBeGreaterThan(0.65);
    expect(mB).toBeGreaterThan(0.35);
  });

  it("goes from blue-white to warm down the sequence, with the brightest channel at one", () => {
    let previousBlue = 2;
    for (const kelvin of [33300, 15700, 9700, 7760, 6550, 5770, 4440, 3210, 2570]) {
      const rgb = blackbodySrgb(kelvin);
      expect(Math.max(...rgb)).toBeCloseTo(1, 12);
      expect(rgb[2]).toBeLessThanOrEqual(previousBlue);
      previousBlue = rgb[2];
    }
  });
});

describe("physical", () => {
  it("interpolates between rows of the dwarf sequence", () => {
    const g8 = physical("G8V").teff;
    const g9 = physical("G9V").teff;
    const between = physical("G8.5V").teff;
    expect(between).toBeLessThan(g8);
    expect(between).toBeGreaterThan(g9);
  });

  it("reads the catalogue's odd strings", () => {
    expect(physical("G2V? (candidate 2MASS 19281982-2640123)").teff).toBeCloseTo(5770, 6);
    expect(physical("F5IV-V").lum).toBe("IV");
    expect(physical("K0III").lum).toBe("III");
    expect(physical("DZ8").lum).toBe("wd");
    expect(physical("DZ8").teff).toBeCloseTo(6300, 6);
    expect(physical(null).letter).toBe("?");
    expect(physical("weird").letter).toBe("?");
  });

  it("draws a giant brighter and cooler than a dwarf of its class, and says it is a drawing parameter", () => {
    expect(physical("K0III").logL).toBeGreaterThan(physical("K0V").logL);
    expect(physical("K0III").teff).toBe(physical("K0V").teff - 350);
  });

  it("holds the whole main sequence in order of temperature", () => {
    for (let i = 1; i < DWARF_SEQUENCE.length; i += 1) {
      expect(DWARF_SEQUENCE[i]![2]).toBeLessThanOrEqual(DWARF_SEQUENCE[i - 1]![2]);
    }
  });
});

describe("starSizePx", () => {
  it("runs from 30 to 120 reference pixels by log luminosity (DEMO_PLAN 4.6)", () => {
    expect(starSizePx(-3.6)).toBe(30);
    expect(starSizePx(-9)).toBe(30);
    expect(starSizePx(0)).toBeCloseTo(84, 9);
    expect(starSizePx(2.4)).toBe(120);
    expect(starSizePx(5)).toBe(120);
  });
});

describe("starScale", () => {
  it("is one at the Neighbourhood, so the look bible's sizes hold there", () => {
    expect(starScale(168, 168)).toBe(1);
  });

  it("shrinks the images from the Reach and holds them between 0.4 and 1.2", () => {
    expect(starScale(672, 168)).toBeCloseTo(0.5, 12);
    expect(starScale(5000, 168)).toBe(0.4);
    expect(starScale(12, 168)).toBe(1.2);
    expect(starScale(0, 168)).toBe(1.2);
    for (let d = 20; d < 2000; d += 37) expect(starScale(d + 37, 168)).toBeLessThanOrEqual(starScale(d, 168));
  });
});
