import { describe, expect, it } from "vitest";
import tree from "../../../../data/tech_tree.json";
import { STAGES } from "../../../src/core/timeline";
import en from "../../../src/i18n/ui.en";
import type { ViewState } from "../../../src/types";
import { earthStanding, neighbourStanding } from "../../../src/ui/scalesModel";

const earth = (year: number, ...researched: string[]) => earthStanding({ year, technologies: { researched } } as unknown as ViewState);
const seen = (stage: string, key = "dossier.full") => neighbourStanding({ description_key: key, description_params: { stage } });

describe("the two scales", () => {
  it("puts humanity where the statistics do", () => {
    expect([1977, 2002, 2027, 3000].map((year) => earth(year).type)).toEqual([69, 71, 73, 73]);
    expect(earth(2027)).toEqual({ rung: 3, next: true, type: 73, planet: { than: "less", times: 500 } });
    expect(earth(1977).next).toBe(false);
  });

  it("moves us by technologies that exist", () => {
    for (const id of ["fusion_propulsion", "nano_ecological_swarm"]) expect(tree.technologies.some((one) => one.id === id), id).toBe(true);
    expect(earth(2300, "fusion_propulsion")).toMatchObject({ rung: 3, type: 80, planet: { times: 100 } });
    expect(earth(2300, "nano_ecological_swarm", "fusion_propulsion")).toEqual({ rung: 4, next: true, type: 80, planet: { than: "less", times: 100 } });
  });

  it("has a place and words for every stage, later ones never lower, none with the power of a star", () => {
    const places = STAGES.map((stage) => seen(stage)!);
    places.forEach((place, index) => {
      expect(en).toHaveProperty([`scales.deep.${place.rung}${place.next ? "_next" : ""}`]);
      expect(place.type).toBeLessThan(200);
      const before = places[index - 1];
      if (before) expect(place.rung >= before.rung && place.type > before.type).toBe(true);
    });
    expect(seen("EARLY_RADIO")!.type).toBe(65);
    expect(seen("INTERPLANETARY")!.planet).toEqual({ than: "same", times: 1 });
    expect(seen("INTERSTELLAR")!.planet).toEqual({ than: "more", times: 100 });
  });

  it("says nothing of a star whose dossier names no stage", () => {
    expect(seen("DIGITAL", "dossier.extinct")).toBeNull();
    expect(seen("UNKNOWN")).toBeNull();
    expect(neighbourStanding({})).toBeNull();
  });
});
