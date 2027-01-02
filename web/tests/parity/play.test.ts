/** Every recorded game played again by the TypeScript core: the same actions, draws, answers, saves and views. */
import { describe, expect, it } from "vitest";
import { ACTION_IDS } from "../../src/core/session";
import { firstDifference } from "./compare";
import { manifest, readGame } from "./games";
import { recorded, replay } from "./replay";

const { games } = manifest();

describe("the whole game", () => {
  const taken = new Set<string>();

  it.each(games.map((game) => game.name))("%s", (name) => {
    const game = readGame(name);
    expect(firstDifference(recorded(game), replay(game))).toBeNull();
    for (const { action, result } of game.steps) if (action && (result as { ok: boolean }).ok) taken.add(action[0]);
  });

  it("has seen every action succeed", () => {
    expect(ACTION_IDS.filter((id) => !taken.has(id))).toEqual([]);
  });
});
