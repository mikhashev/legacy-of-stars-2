/**
 * Unit tests for `src/scene/coords.ts` (run with `npm run unit`): the map draws every star at
 * its true place, on one linear scale, in galactic coordinates.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ZOOM_OF_SCALE,
  direction,
  fallbackDirection,
  galactic,
  positionForSystem,
  type Vec3,
} from "../../../src/scene/coords";

interface CatalogueStar {
  name: string;
  distance: number;
  ra: number;
  dec: number;
}

const CATALOGUE = (
  JSON.parse(readFileSync(resolve(import.meta.dirname, "../../../../data/star_catalog.json"), "utf8")) as {
    stars: CatalogueStar[];
  }
).stars;

const length = (v: Vec3): number => Math.hypot(v.x, v.y, v.z);
const angleDeg = (a: Vec3, b: Vec3): number =>
  (Math.acos(Math.min(1, Math.max(-1, (a.x * b.x + a.y * b.y + a.z * b.z) / (length(a) * length(b))))) * 180) / Math.PI;

describe("galactic coordinates", () => {
  it("puts the galactic centre on +x and the north galactic pole on +z", () => {
    // J2000 positions of the two defining directions (the Hipparcos convention).
    const centre = direction(266.405, -28.936);
    expect(centre.x).toBeCloseTo(1, 5);
    expect(centre.y).toBeCloseTo(0, 3);
    expect(centre.z).toBeCloseTo(0, 3);
    const pole = direction(192.859, 27.128);
    expect(pole.z).toBeCloseTo(1, 5);
    expect(pole.x).toBeCloseTo(0, 3);
    expect(pole.y).toBeCloseTo(0, 3);
  });

  it("is a rotation: every direction keeps unit length", () => {
    for (const star of CATALOGUE) expect(length(direction(star.ra, star.dec))).toBeCloseTo(1, 8);
  });

  it("draws every catalogue star at exactly its distance: one linear scale, nothing compressed", () => {
    expect(CATALOGUE.length).toBeGreaterThan(90);
    for (const star of CATALOGUE) {
      expect(length(galactic(star.ra, star.dec, star.distance))).toBeCloseTo(star.distance, 6);
    }
    // The WOW! source at 1,800 light-years is drawn 1,800 light-years away, not pinned to a rim.
    expect(length(galactic(291.375, -26.67, 1800))).toBeCloseTo(1800, 6);
  });

  it("keeps the angle between two stars: Alpha Centauri and Proxima are about two degrees apart", () => {
    const byName = new Map(CATALOGUE.map((star) => [star.name, star]));
    const proxima = byName.get("Proxima Centauri");
    const alpha = byName.get("Alpha Centauri");
    expect(proxima && alpha).toBeTruthy();
    const separation = angleDeg(direction(proxima!.ra, proxima!.dec), direction(alpha!.ra, alpha!.dec));
    expect(separation).toBeGreaterThan(1.5);
    expect(separation).toBeLessThan(3);
  });

  it("has two zoom levels of the same scale behind the store's two names", () => {
    expect(ZOOM_OF_SCALE.compressed).toBe("neighbourhood");
    expect(ZOOM_OF_SCALE.true).toBe("reach");
  });
});

describe("fallbackDirection", () => {
  it("is deterministic, on the sphere, and different per name", () => {
    const a = fallbackDirection("Synthetic Alpha");
    const b = fallbackDirection("Synthetic Alpha");
    const c = fallbackDirection("Synthetic Beta");
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect(a.ra).toBeGreaterThanOrEqual(0);
    expect(a.ra).toBeLessThan(360);
    expect(Math.abs(a.dec)).toBeLessThanOrEqual(90);
  });

  it("is what positionForSystem uses when the engine gave no ra/dec", () => {
    const system = { name: "Synthetic Alpha", ra: null, dec: null, distance: 12 };
    const expected = fallbackDirection(system.name);
    expect(positionForSystem(system)).toEqual(galactic(expected.ra, expected.dec, 12));
    expect(length(positionForSystem(system))).toBeCloseTo(12, 6);
  });

  it("uses the real coordinates whenever the engine supplied them", () => {
    const system = { name: "Sirius", ra: 101.29, dec: -16.72, distance: 8.6 };
    expect(positionForSystem(system)).toEqual(galactic(101.29, -16.72, 8.6));
  });
});
