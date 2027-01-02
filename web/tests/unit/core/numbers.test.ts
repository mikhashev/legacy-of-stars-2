/**
 * No rule of the game stands on a number nobody has accounted for: `spec/numbers.json` says of each
 * whether it is measured, follows from physics, comes from a published model or is our invention.
 * A new number in the core fails here until it has a row.
 */
import { expect, test } from "vitest";
import { rows, technologyFields, writtenNumbers } from "./numbers";

const KINDS = ["measured", "physics", "model", "invented", "technical"];
const sorted = (values: number[]): number[] => [...values].sort((a, b) => a - b);

test("every number of the core has its row, and every row its number", () => {
  const listed = Object.entries(rows()).filter(([name]) => !name.startsWith("tech_tree.json "));
  const claimed = Object.fromEntries(listed.map(([name, parts]) => [name, sorted(parts.flatMap((part) => part.values ?? []))]));
  const written = Object.fromEntries([...writtenNumbers()].map(([name, values]) => [name, sorted(values)]));
  expect(claimed).toEqual(written);
});

test("every number field of the technologies has its row", () => {
  const listed = Object.keys(rows()).filter((name) => name.startsWith("tech_tree.json "));
  expect(listed.sort()).toEqual([...technologyFields()].sort());
});

test("a row says what the number is, and where it is from unless it is ours", () => {
  for (const [name, parts] of Object.entries(rows()))
    for (const { kind, what, source } of parts) {
      expect(KINDS, name).toContain(kind);
      expect(what, name).not.toBe("");
      if (kind === "measured" || kind === "model" || kind === "physics") expect(source, name).toBeTruthy();
    }
});
