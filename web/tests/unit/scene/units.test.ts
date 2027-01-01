import { describe, expect, it } from "vitest";
import { unitRuns } from "../../../src/scene/units";

const symbols = (text: string): string[] => unitRuns(text).filter((run) => run.unit).map((run) => run.text);

describe("unit symbols of a caption", () => {
  it("are found after a number, in both languages", () => {
    expect(symbols("the fleet now: 4.5 ly from its star at 0.10 c")).toEqual(["ly", "c"]);
    expect(symbols("флот сейчас: 4,5 св. года от своей звезды при 0,10 c")).toEqual(["св. года", "c"]);
    expect(symbols("from Earth: 0.36 to 2.68 AU")).toEqual(["AU"]);
    expect(symbols("свет идёт 8 мин 19 с")).toEqual(["мин", "с"]);
    expect(symbols("1,52 а. е. от Солнца")).toEqual(["а. е."]);
  });

  it("are not found inside words, and no letter is lost", () => {
    const text = "8.6 ly · seen as of 1969 · 12 stars, 3 cities";
    expect(symbols(text)).toEqual(["ly"]);
    expect(unitRuns(text).map((run) => run.text).join("")).toBe(text);
    expect(unitRuns("")).toEqual([]);
  });
});
