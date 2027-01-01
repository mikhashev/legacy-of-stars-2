import { describe, expect, it } from "vitest";
import data from "../../../../../data/exoplanets.json";
import catalogue from "../../../../../data/star_catalog.json";
import { ARCHIVE_YEAR, planetsKnownBy } from "../../../../src/scene/home/exoplanets";
import { orbitRadius, rangeOf } from "../../../../src/scene/home/scale";

describe("the known planets of other stars", () => {
  it("shows nobody a planet before it was found", () => {
    for (const star of Object.keys(data.stars)) {
      expect(planetsKnownBy(star, 1977), star).toEqual([]);
      for (const planet of planetsKnownBy(star, 9999)) {
        expect(planet.year, star).toBeLessThanOrEqual(ARCHIVE_YEAR);
        expect(planetsKnownBy(star, planet.year - 1)).not.toContainEqual(planet);
        expect(planetsKnownBy(star, planet.year)).toContainEqual(planet);
      }
    }
  });

  it("names only stars of the game's catalogue", () => {
    const text = JSON.stringify(catalogue);
    for (const star of Object.keys(data.stars)) expect(text, star).toContain(JSON.stringify(star));
  });

  it("knows nothing of a star without planets", () => {
    expect(planetsKnownBy("no such star", 9999)).toEqual([]);
  });

  it("keeps every orbit between the star and the rim, in order", () => {
    for (const star of Object.keys(data.stars)) {
      const axes = planetsKnownBy(star, 9999).map((planet) => planet.au);
      const { inner, outer } = rangeOf(axes);
      const radii = axes.map((au) => orbitRadius(au, inner, outer));
      expect([...radii].sort((a, b) => a - b), star).toEqual(radii);
      for (const r of radii) {
        expect(r, star).toBeGreaterThan(0.1);
        expect(r, star).toBeLessThan(1);
      }
    }
  });
});
