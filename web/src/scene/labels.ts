/**
 * Where a caption goes (DEMO_PLAN 4.5). Pure arithmetic on rectangles: no DOM, no Three.js,
 * so `tests/unit/scene/labels.test.ts` can prove the one property that matters - no two
 * placed rectangles come closer than the margin - on thousands of random skies.
 *
 * A caption tries its slots in order around its point and takes the first that is inside
 * the bounds and clear of everything placed before it. One that finds no slot is not drawn;
 * nothing is ever forced into place. The placer keeps its rectangles in one typed array and
 * allocates nothing per frame.
 */

/** The eight places a caption can sit around its point. */
export const SLOTS = ["r", "l", "tr", "br", "tl", "bl", "t", "b"] as const;
export type Slot = (typeof SLOTS)[number];

/** The order a star's caption tries them in (DEMO_PLAN 4.5). */
export const DEFAULT_SLOTS: readonly Slot[] = SLOTS;

/** The eight slots in order round the clock, from the right, counter-clockwise. */
const AROUND: readonly Slot[] = ["r", "tr", "t", "tl", "l", "bl", "b", "br"];

/** For each of the eight directions, the slots from the one that points that way round to its opposite. */
const TOWARD: readonly (readonly Slot[])[] = AROUND.map((_, outward) => {
  const order: Slot[] = [AROUND[outward]!];
  for (let step = 1; step <= 4; step += 1) {
    order.push(AROUND[(outward + step) % 8]!);
    if (step < 4) order.push(AROUND[(outward + 8 - step) % 8]!);
  }
  return order;
});

/**
 * The slots in the order a caption tries them when it should lie toward a direction:
 * `degrees` is measured from the right, counter-clockwise, so 90 is straight up. The slot
 * that points that way comes first, then the two beside it, and so on round to its opposite.
 */
export function slotsToward(degrees: number): readonly Slot[] {
  const angle = ((degrees % 360) + 360) % 360;
  return TOWARD[Math.round(angle / 45) % 8]!;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Top-left corner of a `w` x `h` caption in `slot` around the point, `gap` pixels away. */
export function slotOrigin(slot: Slot, x: number, y: number, w: number, h: number, gap: number, out: Rect): Rect {
  out.w = w;
  out.h = h;
  switch (slot) {
    case "r":
      out.x = x + gap;
      out.y = y - h / 2;
      break;
    case "l":
      out.x = x - gap - w;
      out.y = y - h / 2;
      break;
    case "t":
      out.x = x - w / 2;
      out.y = y - gap - h;
      break;
    case "b":
      out.x = x - w / 2;
      out.y = y + gap;
      break;
    case "tr":
      out.x = x + gap * 0.8;
      out.y = y - gap * 0.6 - h;
      break;
    case "br":
      out.x = x + gap * 0.8;
      out.y = y + gap * 0.6;
      break;
    case "tl":
      out.x = x - gap * 0.8 - w;
      out.y = y - gap * 0.6 - h;
      break;
    case "bl":
      out.x = x - gap * 0.8 - w;
      out.y = y + gap * 0.6;
      break;
  }
  return out;
}

/** Floats kept per rectangle: x, y, width, height and its own margin. */
const STRIDE = 5;

export class LabelPlacer {
  private rects: Float32Array;
  private count = 0;
  private width = 0;
  private height = 0;
  private margin = 9;
  private edge = 8;
  private readonly probe: Rect = { x: 0, y: 0, w: 0, h: 0 };
  /** The rectangle of the last successful `place`. */
  readonly placed: Rect = { x: 0, y: 0, w: 0, h: 0 };

  constructor(capacity = 256) {
    this.rects = new Float32Array(capacity * STRIDE);
  }

  /** Starts a frame: nothing placed, the bounds and the margin of this viewport. */
  reset(width: number, height: number, margin: number, edge: number): void {
    this.count = 0;
    this.width = width;
    this.height = height;
    this.margin = margin;
    this.edge = edge;
  }

  /**
   * A rectangle nothing may come near: a region of the interface, a marker, a star. Returns
   * its index, which the one caption that belongs to it passes to `place` as `own`. `margin`
   * is how near a caption may come to this one rectangle when that is less than the frame's
   * margin: a caption keeps its distance from another caption, but may pass close by a star.
   */
  reserve(x: number, y: number, w: number, h: number, margin = this.margin): number {
    if (this.count * STRIDE >= this.rects.length) {
      const grown = new Float32Array(this.rects.length * 2);
      grown.set(this.rects);
      this.rects = grown;
    }
    const at = this.count * STRIDE;
    this.rects[at] = x;
    this.rects[at + 1] = y;
    this.rects[at + 2] = w;
    this.rects[at + 3] = h;
    this.rects[at + 4] = Math.min(margin, this.margin);
    this.count += 1;
    return this.count - 1;
  }

  private free(rect: Rect, ownA: number, ownB: number, skipFrom: number, skipTo: number): boolean {
    if (rect.x < this.edge || rect.y < this.edge) return false;
    if (rect.x + rect.w > this.width - this.edge || rect.y + rect.h > this.height - this.edge) return false;
    for (let i = 0; i < this.count; i += 1) {
      if (i === ownA || i === ownB || (i >= skipFrom && i < skipTo)) continue;
      const at = i * STRIDE;
      const bx = this.rects[at]!;
      const by = this.rects[at + 1]!;
      const bw = this.rects[at + 2]!;
      const bh = this.rects[at + 3]!;
      const m = this.rects[at + 4]!;
      if (!(rect.x + rect.w + m <= bx || bx + bw + m <= rect.x || rect.y + rect.h + m <= by || by + bh + m <= rect.y)) {
        return false;
      }
    }
    return true;
  }

  /**
   * Places one caption and reserves its rectangle. `previous` is the slot it had last frame,
   * tried first so a caption does not hop between two free slots while the camera drifts.
   * `ownA` and `ownB` are reserved rectangles the caption may come near because they are its
   * own point (its star, its marker); its `gap` is what keeps it off them. `skipFrom` to
   * `skipTo` is a run of reserved rectangles this caption does not have to clear at all.
   * Returns the slot taken (its rectangle is in `placed`), or null when none is free.
   */
  place(
    x: number,
    y: number,
    w: number,
    h: number,
    gap: number,
    slots: readonly Slot[],
    previous: Slot | null,
    ownA = -1,
    ownB = -1,
    skipFrom = 0,
    skipTo = 0,
  ): Slot | null {
    if (previous !== null && slots.includes(previous)) {
      slotOrigin(previous, x, y, w, h, gap, this.probe);
      if (this.free(this.probe, ownA, ownB, skipFrom, skipTo)) return this.take(previous);
    }
    for (const slot of slots) {
      if (slot === previous) continue;
      slotOrigin(slot, x, y, w, h, gap, this.probe);
      if (this.free(this.probe, ownA, ownB, skipFrom, skipTo)) return this.take(slot);
    }
    return null;
  }

  private take(slot: Slot): Slot {
    this.placed.x = this.probe.x;
    this.placed.y = this.probe.y;
    this.placed.w = this.probe.w;
    this.placed.h = this.probe.h;
    this.reserve(this.probe.x, this.probe.y, this.probe.w, this.probe.h);
    return slot;
  }

  /** How many rectangles are held: a mark to `rewind` to after a trial placement. */
  get size(): number {
    return this.count;
  }

  /** Forgets every rectangle after the first `size`: a trial placement undone. */
  rewind(size: number): void {
    this.count = Math.min(this.count, Math.max(0, size));
  }

  /** True when the rectangle is inside the bounds and clear of everything held. */
  fits(x: number, y: number, w: number, h: number): boolean {
    this.probe.x = x;
    this.probe.y = y;
    this.probe.w = w;
    this.probe.h = h;
    return this.free(this.probe, -1, -1, 0, 0);
  }

  /** Every rectangle placed or reserved so far, for the tests. */
  snapshot(): Rect[] {
    const out: Rect[] = [];
    for (let i = 0; i < this.count; i += 1) {
      const at = i * STRIDE;
      out.push({ x: this.rects[at]!, y: this.rects[at + 1]!, w: this.rects[at + 2]!, h: this.rects[at + 3]! });
    }
    return out;
  }
}
