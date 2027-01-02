/**
 * The big comparison (`npm run parity:many`, BACKLOG 2): games from seeds used nowhere else,
 * played again by the TypeScript core. Not one difference is allowed.
 */
import { expect, it } from "vitest";
import { firstDifference } from "../compare";
import { manyManifest, readOneOfMany } from "../games";
import { recorded, replay } from "../replay";

/** This process plays every n-th game (`vitest.many.config.ts`). */
const [part, parts] = [Number(process.env["PART"]), Number(process.env["PARTS"])];
const { games, seldom } = manyManifest();

it.each(games.filter((_, i) => i % parts === part).map(({ name }) => name))("%s", (name) => {
  expect(firstDifference(recorded(readOneOfMany(name)), replay(readOneOfMany(name)))).toBeNull();
});

it.runIf(part === 0)("has met everything often enough to say so", () => {
  expect(seldom).toEqual([]);
});
