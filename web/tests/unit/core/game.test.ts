/** The whole game as an interface calls it; `npm run parity` compares the other two hundred games. */
import { describe, expect, it } from "vitest";
import { PyRandom } from "../../../src/core/random";
import { KNOWN_EFFECTS } from "../../../src/core/research";
import { Refusal, Session } from "../../../src/core/session";
import { firstDifference } from "../../parity/compare";
import { readSmallGame } from "../../parity/games";
import { GAME_DATA } from "../../../src/gameData";
import { recorded, replay } from "../../parity/replay";

interface Answer {
  ok: boolean;
  message: string;
  state: { action_points: { current: number }; systems: { name: string }[] } | null;
  undo: { available: boolean; depth: number };
}

const begin = (seed: number | null = 7): { session: Session; perform: (action: string, params?: unknown) => Answer } => {
  const session = new Session(GAME_DATA, new PyRandom(0), { entropy: () => 1977, now: () => new Date(2027, 0, 2, 3, 4, 5) });
  if (seed !== null) session.newGame({ seed });
  return { session, perform: (action, params = {}) => JSON.parse(session.perform(action, JSON.stringify(params))) as Answer };
};
const program = (session: Session): unknown => (JSON.parse(session.save()) as { program: unknown }).program;

describe("the game", () => {
  it("goes as the Python engine played it: the same draws, answers, saves and views", () => {
    const game = readSmallGame();
    expect(firstDifference(recorded(game), replay(game))).toBeNull();
    expect([...game.steps].length).toBeGreaterThan(50);
  });

  it("has a rule for every effect the technologies name", () => {
    const asked = new Set(GAME_DATA.technologies.flatMap(({ special }) => special ?? []));
    expect([...asked].filter((name) => !KNOWN_EFFECTS.includes(name))).toEqual([]);
    expect(asked.size).toBeGreaterThan(10);
    const ofDoctrines = GAME_DATA.technologies.flatMap(({ doctrine_choice }) => doctrine_choice?.options ?? []).flatMap(({ effects = {} }) => Object.keys(effects));
    expect([...new Set(ofDoctrines)].filter((name) => !["integration", "public_support", "funding", "self_destruct_modifier", "self_destruct_risk"].includes(name))).toEqual([]);
  });
});

describe("a save file", () => {
  it("says what it is, and opens as the same game", () => {
    const { session, perform } = begin();
    perform("wow_reply", { text: "Hello" });
    const file = session.save();
    expect(JSON.parse(file)).toMatchObject({ format_version: 1, saved_at: "2027-01-02T03:04:05", label: "", generation: 1, year: 1977, game_over: false });
    const other = begin(null).session;
    expect(JSON.parse(other.load(file))).toEqual(JSON.parse(session.state()));
    expect(program(other)).toEqual(program(session));
  });

  it("that cannot be read leaves the game and its undo as they were", () => {
    const { session, perform } = begin();
    perform("wow_silent");
    const before = program(session);
    for (const bad of ["", "{}", "[]", '{"format_version":2,"program":{}}', '{"format_version":1,"program":{}}', '{"format_version":1,"program":null}'])
      expect(() => session.load(bad), bad).toThrow(Refusal);
    expect(program(session)).toEqual(before);
    expect(perform("help").undo.depth).toBe(1);
  });
});

describe("one action back", () => {
  it("is the game before it, and done again it ends the same", () => {
    const { session, perform } = begin();
    perform("wow_silent");
    const before = program(session);
    const system = perform("help").state!.systems[0]!.name;
    expect(perform("focus_research", { system }).ok).toBe(true);
    const after = program(session);
    expect(perform("undo").ok).toBe(true);
    expect(program(session)).toEqual(before);
    perform("focus_research", { system });
    expect(program(session)).toEqual(after);
  });

  it("is not offered for what was refused, nor after the generation has ended", () => {
    const { perform } = begin();
    perform("wow_silent");
    expect(perform("focus_research", { system: "Nowhere" })).toMatchObject({ ok: false, undo: { depth: 1 } });
    expect(perform("focus_research", {})).toMatchObject({ ok: false, undo: { depth: 1 } });
    expect(perform("advance_generation")).toMatchObject({ ok: true, undo: { available: false, depth: 0 } });
    expect(perform("undo").ok).toBe(false);
  });
});

describe("a call that cannot be made", () => {
  it("is answered, before a game too", () => {
    const { session, perform } = begin(null);
    expect(perform("send_message", { system: "Sirius" })).toMatchObject({ ok: false, state: null });
    expect(() => session.state()).toThrow(Refusal);
    expect(() => session.newGame({ scenario: "constructor" })).toThrow(Refusal);
    for (const seed of [0.5, NaN, 2 ** 60]) expect(() => session.newGame({ seed }), String(seed)).toThrow(Refusal);
    session.newGame();
    expect(perform("constructor").message).toMatch(/^unknown action 'constructor'/);
    expect((JSON.parse(session.perform("help", "{")) as Answer).message).toMatch(/^params is not valid JSON/);
  });
});
