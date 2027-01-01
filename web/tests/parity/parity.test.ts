/**
 * The TypeScript core against the games Python recorded (BACKLOG 2). Each part of the core is
 * compared as soon as it exists; the whole game is compared from step 7 on, by `firstDifference`.
 *
 * `npm run parity` records the games and runs this file. The unit tests do not include it: the
 * recordings are made from the Python engine and are not in git.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PyRandom, type RandomState } from "../../src/core/random";
import { helpText } from "../../src/core/help";
import { fixed, repr } from "../../src/core/python";
import { refreshObservation } from "../../src/core/observed";
import { readStar, writeStar, type SavedStar } from "../../src/core/starSave";
import { starView } from "../../src/core/starView";
import { mayOverhear, noticeChance } from "../../src/core/leakage";
import { readThreat, threatView, writeThreat } from "../../src/core/threats";
import { threatsInTypeScript } from "../unit/core/threatsTable";
import { fill } from "../../src/core/bank";
import { existence, readSwanSongs, writeSwanSongs } from "../../src/core/swanSongs";
import { english } from "../../src/core/textkeys";
import { arkGenerations, centiLightYears, oneWayGenerations, yearOfGeneration } from "../../src/core/time";
import { TABLES, wordsInTypeScript } from "../unit/core/wordsTable";
import { gameInTypeScript, ratesInTypeScript } from "../unit/core/starTable";
import { againInTypeScript } from "../unit/core/timelineTable";
import { differs, firstDifference, plain } from "./compare";
import { floatsOf, manifest, pythonSource, readGame, readMistake, readStarTable, readThreats, readTimelines, readWords, type Json, type Step } from "./games";

const { games, mistakes, met } = manifest();
/** Of `src/legacy_of_stars_v3.py`; the core has it from step 7 on. */
const CONTACT_VICTORY_GOAL = Number(/^CONTACT_VICTORY_GOAL = (\d+)/m.exec(pythonSource("legacy_of_stars_v3.py"))![1]);

describe("the comparison", () => {
  const first = games[0]!.name;
  it("finds no difference between a game and itself", () => {
    expect(firstDifference(readGame(first).steps, readGame(first).steps)).toBeNull();
  });
  it("tells a float from a whole number, and a missing value from null", () => {
    expect(differs({ a: [1] }, { a: [{ float: "1.0" }] })?.where).toBe("a[0]");
    expect(differs({ a: null }, {})?.where).toBe("a");
    expect(plain({ a: [{ float: "1.0" }, 0.5, "x", null] })).toEqual({ a: [1, 0.5, "x", null] });
  });
  it("takes a number of the TypeScript core for either", () => {
    expect(differs({ a: [{ float: "1.0" }, 1] }, { a: [1, 1] })).toBeNull();
    expect(differs({ a: { float: "1.0" } }, { a: 2 })?.where).toBe("a");
    expect(differs({ a: 1 }, { a: "1" })?.where).toBe("a");
  });
  it("notices a game that is shorter or longer", () => {
    const steps = [...readGame(first).steps];
    expect(firstDifference(steps, steps.slice(0, -1))?.where).toBe("the game ended early");
    expect(firstDifference(steps.slice(0, -1), steps)?.where).toBe("the game went on");
  });
  it.each(Object.entries(mistakes))("catches a mistake in %s", (family, name) => {
    const found = firstDifference(readGame(name).steps, readMistake(family).steps);
    expect(found, `${family} broken on purpose, and ${name} looks the same`).not.toBeNull();
  });
});

const digest = ({ words, index }: RandomState): string =>
  createHash("sha512").update(new Uint8Array(Uint32Array.from([...words, index]).buffer)).digest("hex").slice(0, 16);

/** The stream of one game, drawn again. */
function drawAgain(steps: Iterable<Step>): void {
  const stream = new PyRandom(0);
  const seen = new Map<string, RandomState>();
  let at = 0;
  for (const { draws, rng } of steps) {
    for (const draw of draws) {
      const where = `step ${at}: ${JSON.stringify(draw)}`;
      if (draw[0] === "seed") stream.seed(draw[1]);
      else if (draw[0] === "random") expect(stream.random(), where).toBe(plain(draw[1]));
      else if (draw[0] === "below") expect(stream.randrange(draw[1]), where).toBe(draw[2]);
      else {
        const state = seen.get(draw[1]);
        if (!state) throw new Error(`${where}: back to a state the stream was never in`);
        stream.setState(state);
      }
    }
    const state = stream.getState();
    expect(digest(state), `the stream after step ${at}`).toBe(rng);
    seen.set(rng, state);
    at += 1;
  }
}

interface SavedGame {
  state: { generation: number };
  star_systems: SavedStar[];
  wow_signal: { outcome: string | null };
  genesis: { worlds: { system_name: string; seed_gen: number; arrival_gen: number }[] };
}

interface SavedFleets {
  state: { generation: number; leakage_multiplier: number; game_over: boolean };
  star_systems: SavedStar[];
  pending_attack_warnings: unknown[];
}

describe("every recorded game", () => {
  it.each(games.map((game) => game.name))("%s: the stream is drawn the same", (name) => {
    drawAgain(readGame(name).steps);
  });

  it("writes every float as Python wrote it", () => {
    const written = new Set<string>();
    for (const { name } of games) for (const float of floatsOf(name)) written.add(float);
    expect(written.size).toBeGreaterThan(10_000);
    expect([...written].filter((float) => repr(Number(float)) !== float)).toEqual([]);
  });

  it("rolls the same histories for the stars of a thousand games", () => {
    const rows = readTimelines();
    const met = new Set<string>();
    for (const row of rows) {
      const found = differs(row, againInTypeScript(row));
      expect(found, JSON.stringify(row.rolled)).toBeNull();
      let strategy = row.timeline.initial.strategy;
      for (const event of row.timeline.events) {
        met.add(event.kind === "strategy" ? `${strategy} to ${event.value}` : event.kind);
        if (event.kind === "strategy") strategy = event.value;
      }
    }
    expect(rows.length).toBeGreaterThan(15_000);
    expect([...met].sort()).toEqual(["L to LR", "LA to LR", "LB to LBA", "LB to LR", "LR to L", "LR to LA", "LR to LB", "attitude", "extinct", "stage"]);
  });

  it("makes the same stars in 150 games, and sees the same of them", () => {
    const { games: rolled, ...rates } = readStarTable();
    expect(differs(rates, ratesInTypeScript({ games: [], ...rates }))).toBeNull();
    for (const game of rolled) expect(differs(game, gameInTypeScript(game)), `seed ${game.seed}`).toBeNull();
    expect(rolled.length).toBe(150);
  });

  it("writes the same words for every decision, and the same last messages, from forty streams", () => {
    const table = readWords();
    expect(differs(table, wordsInTypeScript(table))).toBeNull();
    const met = new Set(JSON.stringify(table.texts).match(/"bank\.[0-9a-f]{6}"/g)!.map((id) => JSON.parse(id) as string));
    // Every text there is, those for an empty group too: the made-up bank has such.
    expect(Object.keys(TABLES.english).filter((id) => !met.has(id))).toEqual([]);
  });

  it("finds in every game only words the bank would write", () => {
    const met = { answers: 0, songs: 0 };
    for (const { name } of games) {
      const looked = new Set<Json>();
      for (const { save } of readGame(name).steps) {
        if (save === null) continue;
        const { star_systems: stars, swan_songs: songs } = save as unknown as SavedGame & { swan_songs: Json };
        for (const star of stars) {
          const answers = [...star.received_messages.map((said, at) => [said, star.received_refs?.[at]] as const), ...star.pending_responses.map(([said], at) => [said, star.pending_response_refs?.[at]] as const)];
          for (const [said, reference] of answers) {
            const template = reference && TABLES.english[reference.key];
            if (!template || looked.has(said)) continue;
            looked.add(said);
            met.answers += 1;
            const params = plain(reference.params as Json) as Record<string, unknown>;
            expect(said, name).toBe(fill(template, { ...params, ...(typeof params.distance === "number" && { distance: fixed(params.distance, 1) }) }));
          }
        }
        if (looked.has(songs)) continue;
        looked.add(songs);
        const read = readSwanSongs(plain(songs));
        expect(differs(songs, writeSwanSongs(read)), name).toBeNull();
        for (const song of read.songs.values()) {
          if (song.message === null) continue;
          met.songs += 1;
          const { words, years } = existence(song.civ_age);
          const context = { system: song.system_name, existence_duration: words, existence_years: years, extinct_years_ago: song.extinct_years_ago };
          const all = (TABLES.swan_songs[song.category] as string[]).map((id) => fill(TABLES.english[id]!, context));
          expect(all.some((text) => english(song.message!).startsWith(text)), `${name}: ${song.system_name}`).toBe(true);
        }
      }
    }
    expect(met.answers).toBeGreaterThan(100);
    expect(met.songs).toBeGreaterThan(100);
  });

  it("sees the same people overhear us, and the same fleets land, six thousand times", () => {
    const table = readThreats();
    expect(differs(table, threatsInTypeScript(table))).toBeNull();
    const answers = table.overheard.flatMap(({ found }) => found?.[0] ?? []);
    expect(new Set(answers).size).toBe(3);
    expect(new Set(table.landed.map(({ blow }) => `${blow.severity} ${blow.saved_by}`)).size).toBe(6);
  });

  const fleets = { seen: 0, held: 0 };
  it.each(games.map((game) => game.name))("%s: every fleet is saved and shown the same, and everybody who may hear us is asked at the same chance", (name) => {
    let before: SavedFleets | null = null;
    for (const step of readGame(name).steps) {
      if (step.save === null) continue;
      const save = plain(step.save) as SavedFleets;
      const stars = new Map(save.star_systems.map((star) => [star.name, readStar(star)]));
      const threats = save.pending_attack_warnings.map((threat) => readThreat(threat, stars)!);
      expect(differs((step.save as unknown as SavedFleets).pending_attack_warnings, threats.map(writeThreat))).toBeNull();
      const { generation } = save.state;
      expect(differs((step.view as { threats: Json }).threats, threats.map((threat, at) => threatView(threat, at + 1, generation)))).toBeNull();
      fleets.seen += threats.length;

      if (step.action?.[0] === "advance_generation" && before && generation === before.state.generation + 1 && !save.state.game_over) {
        // Who was asked and did not hear: whoever did is marked by now, and may have been by something else.
        const held = new Set(step.draws.flatMap((draw) => (draw[0] === "random" ? (draw[2].map(plain) as number[]) : [])));
        const known = new Set(before.star_systems.map((star) => star.name));
        for (const star of stars.values())
          if (known.has(star.name) && mayOverhear(star, generation)) {
            fleets.held += 1;
            expect(held, `${star.name}, generation ${generation}`).toContain(noticeChance(star.distance, yearOfGeneration(generation), save.state.leakage_multiplier));
          }
      }
      before = save;
    }
  });

  it("has seen enough fleets and listeners", () => {
    expect(fleets.seen).toBeGreaterThan(1000);
    expect(fleets.held).toBeGreaterThan(1000);
  });

  const looked = { stars: 0, fromFirstSave: 0, texts: new Set<string>() };
  it.each(games.map((game) => game.name))("%s: every star is saved, and shown to the player, the same", (name) => {
    const game = readGame(name);
    // A star nothing was done to is the same object from step to step, and is looked at once a year.
    const seen = new Map<Json, number>();
    let first = game.start.save !== undefined;
    for (const step of game.steps) {
      if (step.save === null) continue;
      const stars = (step.save as { star_systems: Json[] }).star_systems;
      const shown = (step.view as { systems: Json[] }).systems;
      const save = step.save as unknown as SavedGame;
      const { generation } = plain(save.state as unknown as Json) as SavedGame["state"];
      if (first) {
        // From the save the game was begun with, as old as it may be.
        const begun = (plain(game.start.save!) as SavedGame).star_systems;
        begun.forEach((star, at) => {
          const read = readStar(star);
          refreshObservation(read, yearOfGeneration(generation));
          looked.fromFirstSave += 1;
          expect(differs(stars[at], writeStar(read)), `${star.name}, read from the first save`).toBeNull();
        });
        first = false;
      }
      stars.forEach((saved, at) => {
        if (seen.get(saved) === generation) return;
        seen.set(saved, generation);
        const star = readStar(plain(saved) as SavedStar);
        expect(differs(saved, writeStar(star)), `${star.name}, ${JSON.stringify(step.action)}`).toBeNull();
        const view = starView(star, at + 1, { generation, wowSettled: save.wow_signal.outcome !== null });
        looked.stars += 1;
        looked.texts.add(String(view.description_key));
        expect(differs(shown[at], view), `${star.name}, ${JSON.stringify(step.action)}`).toBeNull();
      });
    }
  });

  it("has looked at enough stars, and at every kind of text about one", () => {
    expect(looked.stars).toBeGreaterThan(30_000);
    expect(looked.fromFirstSave).toBeGreaterThan(200);
    const dossier = Object.keys(met).flatMap((name) => /^text (dossier\.(?!obs\.).*)/.exec(name)?.[1] ?? []);
    expect([...looked.texts].filter((key) => key !== "undefined").sort()).toEqual(dossier.sort());
    expect(dossier.length).toBeGreaterThan(8);
  });

  it("gives the same help", () => {
    const help = [...readGame("before-a-game").steps].find((step) => step.action?.[0] === "help")!;
    expect((help.result as { message: string }).message).toBe(helpText(CONTACT_VICTORY_GOAL));
  });

  it("dates every letter and every ark as the core does", () => {
    let letters = 0;
    let arks = 0;
    // The scenes and the old saves hold letters and arks put there by hand.
    for (const { name } of games.filter((game) => !/^(scene|save)-/.test(game.name))) {
      let last: Json = null;
      for (const step of readGame(name).steps) last = step.save;
      const save = plain(last) as SavedGame;
      const distance = new Map(save.star_systems.map((star) => [star.name, star.distance]));
      for (const star of save.star_systems)
        for (const letter of star.messages_sent as { generation: number; arrival_gen: number }[]) {
          expect(letter.arrival_gen - letter.generation, `${name}: a letter to ${star.name}`).toBe(oneWayGenerations(centiLightYears(star.distance)));
          letters += 1;
        }
      for (const world of save.genesis.worlds) {
        expect(world.arrival_gen - world.seed_gen, `${name}: an ark to ${world.system_name}`).toBe(arkGenerations(centiLightYears(distance.get(world.system_name)!)));
        arks += 1;
      }
    }
    expect(letters).toBeGreaterThan(1000);
    expect(arks).toBeGreaterThan(5);
  });
});
