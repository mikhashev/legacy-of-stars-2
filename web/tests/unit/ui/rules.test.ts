/**
 * The small rules of presentation that are easy to get wrong: which hint the moment calls
 * for, which verb is drawn brighter, what a spectral type is called, and that every key the
 * interface builds at run time has a string in both languages.
 */
import { describe, expect, it } from "vitest";
import { referenceKnown, withPeople } from "../../../src/engineText";
import { setLang } from "../../../src/i18n/index";
import uiEn from "../../../src/i18n/ui.en";
import uiRu from "../../../src/i18n/ui.ru";
import { personKey, personParts, personText } from "../../../src/person";
import { HINT_IDS, SHEET_NAMES, type UIState } from "../../../src/store";
import type { ViewState } from "../../../src/types";
import { VERB_CODES, recommendedVerb } from "../../../src/ui/actions";
import { activeHint } from "../../../src/ui/hintRules";
import { KEY_ROWS } from "../../../src/ui/keys";
import { starKindKey } from "../../../src/ui/starKind";

function view(partial: Record<string, unknown> = {}): ViewState {
  return {
    generation: 1,
    year: 1977,
    start_year: 1977,
    game_over: false,
    pending_event: null,
    status: { action_points: 2, max_action_points: 2 },
    systems: [{ name: "Alpha Centauri", distance: 4.4, observed_year: 1973, messages_sent: [] }],
    ...partial,
  } as unknown as ViewState;
}

function state(partial: Partial<UIState>): UIState {
  return {
    phase: "main",
    view: view(),
    hintsOff: false,
    hintsSeen: [],
    dialog: null,
    sheet: null,
    modalEvent: null,
    summaryResult: null,
    pendingDoctrine: null,
    selectedSystem: null,
    ...partial,
  } as UIState;
}

describe("activeHint", () => {
  it("at the start: choose a star", () => {
    expect(activeHint(state({}))).toEqual({ id: "select", anchor: "sky" });
  });

  it("on the first selection: the year this light left, from the engine's own field", () => {
    const hint = activeHint(state({ selectedSystem: "Alpha Centauri", hintsSeen: ["select"] }));
    expect(hint?.id).toBe("observed");
    expect(hint?.params).toMatchObject({ star: "Alpha Centauri", year: 1973, fraction: "yes" });
  });

  it("after the first transmission: the year before which no reply can come", () => {
    const sent = { fate: "in_flight", expected_reply_year: 1986 };
    const systems = [{ name: "Alpha Centauri", distance: 4.4, observed_year: 1973, messages_sent: [sent] }];
    const hint = activeHint(state({ view: view({ systems }), hintsSeen: ["select", "observed"] }));
    expect(hint).toEqual({ id: "reply_window", anchor: "ribbon", params: { year: 1986 } });
  });

  it("when the action points are spent: hand over", () => {
    const spent = view({ status: { action_points: 0, max_action_points: 2 } });
    expect(activeHint(state({ view: spent, hintsSeen: ["select"] }))?.id).toBe("handover");
  });

  it("when a reply window has passed empty: silence proves nothing yet", () => {
    const systems = [{ name: "A", distance: 4.4, observed_year: 1973, messages_sent: [{ fate: "unanswered", expected_reply_year: 1986 }] }];
    expect(activeHint(state({ view: view({ systems }) }))?.id).toBe("silence");
  });

  it("each hint is shown once, and all of them can be switched off", () => {
    expect(activeHint(state({ hintsSeen: [...HINT_IDS] }))).toBeNull();
    expect(activeHint(state({ hintsOff: true }))).toBeNull();
  });

  it("no hint over a sheet, a dialog or the end of the demo", () => {
    expect(activeHint(state({ sheet: "help" }))).toBeNull();
    // Covered is not passed: under the sheet the same hint still waits.
    expect(activeHint(state({ sheet: "help" }), true)?.id).toBe("select");
    expect(activeHint(state({ dialog: { kind: "advance" } }))).toBeNull();
    const ended = view({ demo: { scenario: "first_300_years", last_generation: 12, ended: true, still_in_flight: [] } });
    expect(activeHint(state({ view: ended }))).toBeNull();
  });
});

describe("recommendedVerb", () => {
  it("with no action points left the only thing to do is hand over", () => {
    expect(recommendedVerb(view({ status: { action_points: 0 } }), "Alpha Centauri")).toBe("advance_generation");
    expect(recommendedVerb(view({ status: { action_points: 0 } }), null)).toBe("advance_generation");
  });

  it("with a star selected and points to spend, looking is the verb that commits to nothing", () => {
    expect(recommendedVerb(view(), "Alpha Centauri")).toBe("focus_research");
    expect(recommendedVerb(view(), null)).toBeNull();
  });

  it("nothing is recommended once the game is over or a question waits", () => {
    expect(recommendedVerb(view({ game_over: true }), "Alpha Centauri")).toBeNull();
    expect(recommendedVerb(view({ pending_event: { id: "x" } }), "Alpha Centauri")).toBeNull();
  });
});

describe("starKindKey", () => {
  it.each([
    ["G2V", "star_kind.g_dwarf"],
    ["G8.5 V", "star_kind.g_dwarf"],
    ["M5.5V", "star_kind.m_dwarf"],
    ["K0III", "star_kind.giant"],
    ["K2 IV", "star_kind.subgiant"],
    ["A1V", "star_kind.a_dwarf"],
    ["DA2", "star_kind.white_dwarf"],
  ])("%s is %s", (type, key) => {
    expect(starKindKey(type)).toBe(key);
    expect(uiEn[key ?? ""]).toBeTruthy();
    expect(uiRu[key ?? ""]).toBeTruthy();
  });

  it("an unfamiliar or missing type gets no name", () => {
    expect(starKindKey(null)).toBeNull();
    expect(starKindKey("unknown")).toBeNull();
    expect(starKindKey("G2")).toBeNull();
  });
});

describe("a person's name, part by part", () => {
  it("each part has a catalogue key of its own", () => {
    expect(personKey("Dr.")).toBe("person.dr");
    expect(personKey("Charlotte")).toBe("person.charlotte");
    expect(personKey("O'Neil")).toBe("person.o_neil");
    expect(personKey("Zoë")).toBe("person.zoe");
  });

  it("a part without a string is shown as written, and the order never changes", () => {
    // Words no catalogue holds: every part falls back to itself.
    expect(personParts("Qx. Zzyzx  Wvuts")).toEqual([
      { text: "Qx.", verbatim: true },
      { text: "Zzyzx", verbatim: true },
      { text: "Wvuts", verbatim: true },
    ]);
    expect(personText("Qx. Zzyzx  Wvuts")).toBe("Qx. Zzyzx Wvuts");
    expect(personParts("")).toEqual([]);
  });
});

describe("referenceKnown", () => {
  it("a key with a string is known, a key without one is not", () => {
    expect(referenceKnown("status.low")).toBe(true);
    expect(referenceKnown("no.such.key")).toBe(false);
    expect(referenceKnown(undefined)).toBe(false);
  });

  it("a reference nested in the parameters must be known too: no sentence is half translated", () => {
    expect(referenceKnown("handover.note", { year: 2002, director: { key: "status.director" } })).toBe(true);
    expect(referenceKnown("handover.note", { year: 2002, director: { key: "no.such.key" } })).toBe(false);
    expect(referenceKnown("dossier.defence_taken", { items: [{ key: "status.low" }, { key: "no.such.key" }] })).toBe(false);
  });

  it("a joined text is exactly as known as its parts", () => {
    expect(referenceKnown("text.join", { parts: [{ key: "status.low" }, "as written"], sep: " " })).toBe(true);
    expect(referenceKnown("text.join", { parts: [{ key: "status.low" }, { key: "no.such.key" }] })).toBe(false);
    expect(referenceKnown("text.join", {})).toBe(false);
  });
});

describe("withPeople", () => {
  it("renders a director's name wherever the engine put it, at any depth, and leaves the rest alone", () => {
    const params = withPeople({
      system: "Vega",
      skill: 73,
      director: "Qx. Zzyzx",
      parts: [{ key: "message.defend.breakthrough", params: { director: "Qx.  Zzyzx", n: 1 } }, "as written"],
    });
    expect(params).toEqual({
      system: "Vega",
      skill: 73,
      director: "Qx. Zzyzx",
      parts: [{ key: "message.defend.breakthrough", params: { director: "Qx. Zzyzx", n: 1 } }, "as written"],
    });
    expect(withPeople(undefined)).toBeUndefined();
  });

  it("uses the catalogue's parts of a name when it has them", () => {
    setLang("ru", { persist: false });
    try {
      expect(withPeople({ director: "Dr. Charlotte Brown" })).toEqual({ director: personText("Dr. Charlotte Brown") });
      expect(personText("Dr. Charlotte Brown")).not.toBe("Dr. Charlotte Brown");
      expect(personText("Dr. Charlotte Brown")).toMatch(/^[\u0400-\u04ff. -]+$/u);
    } finally {
      setLang("en", { persist: false });
    }
  });
});

describe("keys built at run time", () => {
  it("every verb with a key, every key row, every hint and every sheet has a string in both languages", () => {
    const keys = [
      ...Object.keys(VERB_CODES).map((id) => `verb.${id}`),
      "verb.advance_generation",
      "verb.research_tech",
      ...KEY_ROWS.map((row) => `keys.${row.id}`),
      ...KEY_ROWS.flatMap((row) => row.keys.filter((key) => key.startsWith("key."))),
      ...HINT_IDS.map((id) => `hint.${id}`),
      ...SHEET_NAMES.flatMap((name) => [`nav.${name}`, `sheet.${name}.title`]),
    ];
    for (const key of keys) {
      expect(uiEn[key], key).toBeTruthy();
      expect(uiRu[key], key).toBeTruthy();
    }
  });

  it("no two verbs share a key", () => {
    const codes = Object.values(VERB_CODES);
    expect(new Set(codes).size).toBe(codes.length);
  });
});
