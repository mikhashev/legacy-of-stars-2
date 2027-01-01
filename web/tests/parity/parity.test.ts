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
import { repr } from "../../src/core/python";
import { arkGenerations, centiLightYears, oneWayGenerations } from "../../src/core/time";
import { againInTypeScript } from "../unit/core/timelineTable";
import { differs, firstDifference, plain } from "./compare";
import { floatsOf, manifest, pythonSource, readGame, readMistake, readTimelines, type Json, type Step } from "./games";

const { games, mistakes } = manifest();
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
  star_systems: { name: string; distance: number; messages_sent: { generation: number; arrival_gen: number }[] }[];
  genesis: { worlds: { system_name: string; seed_gen: number; arrival_gen: number }[] };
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
        for (const letter of star.messages_sent) {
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
