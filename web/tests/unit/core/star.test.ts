/** Stars in TypeScript: the ones Python made and looked at, and what light allows the player to know. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { publicExplanationYear, publicFate, readLetter, type Letter } from "../../../src/core/letters";
import { describe as tell, observationSummary, observed, recordObservation, refreshObservation, silentYears } from "../../../src/core/observed";
import { PyRandom } from "../../../src/core/random";
import { newStar, setStaticTimeline, type Star } from "../../../src/core/star";
import { SaveError } from "../../../src/core/saved";
import { readStar, writeStar } from "../../../src/core/starSave";
import { starView } from "../../../src/core/starView";
import { text } from "../../../src/core/textkeys";
import { NOBODY, timeline, type CivEvent } from "../../../src/core/timeline";
import { gameInTypeScript, ratesInTypeScript, type StarTable } from "./starTable";
import { WORLDS } from "../../../src/core/worlds";

const TABLE = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../fixtures/core/stars.json"), "utf8")) as StarTable;

/** Twelve light-years away, alive since 1500, and what becomes of them. */
function inhabited(events: CivEvent[] = [], knowledge = 100): Star {
  const star = readStar({ name: "Tau Ceti", distance: 11.9, has_civilization: true, civilization_stage: "DIGITAL", knowledge });
  star.timeline = timeline(1500, { ...NOBODY, alive: true, stage: "DIGITAL", strategy: "LR", attitude: 0.5, civ_type: "biological_pure" }, events);
  return star;
}
const death = (year: number, song = true): CivEvent => ({ year, kind: "extinct", value: { has_swan_song: song } });

describe("a star", () => {
  it("is as likely to be inhabited as Python says", () => {
    expect(ratesInTypeScript(TABLE)).toEqual({ habitability: TABLE.habitability, prior: TABLE.prior });
  });

  it("is the one Python makes, and looks the same from Earth", () => {
    for (const game of TABLE.games) {
      const again = gameInTypeScript(game);
      expect(again.next).toBe(game.next);
      game.stars.forEach((row, at) => expect(again.stars[at], row.entry.name).toEqual(row));
    }
  });

  it("stays for ever as it is when written by hand", () => {
    const star = inhabited([death(2000)]);
    star.civilization_stage = "INTERSTELLAR";
    setStaticTimeline(star, 1900);
    expect([1900, 9000].map((year) => observed(star, year + 12).stage)).toEqual(["INTERSTELLAR", "INTERSTELLAR"]);
    expect(observed(star, 1911)).toEqual(NOBODY);
  });
});

describe("what Earth knows", () => {
  it("counts a silence from the light of the death", () => {
    const star = inhabited([death(2058)]);
    expect(tell(star, 2069).key).toBe("dossier.full");
    expect(refreshObservation(star, 2069)).toBe(false);
    expect([refreshObservation(star, 2070), refreshObservation(star, 2071)]).toEqual([true, false]);
    expect([silentYears(star, 2070), silentYears(star, 2095)]).toEqual([0, 25]);
    expect(tell(star, 2095).english).toBe("EXTINCT: Civilization went silent 25 years ago; automated transmissions continue. Data archives may exist.");
  });

  /** Two worlds that part in one year: until its light is here, nothing the player is shown may differ. */
  it("is nothing of a change whose light is still on its way", () => {
    const changes: CivEvent[] = [death(2100), death(2100, false), { year: 2100, kind: "stage", value: "INTERPLANETARY" }];
    changes.push({ year: 2100, kind: "strategy", value: "LA" }, { year: 2100, kind: "attitude", value: 0.1 });
    const shown = (star: Star, year: number): string => {
      refreshObservation(star, year);
      recordObservation(star, year);
      const generation = 1 + Math.floor((year - 1977) / 25);
      return JSON.stringify([tell(star, year), observationSummary(star, year), star.observations, star.is_extinct, star.extinct_years_ago, star.has_swan_song, starView(star, 1, { generation, wowSettled: true })]);
    };
    for (const change of changes)
      for (const knowledge of [0, 19, 20, 45, 65, 100]) {
        const [same, other] = [inhabited([], knowledge), inhabited([change], knowledge)];
        for (const star of [same, other]) refreshObservation(star, 1977);
        for (let year = 2090; year < 2112; year += 1) expect(shown(other, year), `${change.kind}, ${year}`).toBe(shown(same, year));
        if (change.kind !== "strategy" && knowledge === 45) expect(shown(other, 2112), change.kind).not.toBe(shown(same, 2112));
        if (change.kind === "strategy") expect(shown(other, 2112), "a strategy is never seen").toBe(shown(same, 2112));
      }
  });

  it("calls a mood by the borders Python has", () => {
    const moods = [0.39, 0.4, 0.6, 0.61].map((attitude) => {
      const star = readStar({ name: "X", distance: 5, has_civilization: true, civilization_stage: "DIGITAL", knowledge: 45, civilization_attitude: attitude });
      return tell(star, 1977).params.attitude;
    });
    expect(moods).toEqual(["hostile", "cautious", "cautious", "friendly"]);
  });

  it("names no answer due in a generation that has come, and no references with a gap", () => {
    const star = readStar({ name: "X", distance: 37.5, messages_sent: [["Hello", 1]] });
    const view = (generation: number) => starView(star, 1, { generation, wowSettled: true });
    // 37.5 light-years round to 38 each way: in generation 4 the answer is due, and still a year off.
    expect(view(4).messages_sent).toMatchObject([{ fate: "in_flight" }]);
    expect([view(3).next_reply_window_gen, view(4).next_reply_window_gen]).toEqual([4, null]);
    star.received_messages = [text("bank.reply.017", "We hear you.")];
    expect(view(4).response_refs).toEqual([{ template_id: "bank.reply.017", params: {} }]);
    star.received_messages.push("Words of an old save.");
    expect(view(4)).not.toHaveProperty("response_refs");
  });

  it("keeps the last thirty lines of a star's file", () => {
    const star = inhabited();
    for (let year = 2000; year < 2040; year += 1) recordObservation(star, year);
    expect(star.observations.map((entry) => entry.year)).toEqual(Array.from({ length: 30 }, (_, at) => 2010 + at));
    expect(recordObservation(star, 2039)).toBeNull();
    expect(recordObservation(star, 2039, true)?.changed).toBe(true);
  });
});

describe("a letter", () => {
  const sent = (fate: Letter["fate"], explanation: number | null = null): Letter => ({
    text: "Hello",
    generation: 1,
    arrival_gen: 2,
    expected_reply_year: 2001,
    explanation_year: explanation,
    fate,
  });

  it("has one public fate for a silence and an answer on its way", () => {
    for (const fate of ["in_flight", "silent", "died_in_flight"] as const)
      expect([2000, 2001].map((year) => publicFate(sent(fate), year))).toEqual(["in_flight", "unanswered"]);
    expect([publicFate(sent("replied"), 1977), publicFate(sent("nobody"), 1977)]).toEqual(["replied", "nobody"]);
    expect([2311, 2312].map((year) => publicExplanationYear(sent("died_in_flight", 2312), year))).toEqual([null, 2312]);
  });

  it("is read from the pair the first versions wrote", () => {
    expect(readLetter(["Hello", 3], { distance: 11.9, centi: 1190 })).toEqual({
      text: "Hello",
      generation: 3,
      arrival_gen: 4,
      expected_reply_year: 2051,
      explanation_year: null,
      fate: "in_flight",
    });
  });
});

describe("a star in a save", () => {
  it("comes back the same", () => {
    const star = newStar({ name: "Vega", distance: 25.04, spectral_type: "A0V" }, new PyRandom(1), 1, WORLDS.crowded);
    star.pending_responses = [[text("bank.reply.017", "We hear you."), 5]];
    star.received_messages = ["Words of an old save.", text("bank.reply.018", "Again.", { system: "Vega" })];
    const again = readStar(JSON.parse(JSON.stringify(writeStar(star))) as object);
    expect(again).toEqual({ ...star, has_swan_song: false });
  });

  it("is refused when it is no star", () => {
    expect(() => readStar({ name: "Nowhere" })).toThrow("star.distance is missing");
    expect(() => readStar({ name: "X", distance: 5, civilization_stage: "GOLDEN" as never })).toThrow('star.civilization_stage is "GOLDEN"');
    // Somebody alive, in a save older than histories, and nowhere a word of how far along.
    expect(() => readStar({ name: "X", distance: 5, has_civilization: true })).toThrow("star.civilization_stage is missing");
    expect(readStar({ name: "X", distance: 5, has_civilization: true, is_extinct: true }).civilization_stage).toBeNull();
    // So near to 12.5 that Python, counting in fractions, still takes one generation more.
    expect(() => readStar({ name: "X", distance: 12.5000000001 })).toThrow(SaveError);
  });

  it("is read by Python's rules where it is damaged", () => {
    const history = { origin_year: "1500", initial: { alive: 1, stage: "DIGITAL" }, events: [{ year: "2100", kind: "extinct" }, { year: 2100, kind: "comet" }] };
    const star = readStar({ name: "X", distance: "5", has_civilization: "yes", timeline: history, messages_sent: null });
    expect(writeStar(star)).toMatchObject({ distance: 5, has_civilization: true, messages_sent: [], timeline: { origin_year: 1500 } });
    expect([observed(star, 2104).alive, observed(star, 2105).died_year]).toEqual([true, 2100]);
    expect(star.timeline!.events.map((event) => event.kind)).toEqual(["extinct", "comet"]);
    for (const field of ["arrival_gen", "generation", "expected_reply_year"])
      expect(() => readStar({ name: "X", distance: 5, messages_sent: [{ [field]: null }] }), field).toThrow(`star.messages_sent[0].${field} is null`);
  });
});
