/**
 * The Home view (DEMO_PLAN 3.5): the Solar System as the same board at a second zoom level.
 * One orbit circle per body at its semi-major axis, on a logarithmic scale that says it is
 * one; each body labelled with its name, its distance and its light time; a body selectable,
 * and nothing more. No Sites, no Works, and no position of a body on its orbit: that needs
 * ephemerides and is not claimed, so a label hangs on a spoke, never on a dot.
 *
 * Another star opens in the same drawing, with the planets astronomers had found by the
 * year of the game (`exoplanets.ts`), on a scale of its own.
 *
 * It is a drawing over the sky, centred on the Sun the scene already draws: an SVG for the
 * orbits and the same captions-on-plates as the rest of the map for the words.
 */
import { starName, t } from "../../i18n/index";
import { LabelPlacer, type Rect, slotsToward } from "../labels";
import { drawableBodies } from "./bodies";
import { ARCHIVE_YEAR, planetsKnownBy } from "./exoplanets";
import { type Duration, duration, lightSeconds, orbitRadius, rangeOf } from "./scale";
import { writeWithUnits } from "../units";

const SVG_NS = "http://www.w3.org/2000/svg";
/** Rim of the drawing as a share of the shorter side of the free part of the view, at most. */
const RIM_SHARE = 0.34;
/** The widest the title's lines run, in reference pixels: a measure that reads, and fits beside a hint. */
const TITLE_MEASURE = 560;
/** The least the rim shrinks to in a narrow view, in reference pixels. */
const MIN_RIM = 70;
/**
 * Bearing of the first body's spoke, in degrees from the right, and the step to the next:
 * nine spokes around the clock with none pointing straight down, where the title is.
 */
const FIRST_BEARING = 130;
const BEARING_STEP = -40;
/** How far, in degrees, the spokes may turn together to keep every label clear of the interface. */
const TURNS = [0, 20, -20, 10, -10, 30, -30, 40, -40] as const;
/** How far one spoke may then swing on its own, nearest first, when its label still has no room. */
const SWINGS = [0, 15, -15, 30, -30, 45, -45, 60, -60, 80, -80, 100, -100, 125, -125, 150, -150, 180] as const;
/** How far past its orbit a spoke runs before its label, in reference pixels. */
const SPOKE_PAST_RIM = 26;

/** One thing with an orbit: a body of the Solar System, or a known planet of another star. */
interface Orbiter {
  id: string;
  semiMajorAxisAu: number;
  earthRangeAu: { nearest: number; farthest: number } | null;
  found?: { letter: string; year: number; disputed: boolean };
}

interface BodyVisual {
  body: Orbiter;
  bearing: number;
  orbit: SVGCircleElement;
  spoke: SVGLineElement;
  label: HTMLDivElement;
  width: number;
  height: number;
}

export class HomeView {
  readonly root: HTMLDivElement;
  private readonly svg: SVGSVGElement;
  private readonly title: HTMLDivElement;
  private readonly back: HTMLButtonElement;
  private visuals: BodyVisual[] = [];
  /** The star the drawing is about, `null` for the Sun, and the year its planets are known by. */
  private star: string | null = null;
  private year = 0;
  private range = rangeOf([]);
  private readonly placer = new LabelPlacer(32);
  private selected: string | null = null;
  private shown = false;
  private stale = true;
  private titleWidth = 0;
  private titleHeight = 0;
  /** The width the title was last given to wrap in. */
  private titleRoom = 0;
  /** The turn of the spokes that placed the most labels last frame. */
  private turn = 0;
  /** The largest label, which sets how large the drawing may be. */
  private labelWidth = 0;
  private labelHeight = 0;

  constructor(layer: HTMLElement) {
    this.root = document.createElement("div");
    this.root.className = "scene-home";
    this.root.dataset["on"] = "false";
    this.svg = document.createElementNS(SVG_NS, "svg");
    this.svg.setAttribute("aria-hidden", "true");
    this.root.appendChild(this.svg);

    this.title = document.createElement("div");
    this.title.className = "scene-caption scene-home-title";
    this.title.dataset["testid"] = "home-title";
    this.root.appendChild(this.title);

    this.back = document.createElement("button");
    this.back.type = "button";
    this.back.className = "scene-home-back";
    this.back.dataset["testid"] = "home-back";
    this.back.addEventListener("click", (event) => {
      event.stopPropagation();
      this.onBack();
    });

    layer.appendChild(this.root);
    this.build(drawableBodies());
  }

  /**
   * Says whose system is drawn: the Sun's (`null`), or the planets of `star` known by `year`.
   * Called with every state, so a planet found between two generations appears by itself.
   */
  setSubject(star: string | null, year: number): void {
    const before = this.visuals.map((visual) => visual.body.id).join();
    if (star === null) {
      if (this.star === null) return;
      this.star = null;
      this.selected = null;
      this.build(drawableBodies());
      return;
    }
    const planets = planetsKnownBy(star, year);
    const same = star === this.star && before === planets.map((planet) => planet.letter).join();
    if (same && year === this.year) return;
    this.year = year;
    if (same) {
      this.relabel();
      return;
    }
    this.star = star;
    this.selected = null;
    this.build(
      planets.map((planet) => ({ id: planet.letter, semiMajorAxisAu: planet.au, earthRangeAu: null, found: planet })),
    );
  }

  /** Draws the orbits and labels of `bodies` in place of whatever was drawn. */
  private build(bodies: readonly Orbiter[]): void {
    for (const visual of this.visuals) {
      visual.orbit.remove();
      visual.spoke.remove();
      visual.label.remove();
    }
    this.visuals = [];
    this.turn = 0;
    this.range = rangeOf(this.star === null ? [] : bodies.map((body) => body.semiMajorAxisAu));
    this.root.dataset["star"] = this.star ?? "";
    // The Solar System's nine spokes keep their step; fewer planets spread round the clock.
    const step = this.star === null ? BEARING_STEP : -360 / Math.max(3, bodies.length + 1);
    bodies.forEach((body, i) => {
      const orbit = document.createElementNS(SVG_NS, "circle");
      orbit.setAttribute("class", "scene-home-orbit");
      const spoke = document.createElementNS(SVG_NS, "line");
      spoke.setAttribute("class", "scene-home-spoke");
      this.svg.append(orbit, spoke);

      const label = document.createElement("div");
      label.className = "scene-caption scene-home-body";
      label.dataset["testid"] = "home-body";
      label.dataset["body"] = body.id;
      label.dataset["au"] = String(Math.round(body.semiMajorAxisAu * 10000) / 10000);
      label.dataset["lightSeconds"] = String(Math.round(lightSeconds(body.semiMajorAxisAu) * 10) / 10);
      label.addEventListener("click", (event) => {
        event.stopPropagation();
        this.select(this.selected === body.id ? null : body.id);
      });
      this.root.appendChild(label);
      this.visuals.push({ body, bearing: FIRST_BEARING + step * i, orbit, spoke, label, width: 0, height: 0 });
    });

    this.relabel();
    this.onChange();
  }

  /** A light time in words: "8 min 19 s", «8 мин 19 с». */
  private time(seconds: number): string {
    const value: Duration = duration(seconds);
    if (value.unit === "seconds") return t("scene.home.time.s", { s: value.seconds });
    if (value.unit === "minutes") return t("scene.home.time.ms", { m: value.minutes, s: value.seconds });
    return t("scene.home.time.hm", { h: value.hours, m: value.minutes });
  }

  /** Writes every word of the view again: at construction, on selection, on a language change. */
  relabel(): void {
    this.title.textContent = "";
    const unit = t("scene.home.unit", { time: this.time(lightSeconds(1)) });
    const star = this.star === null ? null : starName(this.star);
    const head =
      star === null
        ? [t("scene.home.title"), t("scene.home.note"), unit]
        : this.visuals.length === 0
          ? [star.text, t("scene.system.none", { year: this.year })]
          : [star.text, t("scene.system.known", { year: this.year, count: this.visuals.length }), t("scene.system.note"), unit];
    if (star !== null && this.year > ARCHIVE_YEAR) head.push(t("scene.system.archive", { year: ARCHIVE_YEAR }));
    for (const text of head) {
      const line = document.createElement("span");
      line.className = this.title.childElementCount === 0 ? "scene-caption-name" : "scene-caption-line";
      if (star?.verbatim && this.title.childElementCount === 0) line.dataset["verbatim"] = "";
      writeWithUnits(line, text);
      this.title.appendChild(line);
    }
    this.back.textContent = t("scene.home.back");
    this.title.appendChild(this.back);

    for (const visual of this.visuals) {
      const { body, label } = visual;
      const isSelected = body.id === this.selected;
      label.textContent = "";
      const light = t("scene.home.light", { time: this.time(lightSeconds(body.semiMajorAxisAu)) });
      const lines =
        body.found && star
          ? [
              t("scene.system.planet", { star: star.text, letter: body.found.letter }),
              t("scene.system.distance", { au: body.semiMajorAxisAu }),
              light,
              t(body.found.disputed ? "scene.system.found_disputed" : "scene.system.found", { year: body.found.year }),
            ]
          : [t(`scene.home.body.${body.id}`), t("scene.home.distance", { au: body.semiMajorAxisAu }), light];
      const range = body.earthRangeAu;
      if (isSelected && range) {
        lines.push(
          t("scene.home.from_earth", { near: range.nearest, far: range.farthest }),
          t("scene.home.from_earth_light", {
            near_time: this.time(lightSeconds(range.nearest)),
            far_time: this.time(lightSeconds(range.farthest)),
          }),
        );
      }
      lines.forEach((text, i) => {
        const line = document.createElement("span");
        line.className = i === 0 ? "scene-caption-name" : "scene-caption-line";
        writeWithUnits(line, text);
        label.appendChild(line);
      });
      label.dataset["selected"] = isSelected ? "true" : "false";
      visual.orbit.dataset["selected"] = isSelected ? "true" : "false";
      visual.spoke.dataset["selected"] = isSelected ? "true" : "false";
    }
    this.stale = true;
  }

  /** Marks one body (or none) as selected: its orbit is drawn in ink and its label says more. */
  select(id: string | null): void {
    if (this.selected === id) return;
    this.selected = id;
    this.relabel();
    this.onChange();
  }

  /** Set by the map: the way back to the stars was pressed. */
  onBack: () => void = () => {};

  /** Set by the map so that a selection asks for a frame. */
  onChange: () => void = () => {};

  /** Sizes are measured again at the next layout: the fonts or the scale changed. */
  invalidate(): void {
    this.stale = true;
  }

  setVisible(on: boolean): void {
    if (this.shown === on) return;
    this.shown = on;
    this.root.dataset["on"] = on ? "true" : "false";
  }

  /**
   * Lays the drawing out around the Sun at (`cx`, `cy`). `free` is the part of the
   * `width` x `height` view the interface leaves clear: the title sits along its foot, and
   * the drawing is as large as lets every label fit inside it. `regions` are the rectangles
   * of the interface; no label goes under one.
   */
  layout(cx: number, cy: number, free: Rect, width: number, height: number, unit: number, regions: readonly Rect[]): void {
    if (!this.shown) return;
    const titleRoom = Math.round(Math.min(free.w - 32 * unit, TITLE_MEASURE * unit));
    if (titleRoom !== this.titleRoom) {
      this.titleRoom = titleRoom;
      this.title.style.maxWidth = `${titleRoom}px`;
      this.stale = true;
    }
    if (this.stale) {
      this.titleWidth = this.title.offsetWidth;
      this.titleHeight = this.title.offsetHeight;
      this.labelWidth = 0;
      this.labelHeight = 0;
      for (const visual of this.visuals) {
        visual.width = visual.label.offsetWidth;
        visual.height = visual.label.offsetHeight;
        // The selected label says more and is larger; it must not resize the drawing.
        if (visual.body.id === this.selected) continue;
        this.labelWidth = Math.max(this.labelWidth, visual.width);
        this.labelHeight = Math.max(this.labelHeight, visual.height);
      }
      this.stale = false;
    }
    this.svg.setAttribute("width", String(width));
    this.svg.setAttribute("height", String(height));
    this.svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

    this.placer.reset(width, height, 9 * unit, 8 * unit);
    for (const region of regions) this.placer.reserve(region.x, region.y, region.w, region.h);

    // The title goes along the foot of the free part of the view, in the middle or to a
    // side, or along its head when the interface has the foot: the first place that is clear.
    const inset = 14 * unit;
    const middle = free.x + free.w / 2 - this.titleWidth / 2;
    const right = free.x + free.w - this.titleWidth - inset;
    const left = free.x + inset;
    const foot = Math.round(free.y + free.h - this.titleHeight - inset);
    const head = Math.round(free.y + inset);
    let titleX = Math.round(middle);
    let titleY = foot;
    for (const [x, y] of [[middle, foot], [right, foot], [left, foot], [middle, head], [right, head], [left, head]] as const) {
      if (!this.placer.fits(x, y, this.titleWidth, this.titleHeight)) continue;
      titleX = Math.round(x);
      titleY = y;
      break;
    }
    const atFoot = titleY === foot;
    this.title.style.transform = `translate(${titleX}px, ${titleY}px)`;
    this.title.dataset["shown"] = "true";
    this.placer.reserve(titleX, titleY, this.titleWidth, this.titleHeight);

    // As large as leaves a label's width beside it and a label's height above and below it.
    const past = (SPOKE_PAST_RIM + 8 + 12) * unit;
    const across = Math.min(cx - free.x, free.x + free.w - cx) - this.labelWidth - past;
    const ceiling = atFoot ? free.y : titleY + this.titleHeight;
    const floor = atFoot ? titleY : free.y + free.h;
    const down = Math.min(cy - ceiling, floor - cy) - this.labelHeight - past;
    const rim = Math.max(MIN_RIM * unit, Math.min(RIM_SHARE * Math.min(free.w, free.h), across, down));
    const reach = rim + SPOKE_PAST_RIM * unit;

    // The spokes turn as one until every label has a place clear of the interface: the turn
    // that served last frame is tried first, so the drawing does not swing while the camera drifts.
    const held = this.placer.size;
    let best = this.turn;
    let bestPlaced = -1;
    for (let i = -1; i < TURNS.length; i += 1) {
      const turn = i < 0 ? this.turn : TURNS[i]!;
      this.placer.rewind(held);
      let placed = 0;
      for (const visual of this.visuals) {
        const angle = ((visual.bearing + turn) * Math.PI) / 180;
        const x = cx + Math.cos(angle) * reach;
        const y = cy - Math.sin(angle) * reach;
        if (this.placer.place(x, y, visual.width, visual.height, 8 * unit, slotsToward(visual.bearing + turn), null) !== null) placed += 1;
      }
      if (placed > bestPlaced) {
        bestPlaced = placed;
        best = turn;
      }
      if (placed === this.visuals.length) break;
    }
    this.turn = best;
    this.placer.rewind(held);

    for (const visual of this.visuals) {
      const radius = orbitRadius(visual.body.semiMajorAxisAu, this.range.inner, this.range.outer) * rim;
      visual.orbit.setAttribute("cx", cx.toFixed(1));
      visual.orbit.setAttribute("cy", cy.toFixed(1));
      visual.orbit.setAttribute("r", radius.toFixed(1));
      // A spoke marks no place on its orbit, so one whose label has no room where the set
      // points it swings on its own to the nearest bearing that has.
      let slot = null;
      let x1 = cx;
      let y1 = cy;
      let x2 = cx;
      let y2 = cy;
      for (const swing of SWINGS) {
        const bearing = visual.bearing + best + swing;
        const angle = (bearing * Math.PI) / 180;
        x1 = cx + Math.cos(angle) * radius;
        y1 = cy - Math.sin(angle) * radius;
        x2 = cx + Math.cos(angle) * reach;
        y2 = cy - Math.sin(angle) * reach;
        slot = this.placer.place(x2, y2, visual.width, visual.height, 8 * unit, slotsToward(bearing), null);
        if (slot !== null) break;
      }
      visual.spoke.setAttribute("x1", x1.toFixed(1));
      visual.spoke.setAttribute("y1", y1.toFixed(1));
      visual.spoke.setAttribute("x2", x2.toFixed(1));
      visual.spoke.setAttribute("y2", y2.toFixed(1));
      visual.spoke.dataset["shown"] = slot === null ? "false" : "true";
      visual.label.dataset["shown"] = slot === null ? "false" : "true";
      if (slot !== null) {
        visual.label.style.transform = `translate(${Math.round(this.placer.placed.x)}px, ${Math.round(this.placer.placed.y)}px)`;
      }
    }
  }

  dispose(): void {
    this.root.remove();
  }
}
