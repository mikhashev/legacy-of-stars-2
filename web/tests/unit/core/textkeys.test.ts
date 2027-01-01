/** The rules of `tests/test_i18n_textkeys.py`, for the TypeScript core. */
import { describe, expect, it } from "vitest";
import { english, fields, join, ref, restore, templateFields, text } from "../../../src/core/textkeys";

describe("a text with its key", () => {
  const sent = text("log.sent_message", "Sent message to Proxima Centauri", { system: "Proxima Centauri" });

  it("is its English wherever a string is wanted", () => {
    expect(`${sent}!`).toBe("Sent message to Proxima Centauri!");
    expect(JSON.stringify({ summary: sent })).toBe('{"summary":"Sent message to Proxima Centauri"}');
  });

  it("has its reference written beside the English", () => {
    expect(fields("summary", text("dossier.silent", "Silent for 3 years.", { years: 3 }))).toEqual({
      summary: "Silent for 3 years.",
      summary_key: "dossier.silent",
      summary_params: { years: 3 },
    });
  });

  it("writes no reference for plain or empty words", () => {
    expect(fields("summary", "plain")).toEqual({ summary: "plain" });
    expect(fields("summary", text("k", ""))).toEqual({ summary: "" });
    expect(fields("summary", null)).toEqual({ summary: "" });
    expect(ref("plain")).toBeNull();
  });

  it("keeps every part when joined", () => {
    const first = text("a", "First line.", { n: 1 });
    const joined = join([first, "Ada Lovelace", text("b", "Last.")]);
    expect(english(joined)).toBe("First line.\nAda Lovelace\nLast.");
    expect(ref(joined)).toEqual({
      key: "text.join",
      params: { parts: [{ key: "a", params: { n: 1 } }, "Ada Lovelace", { key: "b", params: {} }], sep: "\n" },
    });
    expect(english(join([first, first], " "))).toBe("First line. First line.");
  });

  it("takes a text, a reference and a list of them as a parameter", () => {
    const stage = text("stage.digital", "digital era");
    const outer = text("dossier.summary", "digital era, cautious", { stage, items: [stage, 2, { key: "k", params: { stage: "x" } }] });
    expect(outer.params).toEqual({
      stage: { key: "stage.digital", params: {} },
      items: [{ key: "stage.digital", params: {} }, 2, { key: "k", params: { stage: "x" } }],
    });
  });

  it("is a template id when it comes from the bank", () => {
    expect(templateFields(text("bank.reply.017", "We hear you, Earth.", { system: "Tau Ceti" }))).toEqual({
      template_id: "bank.reply.017",
      params: { system: "Tau Ceti" },
    });
    expect(templateFields("the player's own words")).toEqual({});
  });

  it("comes back from a save with its reference", () => {
    const saved = JSON.parse(JSON.stringify({ text: sent, ref: ref(sent) })) as { text: string; ref: null };
    expect(restore(saved.text, saved.ref)).toEqual(sent);
    expect(restore("English", null)).toBe("English");
    expect(restore("English", {})).toBe("English");
  });
});
