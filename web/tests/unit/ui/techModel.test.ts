import { describe, expect, it } from "vitest";
import tree from "../../../../data/tech_tree.json";
import type { Technology, ViewState } from "../../../src/types";
import { opens, priceOf, researchBoard, scienceOf } from "../../../src/ui/techModel";

const all = tree.technologies;
const tech = (id: string, patch: Partial<Technology> = {}): Technology => {
  const entry = all.find((one) => one.id === id)!;
  return { id, name: entry.name, tier: entry.tier, cost: entry.cost, description: "", year_context: "", locked: null, ...patch } as Technology;
};
const view = (points: number, income: number, researched: string[], available: Technology[], generation = 1): ViewState =>
  ({ generation, status: { research_points: points, passive_rp: income }, technologies: { researched, available } }) as unknown as ViewState;

const first = all.find((one) => one.prerequisites.length > 0)!;
const base = first.prerequisites[0]!;

describe("the research board", () => {
  it("sorts by the price taken now, not by the listed one", () => {
    const listed = tech(base);
    const dear = { ...listed, cost_now: listed.cost + 7 };
    expect(priceOf(dear)).toBe(listed.cost + 7);
    expect(researchBoard(view(listed.cost, 2, [], [dear])).ready).toEqual([]);
    const waiting = researchBoard(view(listed.cost, 2, [], [dear])).waiting;
    expect(waiting).toEqual([{ tech: dear, missing: 7, generations: 4 }]);
    expect(researchBoard(view(listed.cost + 7, 2, [], [dear])).ready).toEqual([dear]);
  });

  it("promises no date without income", () => {
    expect(researchBoard(view(0, 0, [], [tech(base)])).waiting[0]!.generations).toBeNull();
  });

  it("puts a technology the engine refuses among the closed, with the engine's reason", () => {
    const locked = tech(base, { locked: "reason" });
    const board = researchBoard(view(9999, 2, [], [locked]));
    expect(board.ready).toEqual([]);
    expect(board.closed.find((entry) => entry.id === base)?.tech).toBe(locked);
  });

  it("accounts for every technology exactly once", () => {
    const researched = all.filter((one) => one.tier === 0).map((one) => one.id);
    const open = all.filter((one) => one.tier === 1 && one.prerequisites.every((id) => researched.includes(id))).map((one) => tech(one.id));
    const board = researchBoard(view(50, 3, researched, open));
    expect(researched.length + board.ready.length + board.waiting.length + board.closed.length + board.beyond).toBe(all.length);
  });

  it("names what a closed technology needs", () => {
    const board = researchBoard(view(0, 1, [], first.prerequisites.map((id) => tech(id))));
    expect(board.closed.find((entry) => entry.id === first.id)?.needs).toEqual(first.prerequisites);
    expect(opens(base)).toContain(first.id);
  });

  it("has sources for every technology", () => {
    for (const one of all) expect(scienceOf(one.id)?.sources.length, one.id).toBeGreaterThan(0);
  });
});
