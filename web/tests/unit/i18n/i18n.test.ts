/**
 * The language mechanism (DEMO_PLAN 5.7, 5.8): the message format, plural and number rules
 * per language, the pseudo-locale, glossary markup, and the real catalogues.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  JOIN_KEY,
  LANGUAGES,
  MessageSyntaxError,
  createTranslator,
  formatNumber,
  formatYear,
  getLang,
  glossaryEntries,
  hasKey,
  onLangChange,
  parameterNames,
  parseMessage,
  pickLanguage,
  pseudo,
  setLang,
  starKey,
  starName,
  t,
  tRef,
  tRich,
} from "../../../src/i18n/index";
import sharedEn from "../../../../data/i18n/en.json";
import sharedRu from "../../../../data/i18n/ru.json";
import uiEn from "../../../src/i18n/ui.en";
import uiRu from "../../../src/i18n/ui.ru";

/** The plan's own example (5.7), plus what the other formats need. */
const TABLES = {
  en: {
    "dossier.reply_open":
      "{years, plural, one {A reply has been possible for # year.} other {A reply has been possible for # years.}} Nothing yet.",
    "dossier.distance": "{distance} [[light_year|light-years]] away",
    "dossier.far": "{distance, number} ly, {distance, number, 1} exactly",
    "dossier.seen": "Seen as it was in {year, year}",
    "dossier.note": "{text}",
    "format.year_bc": "{year} BC",
    "star.tau_ceti": "Tau Ceti",
    "star.proxima_centauri": "Proxima Centauri",
    "dossier.light_from": "Light from {system, star, gen}",
    "event.discovered": "{system, star} resolved",
    "tech.name.radio": "Radio telescope array",
    "log.researched": "Researched {tech, key, tech.name.}",
    "victory.contacts": "Contact with {systems, list}",
    "fate.line": "{fate, select, replied {A reply came.} nobody {Nobody was there.} other {Still in flight.}}",
    "stage.digital": "digital era",
    "dossier.summary": "{stage}, {attitude}",
    "ribbon.count": "{count, plural, =0 {nothing in flight} one {# thing in flight} other {# things in flight}}",
  },
  ru: {
    "dossier.reply_open":
      "{years, plural, one {Ответ возможен уже # год.} few {Ответ возможен уже # года.} many {Ответ возможен уже # лет.} other {Ответ возможен уже # года.}} Пока ничего.",
    "dossier.distance": "{distance} [[light_year|св. года]] от нас",
    "dossier.far": "{distance, number} св. г., ровно {distance, number, 1}",
    "dossier.seen": "Видим такой, какой она была в {year, year}",
    "format.year_bc": "{year} до н. э.",
    "star.tau_ceti": "Тау Кита",
    "star.proxima_centauri": "Проксима Центавра",
    "star.proxima_centauri.gen": "Проксимы Центавра",
    "dossier.light_from": "Свет от {system, star, gen}",
    "event.discovered": "{system, star}: звезда различима",
    "victory.contacts": "Контакт: {systems, list}",
    "stage.digital": "цифровая эпоха",
    "dossier.summary": "{stage}, {attitude}",
  },
};

const en = createTranslator("en", TABLES);
const ru = createTranslator("ru", TABLES);
const xx = createTranslator("xx", TABLES);

describe("plural forms", () => {
  it.each([
    [1, "Ответ возможен уже 1 год. Пока ничего."],
    [2, "Ответ возможен уже 2 года. Пока ничего."],
    [5, "Ответ возможен уже 5 лет. Пока ничего."],
    [21, "Ответ возможен уже 21 год. Пока ничего."],
    [25, "Ответ возможен уже 25 лет. Пока ничего."],
    [1.5, "Ответ возможен уже 1,5 года. Пока ничего."],
  ])("Russian, %s", (years, expected) => {
    expect(ru.t("dossier.reply_open", { years })).toBe(expected);
  });

  it.each([
    [1, "one"],
    [2, "few"],
    [5, "many"],
    [21, "one"],
    [25, "many"],
    [1.5, "other"],
  ])("Russian category of %s is %s", (value, category) => {
    expect(ru.pluralCategory(value)).toBe(category);
  });

  it("English has one and other", () => {
    expect(en.t("dossier.reply_open", { years: 1 })).toBe("A reply has been possible for 1 year. Nothing yet.");
    expect(en.t("dossier.reply_open", { years: 21 })).toBe("A reply has been possible for 21 years. Nothing yet.");
  });

  it("an exact case wins over the category", () => {
    expect(en.t("ribbon.count", { count: 0 })).toBe("nothing in flight");
    expect(en.t("ribbon.count", { count: 1 })).toBe("1 thing in flight");
    expect(en.t("ribbon.count", { count: 3 })).toBe("3 things in flight");
  });
});

describe("numbers and years", () => {
  it("11.9 is 11,9 in Russian", () => {
    expect(ru.formatNumber(11.9)).toBe("11,9");
    expect(en.formatNumber(11.9)).toBe("11.9");
    expect(ru.t("dossier.distance", { distance: 11.9 })).toBe("11,9 св. года от нас");
    expect(en.t("dossier.distance", { distance: 11.9 })).toBe("11.9 light-years away");
  });

  it("a plain parameter is never grouped, so a year stays a year", () => {
    expect(en.t("dossier.note", { text: 1977 })).toBe("1977");
    expect(en.formatNumber(1977)).toBe("1977");
    expect(ru.formatNumber(2277)).toBe("2277");
  });

  it("{n, number} groups digits the language's way and can fix the decimals", () => {
    expect(en.t("dossier.far", { distance: 1800 })).toBe("1,800 ly, 1,800.0 exactly");
    expect(ru.t("dossier.far", { distance: 1800 }).replace(/\s/g, " ")).toBe("1 800 св. г., ровно 1 800,0");
    expect(en.formatNumber(12, { digits: 1 })).toBe("12.0");
  });

  it("a year at or below zero is BC, on the astronomical convention", () => {
    expect(en.formatYear(1973)).toBe("1973");
    expect(en.formatYear(0)).toBe("1 BC");
    expect(en.formatYear(-176)).toBe("177 BC");
    expect(ru.formatYear(-176)).toBe("177 до н. э.");
    expect(ru.t("dossier.seen", { year: -176 })).toBe("Видим такой, какой она была в 177 до н. э.");
    expect(en.t("dossier.seen", { year: 2290 })).toBe("Seen as it was in 2290");
  });
});

describe("parameters", () => {
  it("a star is its catalogue name, or as written when it has none", () => {
    expect(starKey("Tau Ceti")).toBe("star.tau_ceti");
    expect(starKey("TRAPPIST-1")).toBe("star.trappist_1");
    expect(ru.t("event.discovered", { system: "Tau Ceti" })).toBe("Тау Кита: звезда различима");
    expect(ru.t("event.discovered", { system: "TRAPPIST-1" })).toBe("TRAPPIST-1: звезда различима");
    expect(ru.starName("Tau Ceti")).toEqual({ text: "Тау Кита", verbatim: false });
    expect(ru.starName("HD 219134")).toEqual({ text: "HD 219134", verbatim: true });
  });

  it("a star can be asked for in a grammatical form, which a language may not have", () => {
    expect(ru.t("dossier.light_from", { system: "Proxima Centauri" })).toBe("Свет от Проксимы Центавра");
    expect(en.t("dossier.light_from", { system: "Proxima Centauri" })).toBe("Light from Proxima Centauri");
    expect(ru.t("dossier.light_from", { system: "Tau Ceti" })).toBe("Свет от Тау Кита");
    expect(ru.t("dossier.light_from", { system: "HD 219134" })).toBe("Свет от HD 219134");
    expect(ru.starName("Proxima Centauri", "gen")).toEqual({ text: "Проксимы Центавра", verbatim: false });
  });

  it("{id, key, prefix.} reads another string, and shows the id when there is none", () => {
    expect(en.t("log.researched", { tech: "radio" })).toBe("Researched Radio telescope array");
    expect(en.t("log.researched", { tech: "unknown_tech" })).toBe("Researched unknown_tech");
  });

  it("a list is joined the language's way", () => {
    expect(en.t("victory.contacts", { systems: ["A", "B", "C"] })).toBe("Contact with A, B, and C");
    expect(ru.t("victory.contacts", { systems: ["A", "B", "C"] })).toBe("Контакт: A, B и C");
  });

  it("select picks a case and falls back to other", () => {
    expect(en.t("fate.line", { fate: "replied" })).toBe("A reply came.");
    expect(en.t("fate.line", { fate: "in_flight" })).toBe("Still in flight.");
  });

  it("a nested reference is rendered in the same language", () => {
    const params = { stage: { key: "stage.digital" }, attitude: "cautious" };
    expect(en.t("dossier.summary", params)).toBe("digital era, cautious");
    expect(ru.t("dossier.summary", params)).toBe("цифровая эпоха, cautious");
  });

  it("the engine's join renders each part and keeps the separator", () => {
    const params = { parts: [{ key: "stage.digital" }, "Ada Lovelace", { key: "format.year_bc", params: { year: 2 } }], sep: "\n" };
    expect(ru.t(JOIN_KEY, params)).toBe("цифровая эпоха\nAda Lovelace\n2 до н. э.");
    expect(en.has(JOIN_KEY)).toBe(true);
  });

  it("a value is never parsed, whatever it contains", () => {
    const text = "{years, plural, one {x}} [[light_year|ly]] {";
    expect(en.t("dossier.note", { text })).toBe(text);
    expect(en.tRich("dossier.note", { text })).toEqual([{ text }]);
  });

  it("a missing parameter stays visible", () => {
    expect(en.t("dossier.seen")).toBe("Seen as it was in {year}");
  });
});

describe("glossary terms", () => {
  it("t() returns plain text and tRich() the segments", () => {
    expect(en.t("dossier.distance", { distance: 4.2 })).toBe("4.2 light-years away");
    expect(en.tRich("dossier.distance", { distance: 4.2 })).toEqual([
      { text: "4.2 " },
      { text: "light-years", term: "light_year" },
      { text: " away" },
    ]);
    expect(ru.tRich("dossier.distance", { distance: 4.2 })).toEqual([
      { text: "4,2 " },
      { text: "св. года", term: "light_year" },
      { text: " от нас" },
    ]);
  });

  it("the shown text of a term may hold parameters and plurals", () => {
    const tables = { en: { k: "[[light_year|{n, plural, one {# light-year} other {# light-years}}]]" } };
    expect(createTranslator("en", tables).tRich("k", { n: 4 })).toEqual([{ text: "4 light-years", term: "light_year" }]);
  });
});

describe("the pseudo-locale", () => {
  it("wraps every string and makes it about a third longer", () => {
    const english = en.t("dossier.seen", { year: 2290 });
    const shown = xx.t("dossier.seen", { year: 2290 });
    expect(shown.startsWith("⟦")).toBe(true);
    expect(shown.endsWith("⟧")).toBe(true);
    expect(shown).toContain(english);
    const grown = (shown.length - 2) / english.length;
    expect(grown).toBeGreaterThan(1.25);
    expect(grown).toBeLessThan(1.45);
    expect(shown).toBe(pseudo(english));
  });

  it("wraps each segment, because each is its own text node on screen", () => {
    for (const segment of xx.tRich("dossier.distance", { distance: 4.2 })) {
      expect(segment.text).toMatch(/^⟦.*⟧$/s);
    }
  });

  it("wraps a nested string once, not once per level", () => {
    const shown = xx.t("dossier.summary", { stage: { key: "stage.digital" }, attitude: "x" });
    expect(shown.match(/⟦/g)).toHaveLength(1);
  });

  it("leaves a bare number alone and wraps a year that needs words", () => {
    expect(xx.formatYear(1977)).toBe("1977");
    expect(xx.formatYear(0)).toBe(pseudo("1 BC"));
    expect(xx.starName("HD 219134")).toEqual({ text: "HD 219134", verbatim: true });
    expect(xx.starName("Tau Ceti")).toEqual({ text: pseudo("Tau Ceti"), verbatim: false });
  });
});

describe("missing strings", () => {
  it("falls back to English and reports the key once asked", () => {
    const missing: string[] = [];
    const translator = createTranslator("ru", TABLES, (key, lang) => missing.push(`${lang}:${key}`));
    expect(translator.t("fate.line", { fate: "replied" })).toBe("A reply came.");
    expect(missing).toEqual(["ru:fate.line"]);
  });

  it("shows the key itself when no language has it", () => {
    expect(en.t("no.such.key")).toBe("no.such.key");
    expect(en.has("no.such.key")).toBe(false);
  });
});

describe("the message format", () => {
  it("lists every parameter at any depth", () => {
    const names = parameterNames(parseMessage("{a} {b, plural, one {{c}} other {[[t|{d, number}]]}}"));
    expect([...names].sort()).toEqual(["a", "b", "c", "d"]);
  });

  it.each(["{", "{a", "{a, plural, one {x}}", "[[term|open", "stray }", "{, number}", "[[|text]]"])(
    "refuses %s",
    (source) => {
      expect(() => parseMessage(source)).toThrow(MessageSyntaxError);
    },
  );
});

describe("choosing the language", () => {
  it("takes the browser's first language we have, else English", () => {
    expect(pickLanguage(["ru-RU", "en-US"])).toBe("ru");
    expect(pickLanguage(["de-DE", "ru"])).toBe("ru");
    expect(pickLanguage(["en-GB"])).toBe("en");
    expect(pickLanguage(["de-DE", "fr"])).toBe("en");
    expect(pickLanguage([])).toBe("en");
  });
});

describe("the real catalogues", () => {
  // Nothing here states what a string says: the strings belong to other packages and change.
  const real = { en: { ...sharedEn, ...uiEn }, ru: { ...sharedRu, ...uiRu } };

  afterEach(() => setLang("en", { persist: false }));

  it("hold the same keys in every language", () => {
    expect(Object.keys(sharedRu).sort()).toEqual(Object.keys(sharedEn).sort());
    expect(Object.keys(uiRu).sort()).toEqual(Object.keys(uiEn).sort());
    expect(LANGUAGES).toEqual(["en", "ru"]);
  });

  it("every string parses, with the same parameters in both languages", () => {
    for (const [key, source] of Object.entries(real.en)) {
      const other = (real.ru as Record<string, string>)[key];
      expect(other, key).toBeDefined();
      expect([...parameterNames(parseMessage(other ?? ""))].sort(), key).toEqual(
        [...parameterNames(parseMessage(source))].sort(),
      );
    }
  });

  it("hold the one string this module needs itself", () => {
    expect(hasKey("format.year_bc")).toBe(true);
    expect([...parameterNames(parseMessage(sharedEn["format.year_bc"]))]).toEqual(["year"]);
  });

  it("switching the language takes effect at once and tells the listeners", () => {
    const heard: string[] = [];
    const stop = onLangChange((locale) => heard.push(locale));
    const params = { year: 2 };
    setLang("en", { persist: false });
    expect(getLang()).toBe("en");
    expect(t("format.year_bc", params)).toBe(createTranslator("en", real).t("format.year_bc", params));
    expect(formatNumber(11.9)).toBe("11.9");
    setLang("ru", { persist: false });
    expect(getLang()).toBe("ru");
    expect(t("format.year_bc", params)).toBe(createTranslator("ru", real).t("format.year_bc", params));
    expect(formatNumber(11.9)).toBe("11,9");
    expect(formatYear(-1)).toBe(createTranslator("ru", real).formatYear(-1));
    setLang("xx", { persist: false });
    expect(t("format.year_bc", params)).toBe(pseudo(createTranslator("en", real).t("format.year_bc", params)));
    expect(tRich("format.year_bc", params)).toEqual([{ text: t("format.year_bc", params) }]);
    stop();
    setLang("en", { persist: false });
    expect(heard).toEqual(["ru", "xx"]);
  });

  it("renders an engine reference, and nothing for a missing one", () => {
    expect(tRef({ key: "format.year_bc", params: { year: 2 } })).toBe(t("format.year_bc", { year: 2 }));
    expect(tRef(null)).toBeNull();
    expect(tRef(undefined)).toBeNull();
    // A catalogue designation never has a key, whatever the catalogue grows to hold.
    expect(starName("HD 219134")).toEqual({ text: "HD 219134", verbatim: true });
  });

  it("every glossary entry has an id, both languages' forms and its two keys", () => {
    for (const entry of glossaryEntries()) {
      expect(entry.id).toMatch(/^[a-z0-9_]+$/);
      for (const lang of LANGUAGES) expect(entry.forms[lang].length, `${entry.id} ${lang}`).toBeGreaterThan(0);
      expect(typeof entry.title).toBe("string");
      expect(typeof entry.text).toBe("string");
    }
  });
});
