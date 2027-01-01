/**
 * Unit tests for `src/scene/labels.ts` (run with `npm run unit`): whatever the sky, no two
 * placed captions come closer than the margin, none leaves the bounds, and none is forced.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_SLOTS, LabelPlacer, type Rect, SLOTS, slotOrigin, slotsToward } from "../../../src/scene/labels";

/** True when the two rectangles come closer than `margin` in both axes. */
function tooClose(a: Rect, b: Rect, margin: number): boolean {
  return !(
    a.x + a.w + margin <= b.x ||
    b.x + b.w + margin <= a.x ||
    a.y + a.h + margin <= b.y ||
    b.y + b.h + margin <= a.y
  );
}

/** Mulberry32, so the random skies are the same on every run. */
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("slotOrigin", () => {
  it("puts the caption on the side its slot names, a gap away", () => {
    const out: Rect = { x: 0, y: 0, w: 0, h: 0 };
    expect(slotOrigin("r", 100, 100, 40, 20, 10, out)).toEqual({ x: 110, y: 90, w: 40, h: 20 });
    expect(slotOrigin("l", 100, 100, 40, 20, 10, out)).toEqual({ x: 50, y: 90, w: 40, h: 20 });
    expect(slotOrigin("t", 100, 100, 40, 20, 10, out)).toEqual({ x: 80, y: 70, w: 40, h: 20 });
    expect(slotOrigin("b", 100, 100, 40, 20, 10, out)).toEqual({ x: 80, y: 110, w: 40, h: 20 });
    for (const slot of SLOTS) {
      const rect = slotOrigin(slot, 100, 100, 40, 20, 10, out);
      // No slot covers the point itself.
      expect(rect.x > 100 || rect.x + rect.w < 100 || rect.y > 100 || rect.y + rect.h < 100, slot).toBe(true);
    }
  });
});

describe("LabelPlacer", () => {
  it("takes the first slot when nothing is in the way", () => {
    const placer = new LabelPlacer();
    placer.reset(1920, 1080, 9, 8);
    expect(placer.place(500, 500, 80, 30, 11, DEFAULT_SLOTS, null)).toBe("r");
    expect(placer.placed).toEqual({ x: 511, y: 485, w: 80, h: 30 });
  });

  it("moves to another slot when the first is taken, and gives up rather than overlap", () => {
    const placer = new LabelPlacer();
    placer.reset(1920, 1080, 9, 8);
    placer.reserve(505, 470, 200, 60);
    expect(placer.place(500, 500, 80, 30, 11, DEFAULT_SLOTS, null)).toBe("l");
    // Boxed in on every side: the caption is not drawn.
    placer.reset(1920, 1080, 9, 8);
    placer.reserve(300, 300, 400, 400);
    expect(placer.place(500, 500, 80, 30, 11, DEFAULT_SLOTS, null)).toBeNull();
  });

  it("stays inside the bounds", () => {
    const placer = new LabelPlacer();
    placer.reset(400, 300, 9, 8);
    // Hard against the right edge: the right-hand slots do not fit.
    expect(placer.place(390, 150, 80, 30, 11, DEFAULT_SLOTS, null)).toBe("l");
    expect(placer.placed.x).toBeGreaterThanOrEqual(8);
    placer.reset(60, 40, 9, 8);
    expect(placer.place(30, 20, 80, 30, 11, DEFAULT_SLOTS, null)).toBeNull();
  });

  it("keeps the slot it had last frame while that slot is still free", () => {
    const placer = new LabelPlacer();
    placer.reset(1920, 1080, 9, 8);
    expect(placer.place(500, 500, 80, 30, 11, DEFAULT_SLOTS, "bl")).toBe("bl");
    placer.reset(1920, 1080, 9, 8);
    placer.reserve(400, 505, 100, 40);
    expect(placer.place(500, 500, 80, 30, 11, DEFAULT_SLOTS, "bl")).toBe("r");
  });

  it("lets a caption sit beside its own star and marker, and beside no one else's", () => {
    const placer = new LabelPlacer();
    placer.reset(1920, 1080, 9, 8);
    const ownStar = placer.reserve(497, 497, 6, 6);
    const ownMarker = placer.reserve(476, 476, 48, 48);
    expect(placer.place(500, 500, 80, 30, 12, ["br"], null)).toBeNull();
    expect(placer.place(500, 500, 80, 30, 12, ["br"], null, ownStar, ownMarker)).toBe("br");
  });

  it("never lets two rectangles come closer than the margin, on 300 random skies", () => {
    const random = generator(1977);
    const placer = new LabelPlacer(8);
    for (let sky = 0; sky < 300; sky += 1) {
      const width = 1280 + Math.floor(random() * 640);
      const height = 720 + Math.floor(random() * 360);
      const margin = 9 * (height / 1080);
      placer.reset(width, height, margin, 8);
      // The three regions of the interface.
      placer.reserve(48, 36, 380, 190);
      placer.reserve(width - 404, 54, 356, height - 98);
      placer.reserve(48, height - 148, width - 544, 118);
      const reserved = 3;
      let placed = 0;
      const stars = 20 + Math.floor(random() * 40);
      for (let i = 0; i < stars; i += 1) {
        // Clustered, as a real sky is: half of the stars fall in the middle third.
        const tight = random() < 0.5;
        const x = tight ? width / 3 + (random() * width) / 3 : random() * width;
        const y = tight ? height / 3 + (random() * height) / 3 : random() * height;
        const w = 60 + random() * 140;
        const h = 28 + random() * 22;
        if (placer.place(x, y, w, h, 11, DEFAULT_SLOTS, null) !== null) placed += 1;
      }
      const rects = placer.snapshot();
      expect(rects.length).toBe(reserved + placed);
      for (let i = reserved; i < rects.length; i += 1) {
        const a = rects[i]!;
        expect(a.x).toBeGreaterThanOrEqual(8);
        expect(a.y).toBeGreaterThanOrEqual(8);
        expect(a.x + a.w).toBeLessThanOrEqual(width - 8);
        expect(a.y + a.h).toBeLessThanOrEqual(height - 8);
        for (let j = 0; j < i; j += 1) {
          // A hair under the margin: the placer compares in 32-bit floats.
          expect(tooClose(a, rects[j]!, margin - 0.01), `sky ${sky}: ${i} against ${j}`).toBe(false);
        }
      }
      expect(placed).toBeGreaterThan(0);
    }
  });
});

describe("slotsToward", () => {
  it("starts with the slot that points the way asked and ends with its opposite", () => {
    expect(slotsToward(0)[0]).toBe("r");
    expect(slotsToward(90)[0]).toBe("t");
    expect(slotsToward(180)[0]).toBe("l");
    expect(slotsToward(-90)[0]).toBe("b");
    expect(slotsToward(45)[0]).toBe("tr");
    expect(slotsToward(350)[0]).toBe("r");
    expect(slotsToward(0)[7]).toBe("l");
    expect(slotsToward(135)[7]).toBe("br");
  });

  it("tries the two slots beside the first before any further round", () => {
    expect(slotsToward(90).slice(0, 3)).toEqual(["t", "tl", "tr"]);
    for (let degrees = -360; degrees <= 720; degrees += 15) {
      const order = slotsToward(degrees);
      expect([...order].sort()).toEqual([...SLOTS].sort());
    }
  });
});
