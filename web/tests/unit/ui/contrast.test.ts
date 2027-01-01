/**
 * The interface's colours against their grounds (DEMO_PLAN 8.5): every pair listed in
 * `src/styles/contrast-pairs.json` reaches 4.5:1 by the WCAG formula. The colours are read
 * from `tokens.css`, so a token that changes is measured again without touching this test.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import pairs from "../../../src/styles/contrast-pairs.json";

type Rgb = [number, number, number];
type Rgba = [number, number, number, number];

const tokens = readFileSync(resolve(import.meta.dirname, "../../../src/styles/tokens.css"), "utf8");

function token(name: string): string {
  const found = new RegExp(`${name}:\\s*([^;]+);`).exec(tokens);
  if (!found?.[1]) throw new Error(`tokens.css has no ${name}`);
  return found[1].trim();
}

function hex(value: string): Rgb {
  const digits = /^#([0-9a-f]{6})$/i.exec(value)?.[1];
  if (!digits) throw new Error(`not a six-digit colour: ${value}`);
  return [0, 2, 4].map((at) => parseInt(digits.slice(at, at + 2), 16)) as Rgb;
}

/** A token as a colour with alpha: `#rrggbb`, or `rgba(var(--x-rgb), a)`. */
function colour(name: string): Rgba {
  const value = token(name);
  if (value.startsWith("#")) return [...hex(value), 1];
  const rgba = /^rgba\(var\((--[a-z-]+)\),\s*([0-9.]+)\)$/.exec(value);
  if (!rgba?.[1] || !rgba[2]) throw new Error(`${name} is neither a hex colour nor rgba(var(--x-rgb), a): ${value}`);
  const [r, g, b] = token(rgba[1]).split(",").map((part) => Number(part.trim()));
  return [r ?? 0, g ?? 0, b ?? 0, Number(rgba[2])];
}

function over(top: Rgba, ground: Rgb): Rgb {
  return [0, 1, 2].map((at) => (top[at] ?? 0) * top[3] + (ground[at] ?? 0) * (1 - top[3])) as Rgb;
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

describe("contrast of every text and ground pair", () => {
  const sky = colour("--sky");
  const backdrop = hex(pairs.backdrop);

  it("the formula gives the look bible's own figures on the plain sky", () => {
    const plain: Rgb = [sky[0], sky[1], sky[2]];
    expect(ratio(over(colour("--ink-dim"), plain), plain)).toBeCloseTo(5.7, 1);
    expect(ratio(over(colour("--ours"), plain), plain)).toBeCloseTo(13.1, 1);
    expect(ratio(over(colour("--threat"), plain), plain)).toBeCloseTo(7.3, 1);
    expect(ratio(over(colour("--warm"), plain), plain)).toBeCloseTo(12.9, 1);
  });

  for (const pair of pairs.pairs) {
    it(`${pair.text} over the sky colour at ${pair.scrim}: ${pair.use}`, () => {
      const ground = over([sky[0], sky[1], sky[2], pair.scrim], backdrop);
      const text = over(colour(pair.text), ground);
      expect(ratio(text, ground)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
