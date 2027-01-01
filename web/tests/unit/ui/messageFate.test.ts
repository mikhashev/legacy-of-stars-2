/**
 * Unit tests for `src/messageFate.ts` (run with `npm run unit`): the three classes of silence
 * (docs/plans/civilization_timelines_plan.md §8) as the dossier shows them. The module
 * returns catalogue references; these tests render them through the interface's own string
 * tables, so they hold the sentences a player reads, in both languages.
 */
import { describe, expect, it } from "vitest";
import { createTranslator } from "../../../src/i18n/index";
import uiEn from "../../../src/i18n/ui.en";
import uiRu from "../../../src/i18n/ui.ru";
import { explanationRef, inFlightHintRef, lastChangeObservation, lastObservation, messageFateRef } from "../../../src/messageFate";
import type { Observation, TextRef } from "../../../src/types";

const tables = { en: { ...uiEn, "format.year_bc": "{year} BC" }, ru: { ...uiRu, "format.year_bc": "{year} до н. э." } };
const en = createTranslator("en", tables);
const ru = createTranslator("ru", tables);
const say = (translator: typeof en, ref: TextRef | null): string => (ref ? translator.t(ref.key, ref.params) : "");

describe("messageFateRef", () => {
  it("in_flight: names the year before which no reply can arrive", () => {
    const ref = messageFateRef({ fate: "in_flight", expected_reply_year: 2077 });
    expect(ref).toEqual({ key: "fate.in_flight", params: { year: 2077 } });
    expect(say(en, ref)).toBe("A reply, if there is one, cannot arrive before 2077.");
    expect(say(ru, ref)).toBe("Ответ, если он будет, придёт не раньше 2077 года.");
  });

  it("nobody: known at once, no year attached", () => {
    const ref = messageFateRef({ fate: "nobody", expected_reply_year: 2002 });
    expect(ref).toEqual({ key: "fate.nobody" });
    expect(say(en, ref)).toBe("Nobody there to answer; that was known at once.");
  });

  it("unanswered: the reason is unknown, the guesses are marked as guesses, and no year goes stale", () => {
    const ref = messageFateRef({ fate: "unanswered", expected_reply_year: 2052 });
    expect(say(en, ref)).toBe(
      "The reason is unknown. They may have chosen silence, may not have heard us, may have nothing to answer with, or may be gone.",
    );
    expect(say(ru, ref)).toBe("Причина неизвестна. Возможно, они решили молчать, не услышали нас, им нечем ответить или их уже нет.");
    expect(say(en, ref)).not.toMatch(/empty|nobody/i);
  });

  it("replied: a plain answer", () => {
    expect(say(en, messageFateRef({ fate: "replied", expected_reply_year: 2052 }))).toBe("Answered.");
  });

  it("a message without a reply year still gets a line", () => {
    expect(messageFateRef({ fate: "unanswered" }).key).toBe("fate.unanswered");
    expect(messageFateRef({ fate: "in_flight" }).key).toBe("fate.in_flight_undated");
  });

  it("formats a year at or before zero as BC", () => {
    expect(say(en, messageFateRef({ fate: "in_flight", expected_reply_year: -50 }))).toBe(
      "A reply, if there is one, cannot arrive before 51 BC.",
    );
  });
});

describe("explanationRef", () => {
  it("names the light that explained a silence once it has arrived", () => {
    const ref = explanationRef({ fate: "unanswered", explanation_year: 2027 });
    expect(say(en, ref)).toBe("Explained by the light of 2027.");
    expect(say(ru, ref)).toBe("Объяснено светом 2027 года.");
  });

  it("a death not yet explained stays a plain unanswered: the reason never leaks early", () => {
    expect(explanationRef({ fate: "unanswered", explanation_year: null })).toBeNull();
    expect(explanationRef({ fate: "unanswered" })).toBeNull();
  });

  it("nothing to add where the fate already speaks for itself", () => {
    expect(explanationRef({ fate: "nobody", explanation_year: 2002 })).toBeNull();
    expect(explanationRef({ fate: "replied", explanation_year: 2002 })).toBeNull();
  });
});

describe("inFlightHintRef", () => {
  it("null for anything but an in-flight message", () => {
    expect(inFlightHintRef({ fate: "replied", expected_reply_year: 2052 }, 20, 2002)).toBeNull();
    expect(inFlightHintRef({ fate: "unanswered", expected_reply_year: 2052 }, 20, 2002)).toBeNull();
    expect(inFlightHintRef({ fate: "nobody", expected_reply_year: 2002 }, 20, 2002)).toBeNull();
  });

  it("states how much older they will be when they read it", () => {
    // expected_reply_year = send + 2d; receipt = expected - d; years = receipt - observed.
    const ref = inFlightHintRef({ fate: "in_flight", expected_reply_year: 2077 }, 25, 2002);
    expect(ref).toEqual({ key: "fate.in_flight_hint", params: { years: 50 } });
    expect(say(en, ref)).toBe("They will read it 50 years older than we see them.");
    expect(say(ru, ref)).toBe("Они прочтут его на 50 лет старше, чем мы их видим.");
  });

  it("singular for exactly one year, and the Russian forms for two and five", () => {
    expect(say(en, inFlightHintRef({ fate: "in_flight", expected_reply_year: 2004 }, 1, 2002))).toBe(
      "They will read it 1 year older than we see them.",
    );
    expect(say(ru, inFlightHintRef({ fate: "in_flight", expected_reply_year: 2006 }, 2, 2002))).toContain("на 2 года старше");
    expect(say(ru, inFlightHintRef({ fate: "in_flight", expected_reply_year: 2012 }, 5, 2002))).toContain("на 5 лет старше");
  });

  it("no more history when the message lands in the year we are already observing", () => {
    const ref = inFlightHintRef({ fate: "in_flight", expected_reply_year: 2027 }, 25, 2002);
    expect(ref?.params).toEqual({ years: 0 });
    expect(say(en, ref)).toBe("They will read it as we see them now.");
  });
});

describe("lastObservation", () => {
  const a: Observation = { year: 2002, observed_year: 1989, summary: "digital era, cautious" };
  const b: Observation = { year: 2027, observed_year: 2014, summary: "Silent for 0 years." };

  it("null for an empty history", () => {
    expect(lastObservation([])).toBeNull();
  });

  it("the last entry, not the first", () => {
    expect(lastObservation([a, b])).toBe(b);
  });
});

describe("lastChangeObservation", () => {
  // A real sky change in 2027 (Earth-frame `year`), then a Focus Research click in 2052 that
  // found nothing new - `changed` is unset, exactly like an observation recorded before this
  // field existed (an older save). "Last change seen" must still land on 2027, not 2052 or
  // 1977 (the far side's own `observed_year` for the change).
  const change: Observation = { year: 2027, observed_year: 1977, summary: "digital era, cautious", changed: true };
  const research: Observation = { year: 2052, observed_year: 2002, summary: "digital era, cautious" };

  it("null for an empty history", () => {
    expect(lastChangeObservation([])).toBeNull();
  });

  it("null when nothing in the history was ever a change", () => {
    expect(lastChangeObservation([research, { ...research, year: 2077 }])).toBeNull();
  });

  it("skips a later research-only entry and returns the change", () => {
    expect(lastChangeObservation([change, research])).toBe(change);
  });

  it("returns the most recent of several changes", () => {
    const earlier: Observation = { ...change, year: 2002, changed: true };
    expect(lastChangeObservation([earlier, change, research])).toBe(change);
  });
});
