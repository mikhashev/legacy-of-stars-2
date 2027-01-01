/**
 * Unit tests for `src/scene/tokens.ts` (run with `npm run unit`): the scene's fallbacks are the
 * numbers `styles/tokens.css` holds, so the lines are the look bible's with or without the file.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { LOOK_DEFAULTS, lookTokens, parseHexColor, parseNumber } from "../../../src/scene/tokens";

const CSS = readFileSync(resolve(import.meta.dirname, "../../../src/styles/tokens.css"), "utf8");

/** The value of a custom property as `tokens.css` declares it, "" when it does not. */
function declared(name: string): string {
  const match = new RegExp(`${name}:\\s*([^;]+);`).exec(CSS);
  return match ? match[1]!.trim() : "";
}

describe("look tokens", () => {
  it("reads every line and colour the scene draws from tokens.css", () => {
    for (const name of ["--ours", "--threat", "--line-beam", "--line-beam-alpha", "--line-front-circle-alpha"]) {
      expect(declared(name), name).not.toBe("");
    }
    expect(lookTokens(declared)).toEqual(LOOK_DEFAULTS);
  });

  it("falls back to the look bible's values when the page has no tokens", () => {
    expect(lookTokens(() => "")).toEqual(LOOK_DEFAULTS);
  });

  it("takes a changed token", () => {
    const tokens = lookTokens((name) => (name === "--line-beam" ? " 2.5" : name === "--ours" ? " #ffffff" : ""));
    expect(tokens.beam).toEqual({ width: 2.5, opacity: LOOK_DEFAULTS.beam.opacity });
    expect(tokens.ours).toBe(0xffffff);
  });

  it("parses what CSS hands back", () => {
    expect(parseHexColor(" #9fd4ff ", 0)).toBe(0x9fd4ff);
    expect(parseHexColor("rgb(1, 2, 3)", 7)).toBe(7);
    expect(parseNumber(" 0.85", 1)).toBe(0.85);
    expect(parseNumber("", 1)).toBe(1);
  });
});
