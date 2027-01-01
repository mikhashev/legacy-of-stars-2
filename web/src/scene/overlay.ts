/**
 * The DOM layer over the canvas: captions and markers (DEMO_PLAN 4.4 and 4.5).
 *
 * `StarMap` and `effects.ts` describe what exists (`caption`, `marker`, by a stable key) and
 * say each frame which of them are in use; `layout` projects their anchors through the
 * camera, places the captions so that no two come within the margin of each other or of a
 * region of the interface, and writes one `transform` per element that moved.
 *
 * A caption that finds no free place is hidden, never forced (4.5): a hidden caption comes
 * back when the camera moves or the star is hovered.
 */
import { type Camera, Vector3 } from "three";
import { DEFAULT_SLOTS, LabelPlacer, type Rect, type Slot, slotsToward } from "./labels";
import { writeWithUnits } from "./units";

/** How much further out a caption looks for a place before it settles for one over a star. */
const FAR_GAP = 2.4;

/** Captions try the left-hand or the right-hand slots, whichever runs toward `inward`. */
const INWARD_RIGHT: readonly Slot[] = ["tr", "br"];
const INWARD_LEFT: readonly Slot[] = ["tl", "bl"];

export interface Caption {
  readonly key: string;
  readonly el: HTMLDivElement;
  /** World position (light-years) the caption belongs to. */
  readonly anchor: Vector3;
  /** Higher is placed earlier; ties go to the smaller `order`. */
  priority: number;
  order: number;
  slots: readonly Slot[];
  /** When set, the caption runs from its anchor toward this world point (4.5). */
  inward: Vector3 | null;
  /**
   * When set, the caption tries first the side of its anchor that faces away from this world
   * point: a fleet's caption keeps to the far side of the fleet from the star it left.
   */
  awayFrom: Vector3 | null;
  /** Distance from the anchor in reference pixels. */
  gap: number;
  /** The marker drawn on the same point, whose reserved square this caption may sit beside. */
  marker: Marker | null;
  /** Index of its own star among the `starPoints` of `layout`, or -1. */
  star: number;
  /**
   * True for a caption that belongs beside its point and nowhere else: an ordinary star's
   * name, a tick's number. One that is false (something in flight, a threat, the selection)
   * may take a place a step further out when the near ones are taken.
   */
  keepsClose: boolean;
  /** Set by its owner each frame it should be drawn. */
  used: boolean;
  /** What `setContent` last wrote, so an unchanged caption costs nothing. */
  signature: string;
  width: number;
  height: number;
  stale: boolean;
  slot: Slot | null;
  /** True while it lies over a star's point for want of any other place. */
  overStar: boolean;
  /** The line from its point to it while it stands a step out; made the first time it is needed. */
  leader: HTMLDivElement | null;
  /** What the leader's transform and width were last set from, so an unmoved one costs nothing. */
  leaderKey: string;
  shown: boolean;
  x: number;
  y: number;
}

export interface Marker {
  readonly key: string;
  readonly el: HTMLDivElement;
  readonly anchor: Vector3;
  /** Half the side, in reference pixels, of the square no caption may enter; 0 for none. */
  reserve: number;
  /** When set, the marker is turned to point from its anchor toward this world point. */
  toward: Vector3 | null;
  used: boolean;
  shown: boolean;
  x: number;
  y: number;
  angle: number;
  /** Index of its reserved square in this frame's placer, or -1. */
  box: number;
}

/** One line of a caption: its text and, optionally, the attributes its element carries. */
export interface CaptionLine {
  text: string;
  /** `name` is the serif first line; `key` the medium-weight lead of a note. */
  role?: "name" | "key";
  verbatim?: boolean;
  testid?: string;
  source?: string;
}

export interface ScreenPoint {
  x: number;
  y: number;
  visible: boolean;
}

export class Overlay {
  readonly layer: HTMLDivElement;
  private readonly captions = new Map<string, Caption>();
  private readonly markers = new Map<string, Marker>();
  /** The captions in placement order; rebuilt only when one is added or removed. */
  private order: Caption[] = [];
  private readonly placer = new LabelPlacer(256);
  private readonly projected = new Vector3();
  private readonly point: ScreenPoint = { x: 0, y: 0, visible: false };
  private width = 1;
  private height = 1;
  private unit = 1;
  private placedCount = 0;
  /** The placer's indices of the stars' squares this frame: Sol's first, then the rest. */
  private starBase = -1;
  private starEnd = -1;

  constructor(host: HTMLElement) {
    this.layer = document.createElement("div");
    // `star-map-labels` is the name the page has always known this layer by.
    this.layer.className = "scene-layer star-map-labels";
    host.appendChild(this.layer);
  }

  /* ------------------------------------------------------------ elements */

  caption(key: string, className: string): Caption {
    const existing = this.captions.get(key);
    if (existing) return existing;
    const el = document.createElement("div");
    el.className = `scene-caption ${className}`;
    el.dataset["scene"] = "caption";
    el.dataset["shown"] = "false";
    this.layer.appendChild(el);
    const caption: Caption = {
      key,
      el,
      anchor: new Vector3(),
      priority: 0,
      order: 0,
      slots: DEFAULT_SLOTS,
      inward: null,
      awayFrom: null,
      gap: 11,
      marker: null,
      star: -1,
      keepsClose: false,
      used: false,
      signature: "",
      width: 0,
      height: 0,
      stale: true,
      slot: null,
      overStar: false,
      leader: null,
      leaderKey: "",
      shown: false,
      x: Number.NaN,
      y: Number.NaN,
    };
    this.captions.set(key, caption);
    this.order.push(caption);
    return caption;
  }

  marker(key: string, className: string, html = ""): Marker {
    const existing = this.markers.get(key);
    if (existing) return existing;
    const el = document.createElement("div");
    el.className = `scene-marker ${className}`;
    el.dataset["scene"] = "marker";
    el.dataset["shown"] = "false";
    if (html) el.innerHTML = html;
    this.layer.appendChild(el);
    const marker: Marker = {
      key,
      el,
      anchor: new Vector3(),
      reserve: 0,
      toward: null,
      used: false,
      shown: false,
      x: Number.NaN,
      y: Number.NaN,
      angle: Number.NaN,
      box: -1,
    };
    this.markers.set(key, marker);
    return marker;
  }

  /** Writes a caption's lines; a no-op when they are what it already shows. */
  setContent(caption: Caption, lines: readonly CaptionLine[]): void {
    let signature = "";
    for (const line of lines) {
      signature += `${line.role ?? ""}|${line.verbatim ? "v" : ""}|${line.testid ?? ""}|${line.source ?? ""}|${line.text}\n`;
    }
    if (signature === caption.signature) return;
    caption.signature = signature;
    caption.el.textContent = "";
    for (const line of lines) {
      const span = document.createElement("span");
      span.className =
        line.role === "name" ? "scene-caption-name" : line.role === "key" ? "scene-caption-line scene-caption-key" : "scene-caption-line";
      if (line.role === "name") span.textContent = line.text;
      else writeWithUnits(span, line.text);
      if (line.verbatim) span.dataset["verbatim"] = "";
      if (line.testid) span.dataset["testid"] = line.testid;
      if (line.source) span.dataset["source"] = line.source;
      caption.el.appendChild(span);
    }
    caption.stale = true;
  }

  /** Removes every caption and marker whose key the caller no longer knows. */
  prune(keep: (key: string) => boolean): void {
    let removed = false;
    for (const [key, caption] of this.captions) {
      if (keep(key)) continue;
      caption.el.remove();
      caption.leader?.remove();
      this.captions.delete(key);
      removed = true;
    }
    if (removed) this.order = this.order.filter((caption) => this.captions.has(caption.key));
    for (const [key, marker] of this.markers) {
      if (keep(key)) continue;
      marker.el.remove();
      this.markers.delete(key);
    }
  }

  /** Text, fonts or the scale changed: every caption is measured again at the next layout. */
  invalidateSizes(): void {
    for (const caption of this.captions.values()) caption.stale = true;
  }

  /** Before the owners mark what is in use this frame. */
  beginFrame(): void {
    for (const caption of this.captions.values()) caption.used = false;
    for (const marker of this.markers.values()) marker.used = false;
  }

  /* ------------------------------------------------------------ layout */

  /** Screen position, in CSS pixels of the layer, of a world point; reuses one object. */
  project(world: Vector3, camera: Camera): ScreenPoint {
    this.projected.copy(world).project(camera);
    this.point.x = (this.projected.x * 0.5 + 0.5) * this.width;
    this.point.y = (-this.projected.y * 0.5 + 0.5) * this.height;
    this.point.visible = this.projected.z > -1 && this.projected.z < 1;
    return this.point;
  }

  /**
   * One frame of the layer. `regions` are the rectangles of the interface, in the layer's own
   * pixels; `starPoints` holds, for each star on screen and Sol first, its x, its y and the
   * half-width in reference pixels of the square an ordinary caption keeps clear of.
   */
  layout(
    camera: Camera,
    width: number,
    height: number,
    unit: number,
    regions: readonly Rect[],
    starPoints: Float32Array,
    starCount: number,
  ): void {
    this.width = width;
    this.height = height;
    this.unit = unit;
    const margin = 9 * unit;
    this.placer.reset(width, height, margin, 8 * unit);

    for (const marker of this.markers.values()) this.layoutMarker(marker, camera);
    for (const region of regions) this.placer.reserve(region.x, region.y, region.w, region.h);
    // A caption may sit beside its own star but not on top of another one: a star under a
    // plate would be data hidden by a label.
    const clearance = 2 * unit;
    this.starBase = -1;
    this.starEnd = -1;
    for (let i = 0; i < starCount; i += 1) {
      const dot = starPoints[i * 3 + 2]! * unit;
      const index = this.placer.reserve(starPoints[i * 3]! - dot, starPoints[i * 3 + 1]! - dot, dot * 2, dot * 2, clearance);
      if (i === 0) this.starBase = index;
      this.starEnd = index + 1;
    }

    this.order.sort(byPlacementOrder);
    this.placedCount = 0;
    for (const caption of this.order) this.layoutCaption(caption, camera);
  }

  private layoutMarker(marker: Marker, camera: Camera): void {
    marker.box = -1;
    if (!marker.used) {
      this.show(marker, false);
      return;
    }
    const at = this.project(marker.anchor, camera);
    const inside = at.visible && at.x > -40 && at.y > -40 && at.x < this.width + 40 && at.y < this.height + 40;
    if (!inside) {
      this.show(marker, false);
      return;
    }
    const x = Math.round(at.x * 2) / 2;
    const y = Math.round(at.y * 2) / 2;
    let angle = 0;
    if (marker.toward) {
      const to = this.project(marker.toward, camera);
      angle = Math.round((Math.atan2(to.y - y, to.x - x) * 180) / Math.PI);
    }
    if (x !== marker.x || y !== marker.y || angle !== marker.angle) {
      marker.x = x;
      marker.y = y;
      marker.angle = angle;
      marker.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${angle}deg)`;
    }
    this.show(marker, true);
    if (marker.reserve > 0) {
      const half = marker.reserve * this.unit;
      marker.box = this.placer.reserve(x - half, y - half, half * 2, half * 2);
    }
  }

  private layoutCaption(caption: Caption, camera: Camera): void {
    if (!caption.used) {
      this.show(caption, false);
      this.layLeader(caption, false, 0, 0);
      caption.slot = null;
      return;
    }
    if (caption.stale) {
      caption.width = caption.el.offsetWidth;
      caption.height = caption.el.offsetHeight;
      caption.stale = false;
    }
    const at = this.project(caption.anchor, camera);
    if (!at.visible || caption.width === 0) {
      this.show(caption, false);
      this.layLeader(caption, false, 0, 0);
      caption.slot = null;
      return;
    }
    const ax = at.x;
    const ay = at.y;
    let slots = caption.slots;
    if (caption.inward) {
      const to = this.project(caption.inward, camera);
      slots = to.x >= ax ? INWARD_RIGHT : INWARD_LEFT;
    } else if (caption.awayFrom) {
      const from = this.project(caption.awayFrom, camera);
      // Screen y runs down; the slots are named with up as up.
      slots = slotsToward((Math.atan2(from.y - ay, ax - from.x) * 180) / Math.PI);
    }
    const gap = caption.gap * this.unit;
    const ownStar = caption.star >= 0 && this.starBase >= 0 ? this.starBase + caption.star : -1;
    const ownMarker = caption.marker ? caption.marker.box : -1;
    // Every caption looks first for a place beside its point and clear of every star. What it
    // gives up next depends on what it is. Something in flight, a threat or the selection
    // would sooner stand a step further out, on a leader line, than lie on a star. A star's
    // own name would sooner touch a neighbour's light than leave its star, and goes out on
    // a leader only when there is no place beside it at all. Nothing is dropped while any of
    // the four has room; the nearest stars stand in a crowd, and a star without its name is
    // worse than a name that is not where one would first look.
    const far = gap * FAR_GAP;
    const from = this.starBase + 1;
    const to = this.starEnd;
    const stars = this.starBase >= 0;
    let slot = this.placer.place(ax, ay, caption.width, caption.height, gap, slots, caption.slot, ownStar, ownMarker);
    let overStar = false;
    let onLeader = false;
    if (slot === null && stars) {
      if (caption.keepsClose) {
        slot = this.placer.place(ax, ay, caption.width, caption.height, gap, slots, caption.slot, ownStar, ownMarker, from, to);
        overStar = slot !== null;
        if (slot === null) {
          slot = this.placer.place(ax, ay, caption.width, caption.height, far, slots, caption.slot, ownStar, ownMarker);
          onLeader = slot !== null;
        }
      } else {
        slot = this.placer.place(ax, ay, caption.width, caption.height, far, slots, caption.slot, ownStar, ownMarker);
        onLeader = slot !== null;
        if (slot === null) {
          slot = this.placer.place(ax, ay, caption.width, caption.height, gap, slots, caption.slot, ownStar, ownMarker, from, to);
          overStar = slot !== null;
        }
      }
      if (slot === null) {
        slot = this.placer.place(ax, ay, caption.width, caption.height, far, slots, caption.slot, ownStar, ownMarker, from, to);
        overStar = slot !== null;
        onLeader = slot !== null;
      }
    }
    this.layLeader(caption, onLeader, ax, ay);
    // Over a star the ordinary plate cannot hold the contrast, so the caption gets the denser one.
    if (overStar !== caption.overStar) {
      caption.overStar = overStar;
      if (overStar) caption.el.dataset["ground"] = "star";
      else delete caption.el.dataset["ground"];
    }
    caption.slot = slot;
    if (slot === null) {
      this.show(caption, false);
      return;
    }
    const x = Math.round(this.placer.placed.x);
    const y = Math.round(this.placer.placed.y);
    if (x !== caption.x || y !== caption.y) {
      caption.x = x;
      caption.y = y;
      caption.el.style.transform = `translate(${x}px, ${y}px)`;
    }
    this.show(caption, true);
    this.placedCount += 1;
  }

  /**
   * The leader of a caption that stands a step out from its point: a hairline from a little
   * way off the point to the nearest part of the caption, so that it is plain whose it is.
   * Called after a place was taken, so `placer.placed` is the caption's rectangle.
   */
  private layLeader(caption: Caption, wanted: boolean, ax: number, ay: number): void {
    if (!wanted) {
      if (caption.leaderKey !== "") {
        caption.leaderKey = "";
        if (caption.leader) caption.leader.dataset["shown"] = "false";
      }
      return;
    }
    const rect = this.placer.placed;
    const nx = Math.min(Math.max(ax, rect.x), rect.x + rect.w);
    const ny = Math.min(Math.max(ay, rect.y), rect.y + rect.h);
    const reach = Math.hypot(nx - ax, ny - ay);
    const clear = Math.min(reach, 7 * this.unit);
    const length = Math.round(reach - clear - 3 * this.unit);
    const angle = Math.round((Math.atan2(ny - ay, nx - ax) * 180) / Math.PI);
    const x = reach === 0 ? ax : Math.round(ax + ((nx - ax) / reach) * clear);
    const y = reach === 0 ? ay : Math.round(ay + ((ny - ay) / reach) * clear);
    const key = length < 4 ? "" : `${x},${y},${length},${angle}`;
    if (key === caption.leaderKey) return;
    caption.leaderKey = key;
    if (key === "") {
      if (caption.leader) caption.leader.dataset["shown"] = "false";
      return;
    }
    if (!caption.leader) {
      caption.leader = document.createElement("div");
      caption.leader.className = "scene-leader";
      caption.leader.dataset["scene"] = "leader";
      caption.leader.dataset["tone"] = caption.el.classList.contains("scene-note-threat")
        ? "threat"
        : caption.el.classList.contains("scene-note-ours")
          ? "ours"
          : "ink";
      this.layer.appendChild(caption.leader);
    }
    caption.leader.style.width = `${length}px`;
    caption.leader.style.transform = `translate(${x}px, ${y}px) rotate(${angle}deg)`;
    caption.leader.dataset["shown"] = "true";
  }

  private show(item: Caption | Marker, shown: boolean): void {
    if (item.shown === shown) return;
    item.shown = shown;
    item.el.dataset["shown"] = shown ? "true" : "false";
  }

  /** True when a world point falls inside the layer, `margin` pixels from every edge. */
  onScreen(world: Vector3, camera: Camera, margin: number): boolean {
    const at = this.project(world, camera);
    return at.visible && at.x >= margin && at.y >= margin && at.x <= this.width - margin && at.y <= this.height - margin;
  }

  /** Captions drawn in the last layout. */
  get placed(): number {
    return this.placedCount;
  }

  dispose(): void {
    this.captions.clear();
    this.markers.clear();
    this.order = [];
    this.layer.remove();
  }
}

function byPlacementOrder(a: Caption, b: Caption): number {
  return b.priority - a.priority || a.order - b.order;
}
