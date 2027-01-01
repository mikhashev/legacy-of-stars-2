/** The written words: the ones Python's bank gives for the same decision, and what a reference to them may say. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { Bank, fill } from "../../../src/core/bank";
import type { TextProvider } from "../../../src/core/provider";
import { PyRandom } from "../../../src/core/random";
import { addSwanSong, noSwanSongs, readSwanSongs, scan, writeSwanSongs } from "../../../src/core/swanSongs";
import { english, ref } from "../../../src/core/textkeys";
import { TABLES, wordsInTypeScript, type WordsTable } from "./wordsTable";

const TABLE = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../fixtures/core/words.json"), "utf8")) as WordsTable;

describe("the bank", () => {
  it("writes what Python writes, with the same reference, from the same stream", () => {
    const again = wordsInTypeScript(TABLE);
    TABLE.texts.forEach((row, at) => expect(again.texts[at], JSON.stringify(row.request)).toEqual(row));
  });

  it("refers to a text by an id that names no decision", () => {
    const hidden = [...Object.keys(TABLES.alien_replies), ...Object.keys(TABLES.swan_songs), "biological", "digital", "hybrid", "hostile"];
    for (const id of Object.keys(TABLES.english)) expect(hidden.filter((name) => id.split(".").includes(name.toLowerCase()))).toEqual([]);
  });

  it("says in a reference only what the text shows", () => {
    const context = { system: "Vega", strategy: "LBA", deception: 0.9, existence_years: 400, existence_duration: "400 years", extinct_years_ago: 7 };
    for (const kind of ["reply", "swan_song"] as const)
      for (let seed = 0; seed < 20; seed += 1) {
        const words = new Bank(TABLES, new PyRandom(seed)).compose({ kind, intent: kind === "reply" ? "LBA" : "plea", context });
        expect(JSON.stringify(ref(words))).not.toMatch(/strategy|deception|existence_years|LBA|plea/);
      }
  });

  it("leaves a placeholder nobody knows, even one every object has", () => {
    expect(fill("{constructor} {system, star} {toString}", { system: "$& Vega" })).toBe("{constructor} $& Vega {toString}");
  });
});

describe("a last message", () => {
  it("is drawn, found and rewarded as in Python", () => {
    const again = wordsInTypeScript({ ...TABLE, texts: [] });
    TABLE.songs.forEach((game, number) => game.steps.forEach((step, at) => expect(again.songs[number]!.steps[at]).toEqual(step)));
  });

  it("is written by whoever writes for the game, once, and stays in the save", () => {
    const stream = new PyRandom(1);
    const asked: string[] = [];
    const writer: TextProvider = { compose: (request) => `words ${asked.push(request.kind)}` };
    const all = noSwanSongs();
    addSwanSong(all, stream, "Vega", 300, 5000, null);
    expect(scan(all, "Vega", 60, stream, writer)).toMatchObject({ message: "words 1", system: "Vega" });
    const again = readSwanSongs(JSON.parse(JSON.stringify(writeSwanSongs(all))));
    expect(again).toEqual(all);
    again.songs.get("Vega")!.discovered = false;
    const second = scan(again, "Vega", 60, stream, writer);
    expect([english("message" in second ? second.message : ""), asked]).toEqual(["words 1", ["swan_song"]]);
  });
});
