/**
 * Everything on the map that is in flight or happens: light fronts, our beams, fleets, the
 * leakage front, the reach of the telescopes, Genesis arks and the brief flashes of events.
 * `StarMap` owns the renderer, the camera and the stars; this class owns the layer over them.
 *
 * The split of responsibilities is strict:
 *
 * - **State -> objects.** `applyState()` diffs the state and creates or retires visuals. No
 *   game logic: every generation, year and distance comes from the engine.
 * - **Events -> flashes.** `playEvents()` turns one `perform()` result's events into light
 *   that fades by itself. A flash is a star brightening, never an expanding ring: on this map
 *   an expanding ring is a light front, and decoration must not look like data.
 * - **Scene time -> geometry.** `step(time, seconds)` places everything for the continuous
 *   generation `time` with the arithmetic of `timeline.ts`.
 *
 * What is drawn how (DEMO_PLAN 4.1): seen is solid, inferred is dashed; our light is cool
 * lines and a bead; a threat is a ring where it was seen and a chevron where it must be now.
 */
import {
  BufferAttribute,
  BufferGeometry,
  type Camera,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  Mesh,
  Points,
  type ShaderMaterial,
  SphereGeometry,
  Vector3,
} from "three";
import { t } from "../i18n/index";
import type { GameEvent, GenesisWorld, StarSystem, Threat } from "../types";
import { SegmentBatch } from "./lines";
import type { Caption, Marker, Overlay } from "./overlay";
import { createBeamMaterial, createShellMaterial } from "./shaders";
import type { LookTokens } from "./tokens";
import {
  arkProgress,
  captionSpeedC,
  fleetDistanceLy,
  frontOpacity,
  leakageRadiusLy,
  messageFade,
  messageProgress,
  messageRadiusLy,
  receiptYear,
  replyFade,
  replyLaunchGen,
  replyProgress,
  replyRadiusLy,
  yearOfGeneration,
} from "./timeline";

/* ---------------------------------------------------------------- budget */

/** At most this many transmissions per system are drawn: the last three. */
export const MAX_MESSAGES_PER_SYSTEM = 3;
const MAX_MESSAGE_RECORDS = 36;
const MAX_BEAMS = 18;
/** One shell and one great circle each; older fronts still have their beams. */
const MAX_FRONTS = 4;
const MAX_FLEETS = 12;
const MAX_ARKS = 8;
const MAX_FLASHES = 20;
/** Flashes and colony glows share one draw call of this many points. */
const MAX_GLOWS = MAX_FLASHES + MAX_ARKS;
const CIRCLE_SEGMENTS = 128;
/** A scale tick every five light-years on the active beam (DEMO_PLAN 4.7). */
const TICK_STEP_LY = 5;
const MAX_TICKS = 16;

/* ---------------------------------------------------------------- colours (DEMO_PLAN 4.2) */

/** The line from Sol to the selection and the reach circle: ink, a shade warmer than the text. */
const INK_LINE = 0xe9e2d0;
/**
 * The leakage front is ours too, but nobody aimed it: the same blue, far fainter. It is drawn
 * with one face (see `stepLeakage`), so this is twice what a two-faced front would be given.
 */
const LEAKAGE_OPACITY = 0.4;
/**
 * Where on a sphere's outline its caption may sit, in degrees from the camera's right, first
 * choice first: the leakage front is captioned at the upper left, the reach at the lower left.
 */
const LEAKAGE_ANGLES = [135, 45, 160, 20, 200, 340, 225, 315] as const;
const REACH_ANGLES = [250, 290, 200, 340, 160, 20, 110, 70] as const;

type Rgb = readonly [number, number, number];
const FLASH_INK: Rgb = [0.93, 0.9, 0.85];
const FLASH_WARM: Rgb = [0.95, 0.77, 0.55];
const FLASH_THREAT: Rgb = [1.0, 0.42, 0.28];
const FLASH_WHITE: Rgb = [1.0, 1.0, 1.0];
const FLASH_GREY: Rgb = [0.55, 0.59, 0.66];
/** A living world of ours: the one green on the map, pale enough to stay starlight. */
const COLONY: Rgb = [0.55, 0.96, 0.68];

const CHEVRON = '<svg viewBox="-10 -10 20 20" aria-hidden="true"><path d="M7 0 L-5 -5 L-2 0 L-5 5 Z"/></svg>';
const ORIGIN = new Vector3(0, 0, 0);

/* ---------------------------------------------------------------- host */

/** What `effects.ts` needs from `StarMap`; keeps this file free of camera details. */
export interface EffectsHost {
  /** True position, in light-years, of a system the map is drawing, or null. */
  positionOf(name: string): Vector3 | null;
  overlay: Overlay;
  /** Ask for one more rendered frame. */
  requestRender(): void;
}

/** The slice of `ViewState` this layer is built from. */
export interface EffectsState {
  generation: number;
  /** `ViewState.year`, or null when the map was not given the whole view. */
  year: number | null;
  systems: StarSystem[];
  threats: Threat[];
  broadcastRadius: number;
  genesisWorlds: GenesisWorld[];
  reachLy: number | null;
  selected: string | null;
}

/** What the layer knows about a star that changes its caption. */
export type StarRole =
  | { kind: "source"; launchYear: number | null }
  | { kind: "target"; arrivalYear: number | null }
  | { kind: "unanswered" };

/* ---------------------------------------------------------------- visuals */

/** One transmission or reply window as the timeline sees it; the debug hook reports these. */
interface SignalRecord {
  system: string;
  kind: "outgoing" | "reply";
  launchGen: number;
  distance: number;
  radiusLy: number;
  opacity: number;
}

interface Front {
  sentGen: number;
  /** The farthest star a transmission of that generation is still on its way to. */
  reachLy: number;
  /** The last generation in which the engine has one of them arrive. */
  lastArrivalGen: number;
  mesh: Mesh<SphereGeometry, ShaderMaterial> | null;
  radiusLy: number;
  opacity: number;
}

interface Beam {
  key: string;
  system: string;
  sentGen: number;
  arrivalGen: number;
  distance: number;
  sentYear: number | null;
  bead: Marker;
  aim: Marker;
  caption: Caption;
  /** Where the front is on this beam. */
  tip: Vector3;
  progress: number;
  frontLy: number;
  /** The whole light-years the caption currently states. */
  stated: number;
  visible: boolean;
}

interface Fleet {
  key: string;
  source: string;
  attackType: string;
  eta: number;
  arrivalYear: number;
  launchYear: number | null;
  sourceDistance: number;
  /** `inferred_distance_ly` of the state in hand, and of the one before it (for the glide). */
  toLy: number | null;
  fromLy: number | null;
  toGen: number;
  fromGen: number;
  seen: Marker;
  chevron: Marker;
  caption: Caption;
  now: Vector3;
  /** Light-years from Earth it is drawn at this frame. */
  nowLy: number;
  /** True from an `attack_warning` until its course has drawn itself in. */
  drawingIn: boolean;
  /** Scene seconds at which that draw-in was first shown; null until then. */
  drawStart: number | null;
  visible: boolean;
}

interface Ark {
  key: string;
  system: string;
  seedGen: number;
  arrivalGen: number;
  stage: number;
  marker: Marker;
  at: Vector3;
  progress: number;
}

interface Flash {
  kind: string;
  /** Null for a flash on Sol. */
  system: string | null;
  color: Rgb;
  /** Scene seconds it began at; null until the first frame after it was asked for. */
  start: number | null;
  delay: number;
  duration: number;
  fromSize: number;
  toSize: number;
  peak: number;
}

/** One row of the `window.__losMap` debug view of the animated layer. */
export interface DebugSphere {
  system: string;
  kind: "outgoing" | "reply";
  launchGen: number;
  radiusLy: number;
  opacity: number;
}

/** One row of `window.__losMap.messageLines()`. */
export interface DebugMessageLine {
  system: string;
  kind: "outgoing" | "reply";
  launchGen: number;
  arrivalGen: number;
  /** 0-1 along the route at the current scene time. */
  progress: number;
  /** True while the beam is drawn. A reply window is never drawn on the map (it is on the ribbon). */
  visible: boolean;
  /** The beam's caption as the player reads it; empty for a reply window. */
  label: string;
}

export interface DebugFleet {
  source: string;
  attackType: string;
  eta: number;
  /** Share of the way from its star to Earth, from `inferred_distance_ly`; 0 when the engine gave none. */
  progress: number;
  /** Light-years from Earth the chevron is drawn at, or null when it is not drawn. */
  inferredLy: number | null;
}

export interface DebugArk {
  system: string;
  seedGen: number;
  arrivalGen: number;
  /** `GenesisWorld.evolution_stage`: 0 = in transit ... 4 = spacefaring. */
  stage: number;
  progress: number;
  /** The colony glow is visible once `stage >= 1`. */
  landed: boolean;
}

export interface DebugFront {
  sentGen: number;
  radiusLy: number;
  opacity: number;
}

/* ---------------------------------------------------------------- the layer */

export class SceneEffects {
  /** The one node `StarMap` adds to its scene; disposing this class empties it. */
  readonly root = new Group();

  private readonly host: EffectsHost;
  private readonly overlay: Overlay;
  /** `--ours`: the colour of our light. */
  private readonly ours: number;

  private readonly shellGeometry = new SphereGeometry(1, 96, 64);
  private readonly beamGeometry: CylinderGeometry;

  private readonly beamSolid: SegmentBatch;
  private readonly beamDashed: SegmentBatch;
  private readonly fleetSolid: SegmentBatch;
  private readonly fleetDashed: SegmentBatch;
  private readonly selection: SegmentBatch;
  private readonly circles: SegmentBatch;
  private readonly reach: SegmentBatch;
  private readonly arkSolid: SegmentBatch;
  private readonly arkDashed: SegmentBatch;
  private readonly batches: SegmentBatch[];

  private readonly fronts = new Map<number, Front>();
  private readonly beams = new Map<string, Beam>();
  private readonly fleets = new Map<string, Fleet>();
  private readonly arks = new Map<string, Ark>();
  private readonly roles = new Map<string, StarRole>();
  /** `system|send generation` of each unanswered message, with the generation it was first seen in. */
  private readonly unanswered = new Map<string, number>();
  private records: SignalRecord[] = [];
  private flashes: Flash[] = [];

  private readonly leakage: Mesh<SphereGeometry, ShaderMaterial>;
  /** Shells not in use; a front takes one and gives it back. */
  private readonly frontPool: Mesh<SphereGeometry, ShaderMaterial>[] = [];
  private readonly wowMesh: Mesh<CylinderGeometry, ShaderMaterial>;
  /** Scene seconds the 1977 beam began at; null while it has not been drawn yet. */
  private wowBeam: { start: number | null } | null = null;

  private readonly glows: Points<BufferGeometry, ShaderMaterial>;
  private readonly glowPosition: BufferAttribute;
  private readonly glowColor: BufferAttribute;
  private readonly glowSize: BufferAttribute;
  private readonly glowGain: BufferAttribute;

  private readonly reachCaption: Caption;
  private readonly leakageCaption: Caption;
  /** The whole light-years the leakage caption currently states. */
  private leakageStated = -1;
  private leakageCaptioned = false;
  private reachCaptioned = false;
  private readonly ticks: Marker[] = [];
  private readonly tickNotes: Caption[] = [];
  private activeBeam: Beam | null = null;
  private hoveredBeam: string | null = null;

  private state: EffectsState = {
    generation: 1,
    year: null,
    systems: [],
    threats: [],
    broadcastRadius: 0,
    genesisWorlds: [],
    reachLy: null,
    selected: null,
  };
  private reduced = false;
  private leakageLy = 0;
  /** Scene time of the last `step` that laid the world out; NaN forces the next one to. */
  private laidOutAt = Number.NaN;

  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly c = new Vector3();
  private readonly d = new Vector3();
  private readonly e = new Vector3();
  /** Where the camera was, and the radius, when the reach circle was last laid. */
  private readonly reachEye = new Vector3(Number.NaN, 0, 0);
  private reachLaidLy = 0;
  private outlineRadius = 0;
  private outlineDepth = 0;

  constructor(host: EffectsHost, starMaterial: ShaderMaterial, look: LookTokens) {
    this.host = host;
    this.overlay = host.overlay;
    this.root.name = "effects";
    this.ours = look.ours;

    // Seen is solid, inferred is dashed (DEMO_PLAN 4.1); widths and opacities are the tokens'.
    const { ours, threat } = look;
    this.beamSolid = new SegmentBatch("beams", { color: ours, ...look.beam }, MAX_BEAMS);
    this.beamDashed = new SegmentBatch("beams-ahead", { color: ours, ...look.beamBeyond, dash: [0.5, 0.7] }, MAX_BEAMS);
    this.fleetSolid = new SegmentBatch("fleets-travelled", { color: threat, ...look.fleetTravelled }, MAX_FLEETS);
    this.fleetDashed = new SegmentBatch("fleets-course", { color: threat, ...look.fleetCourse, dash: [0.45, 0.6] }, MAX_FLEETS);
    this.selection = new SegmentBatch("sol-selected", { color: INK_LINE, ...look.solSelected }, 1);
    this.circles = new SegmentBatch("front-circles", { color: ours, ...look.frontCircle }, MAX_FRONTS * CIRCLE_SEGMENTS);
    this.reach = new SegmentBatch("reach", { color: INK_LINE, width: 0.9, opacity: 0.16, dash: [0.9, 1.1] }, CIRCLE_SEGMENTS);
    this.arkSolid = new SegmentBatch("arks-travelled", { color: ours, width: 1.1, opacity: 0.6 }, MAX_ARKS);
    this.arkDashed = new SegmentBatch("arks-course", { color: ours, width: 0.9, opacity: 0.32, dash: [0.3, 0.9] }, MAX_ARKS);

    // A unit cylinder along +y whose base sits at the origin, so the beam is placed by
    // pointing it at the target and scaling y to the distance.
    this.beamGeometry = new CylinderGeometry(1, 1, 1, 14, 1, true);
    this.beamGeometry.translate(0, 0.5, 0);

    this.leakage = new Mesh(this.shellGeometry, createShellMaterial(this.ours, LEAKAGE_OPACITY, true));
    this.leakage.name = "leakage-front";
    this.leakage.frustumCulled = false;
    this.leakage.visible = false;

    const geometry = new BufferGeometry();
    this.glowPosition = new BufferAttribute(new Float32Array(MAX_GLOWS * 3), 3).setUsage(DynamicDrawUsage);
    this.glowColor = new BufferAttribute(new Float32Array(MAX_GLOWS * 3), 3).setUsage(DynamicDrawUsage);
    this.glowSize = new BufferAttribute(new Float32Array(MAX_GLOWS), 1).setUsage(DynamicDrawUsage);
    this.glowGain = new BufferAttribute(new Float32Array(MAX_GLOWS), 1).setUsage(DynamicDrawUsage);
    geometry.setAttribute("position", this.glowPosition);
    geometry.setAttribute("aColor", this.glowColor);
    geometry.setAttribute("aSize", this.glowSize);
    geometry.setAttribute("aGain", this.glowGain);
    geometry.setDrawRange(0, 0);
    this.glows = new Points(geometry, starMaterial);
    this.glows.name = "glows";
    this.glows.frustumCulled = false;
    this.glows.visible = false;

    this.batches = [
      this.circles,
      this.reach,
      this.selection,
      this.arkDashed,
      this.arkSolid,
      this.beamDashed,
      this.beamSolid,
      this.fleetDashed,
      this.fleetSolid,
    ];
    this.root.add(this.leakage);
    // The shells and the beam exist from the start, hidden, so their programs are compiled
    // with the rest when the map is built and never at a handover.
    for (let i = 0; i < MAX_FRONTS; i += 1) {
      const mesh = new Mesh(this.shellGeometry, createShellMaterial(this.ours, 0));
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.frontPool.push(mesh);
      this.root.add(mesh);
    }
    this.wowMesh = new Mesh(this.beamGeometry, createBeamMaterial(this.ours, 0.8));
    this.wowMesh.name = "flash:wow-beam";
    this.wowMesh.frustumCulled = false;
    this.wowMesh.visible = false;
    this.root.add(this.wowMesh);
    for (const batch of this.batches) this.root.add(batch.object);
    this.root.add(this.glows);

    this.reachCaption = this.overlay.caption("reach", "scene-note scene-note-reach");
    this.reachCaption.priority = 5;
    this.reachCaption.gap = 8;
    this.reachCaption.slots = ["b", "t", "bl", "br"];
    this.leakageCaption = this.overlay.caption("leakage", "scene-note scene-note-ours scene-note-leakage");
    this.leakageCaption.priority = 6;
    this.leakageCaption.gap = 10;
    this.leakageCaption.slots = ["br", "bl", "tr", "tl", "b", "t"];
    for (let i = 0; i < MAX_TICKS; i += 1) {
      const tick = this.overlay.marker(`tick:${i}`, "scene-rule");
      tick.el.dataset["major"] = (i + 1) % 2 === 0 ? "true" : "false";
      this.ticks.push(tick);
      if ((i + 1) % 2 === 0) {
        const note = this.overlay.caption(`tick-note:${i}`, "scene-note scene-note-scale");
        note.priority = 60;
        note.gap = 8;
        note.slots = ["b", "t"];
        note.keepsClose = true;
        this.tickNotes.push(note);
      }
    }
  }

  /* ------------------------------------------------------------ toggles */

  /** "Reduce effects": no flashes. The glide and the drift are `StarMap`'s to stop. */
  setReduced(reduced: boolean): void {
    if (this.reduced === reduced) return;
    this.reduced = reduced;
    if (reduced) this.clearFlashes();
    this.laidOutAt = Number.NaN;
    this.host.requestRender();
  }

  /** Line widths and dashes follow the interface scale and the zoom. */
  setPixelScale(unit: number, dashScale: number): void {
    for (const batch of this.batches) batch.setPixelScale(unit, dashScale);
  }

  /* ------------------------------------------------------------ state -> objects */

  applyState(state: EffectsState): void {
    const previousGeneration = this.state.generation;
    this.state = state;
    this.syncSignals(state);
    this.syncFleets(state, previousGeneration);
    this.syncArks(state);
    this.syncRoles(state);
    this.relabel();
    this.laidOutAt = Number.NaN;
    this.host.requestRender();
  }

  private yearOf(generation: number): number | null {
    return this.state.year === null ? null : yearOfGeneration(this.state.year, this.state.generation, generation);
  }

  private syncSignals(state: EffectsState): void {
    const records: SignalRecord[] = [];
    const beamKeys = new Set<string>();
    const frontReach = new Map<number, number>();
    const frontArrival = new Map<number, number>();

    for (const system of state.systems) {
      // The last three transmissions to this system, oldest of the three first.
      for (const message of system.messages_sent.slice(-MAX_MESSAGES_PER_SYSTEM)) {
        if (records.length >= MAX_MESSAGE_RECORDS) break;
        records.push({
          system: system.name,
          kind: "outgoing",
          launchGen: message.generation,
          distance: system.distance,
          radiusLy: 0,
          opacity: 0,
        });
      }
      // Where a reply would be if one is coming. Kept for every message: nobody knows yet.
      if (system.next_reply_window_gen !== null && records.length < MAX_MESSAGE_RECORDS) {
        records.push({
          system: system.name,
          kind: "reply",
          launchGen: system.next_reply_window_gen,
          distance: system.distance,
          radiusLy: 0,
          opacity: 0,
        });
      }

      // In flight at the generation this state describes.
      const inFlight = system.messages_sent
        .filter((message) => message.arrival_gen >= state.generation)
        .slice(-MAX_MESSAGES_PER_SYSTEM);
      for (const message of inFlight) {
        frontReach.set(message.generation, Math.max(frontReach.get(message.generation) ?? 0, system.distance));
        frontArrival.set(message.generation, Math.max(frontArrival.get(message.generation) ?? 0, message.arrival_gen));
        if (beamKeys.size >= MAX_BEAMS) continue;
        const key = `beam:${system.name}|${message.generation}`;
        beamKeys.add(key);
        const sentYear = this.yearOf(message.generation);
        const existing = this.beams.get(key);
        if (existing) {
          existing.sentYear = sentYear;
          continue;
        }
        this.beams.set(key, this.createBeam(key, system.name, message.generation, message.arrival_gen, system.distance, sentYear));
      }
    }
    this.records = records;

    for (const key of [...this.beams.keys()]) {
      if (beamKeys.has(key)) continue;
      this.beams.delete(key);
      this.overlay.prune((k) => k !== key && k !== `${key}|aim` && k !== `${key}|bead`);
    }

    // The most recent fronts get a shell; an older one still has its beams.
    const wanted = [...frontReach.keys()].sort((x, y) => y - x).slice(0, MAX_FRONTS);
    for (const sentGen of wanted) {
      const reachLy = frontReach.get(sentGen) ?? 0;
      const lastArrivalGen = frontArrival.get(sentGen) ?? sentGen;
      const existing = this.fronts.get(sentGen);
      if (existing) {
        existing.reachLy = reachLy;
        existing.lastArrivalGen = lastArrivalGen;
        continue;
      }
      this.fronts.set(sentGen, { sentGen, reachLy, lastArrivalGen, mesh: null, radiusLy: 0, opacity: 0 });
    }
    for (const [sentGen, front] of this.fronts) {
      if (wanted.includes(sentGen)) continue;
      this.releaseShell(front);
      this.fronts.delete(sentGen);
    }
    // After the retired fronts have given theirs back, so there is always one for each.
    for (const front of this.fronts.values()) {
      front.mesh ??= this.frontPool.pop() ?? null;
      if (front.mesh) front.mesh.name = `front:${front.sentGen}`;
    }
  }

  private hoverBeam(key: string | null): void {
    if (this.hoveredBeam === key) return;
    this.hoveredBeam = key;
    this.host.requestRender();
  }

  /**
   * The radius, in light-years, of the front the player is looking at, or null: the front of
   * the beam whose caption is under the pointer, or of the beam to the selected star. In
   * perspective a star's place relative to a front cannot be judged from the outline, so the
   * map rings the stars that are nearer than this (DEMO_PLAN 4.7).
   */
  selectedFrontLy(): number | null {
    for (const beam of this.beams.values()) {
      if (!beam.visible || beam.frontLy <= 0) continue;
      if (beam.key === this.hoveredBeam || beam.system === this.state.selected) return beam.frontLy;
    }
    return null;
  }

  private releaseShell(front: Front): void {
    if (!front.mesh) return;
    front.mesh.visible = false;
    this.frontPool.push(front.mesh);
    front.mesh = null;
  }

  private createBeam(
    key: string,
    system: string,
    sentGen: number,
    arrivalGen: number,
    distance: number,
    sentYear: number | null,
  ): Beam {
    const bead = this.overlay.marker(`${key}|bead`, "scene-bead");
    const aim = this.overlay.marker(`${key}|aim`, "scene-aim");
    aim.reserve = 14;
    const caption = this.overlay.caption(key, "scene-note scene-note-ours scene-beam");
    caption.priority = 85;
    caption.order = -sentGen;
    caption.gap = 20;
    caption.inward = ORIGIN;
    caption.el.dataset["system"] = system;
    // Pointing at a beam's caption selects its front (see `selectedFrontLy`).
    caption.el.addEventListener("pointerenter", () => this.hoverBeam(key));
    caption.el.addEventListener("pointerleave", () => this.hoverBeam(null));
    return {
      key,
      system,
      sentGen,
      arrivalGen,
      distance,
      sentYear,
      bead,
      aim,
      caption,
      tip: new Vector3(),
      progress: 0,
      frontLy: 0,
      stated: -1,
      visible: false,
    };
  }

  private syncFleets(state: EffectsState, previousGeneration: number): void {
    const seen = new Set<string>();
    for (const threat of state.threats.slice(0, MAX_FLEETS)) {
      const key = `fleet:${threat.source}|${threat.attack_type}|${threat.arrival_gen}`;
      seen.add(key);
      const inferred = typeof threat.inferred_distance_ly === "number" ? threat.inferred_distance_ly : null;
      const launchYear = typeof threat.launch_year === "number" ? threat.launch_year : null;
      const existing = this.fleets.get(key);
      if (existing) {
        if (state.generation !== existing.toGen) {
          existing.fromLy = existing.toLy;
          existing.fromGen = previousGeneration;
          existing.toGen = state.generation;
        }
        existing.toLy = inferred;
        existing.eta = threat.eta;
        existing.arrivalYear = threat.arrival_year;
        existing.launchYear = launchYear;
        continue;
      }
      const seenMarker = this.overlay.marker(`${key}|seen`, "scene-seen");
      seenMarker.reserve = 22;
      seenMarker.el.dataset["mark"] = "fleet-seen";
      seenMarker.el.dataset["source"] = threat.source;
      const chevron = this.overlay.marker(`${key}|now`, "scene-fleet", CHEVRON);
      chevron.reserve = 12;
      chevron.toward = ORIGIN;
      chevron.el.dataset["mark"] = "fleet-inferred";
      chevron.el.dataset["source"] = threat.source;
      const caption = this.overlay.caption(key, "scene-note scene-note-threat");
      caption.priority = 90;
      caption.order = threat.eta;
      // Far enough out to clear the launch ring when the fleet has only just left its star.
      caption.gap = 24;
      caption.marker = chevron;
      caption.el.dataset["testid"] = "fleet-inferred";
      caption.el.dataset["source"] = threat.source;
      this.fleets.set(key, {
        key,
        source: threat.source,
        attackType: threat.attack_type,
        eta: threat.eta,
        arrivalYear: threat.arrival_year,
        launchYear,
        sourceDistance: threat.source_distance,
        toLy: inferred,
        fromLy: null,
        toGen: state.generation,
        fromGen: state.generation,
        seen: seenMarker,
        chevron,
        caption,
        now: new Vector3(),
        nowLy: 0,
        drawingIn: false,
        drawStart: null,
        visible: false,
      });
    }
    for (const key of [...this.fleets.keys()]) {
      if (seen.has(key)) continue;
      this.fleets.delete(key);
      this.overlay.prune((k) => k !== key && k !== `${key}|seen` && k !== `${key}|now`);
    }
  }

  private syncArks(state: EffectsState): void {
    const seen = new Set<string>();
    for (const world of state.genesisWorlds.slice(0, MAX_ARKS)) {
      if (world.is_destroyed) continue;
      const key = `ark:${world.system_name}|${world.seed_gen}`;
      seen.add(key);
      const existing = this.arks.get(key);
      if (existing) {
        existing.stage = world.evolution_stage;
        continue;
      }
      this.arks.set(key, {
        key,
        system: world.system_name,
        seedGen: world.seed_gen,
        arrivalGen: world.arrival_gen,
        stage: world.evolution_stage,
        marker: this.overlay.marker(key, "scene-ark"),
        at: new Vector3(),
        progress: 0,
      });
    }
    for (const key of [...this.arks.keys()]) {
      if (seen.has(key)) continue;
      this.arks.delete(key);
      this.overlay.prune((k) => k !== key);
    }
  }

  /** What each star's caption should say beyond its distance. A threat outranks a beam. */
  private syncRoles(state: EffectsState): void {
    this.roles.clear();
    const live = new Set<string>();
    for (const system of state.systems) {
      for (const message of system.messages_sent) {
        if (message.fate !== "unanswered") continue;
        const key = `${system.name}|${message.generation}`;
        live.add(key);
        // A passing notice: the caption says so for the generation the silence was noticed in.
        const noticed = this.unanswered.get(key) ?? state.generation;
        this.unanswered.set(key, noticed);
        if (noticed === state.generation) this.roles.set(system.name, { kind: "unanswered" });
      }
    }
    for (const key of [...this.unanswered.keys()]) if (!live.has(key)) this.unanswered.delete(key);

    for (const beam of this.beams.values()) {
      // Landed by the generation this state describes: the beam is kept only to finish its glide.
      if (beam.arrivalGen <= state.generation) continue;
      const system = state.systems.find((s) => s.name === beam.system);
      const message = system?.messages_sent.find((m) => m.generation === beam.sentGen);
      const arrivalYear =
        beam.sentYear !== null && typeof message?.expected_reply_year === "number"
          ? receiptYear(beam.sentYear, message.expected_reply_year)
          : null;
      this.roles.set(beam.system, { kind: "target", arrivalYear });
    }
    for (const fleet of this.fleets.values()) {
      this.roles.set(fleet.source, { kind: "source", launchYear: fleet.launchYear });
    }
  }

  roleOf(name: string): StarRole | null {
    return this.roles.get(name) ?? null;
  }

  /** Rewrites every caption this layer owns: after a state change and after a language change. */
  relabel(): void {
    for (const beam of this.beams.values()) {
      beam.stated = -1;
      this.labelBeam(beam, Math.round(beam.frontLy));
    }
    for (const fleet of this.fleets.values()) this.labelFleet(fleet);
    this.leakageStated = -1;
    this.labelLeakage();
    const reach = this.state.reachLy;
    this.overlay.setContent(
      this.reachCaption,
      reach === null ? [] : [{ text: t("scene.reach", { d: Math.round(reach) }) }],
    );
    for (let i = 0; i < this.tickNotes.length; i += 1) {
      this.overlay.setContent(this.tickNotes[i]!, [{ text: t("scene.scale.tick", { d: (i + 1) * 2 * TICK_STEP_LY }) }]);
    }
  }

  private labelBeam(beam: Beam, wholeLy: number): void {
    if (beam.stated === wholeLy) return;
    beam.stated = wholeLy;
    const lines = [];
    if (beam.sentYear !== null) lines.push({ text: t("scene.beam.sent", { y: beam.sentYear }), role: "key" as const });
    // Sent this very generation: the front has not left yet, and "0 light-years out" says nothing.
    if (wholeLy > 0) lines.push({ text: t("scene.beam.front", { d: wholeLy }) });
    this.overlay.setContent(beam.caption, lines);
  }

  private labelLeakage(): void {
    const whole = Math.round(this.leakageLy);
    if (whole === this.leakageStated) return;
    this.leakageStated = whole;
    this.overlay.setContent(this.leakageCaption, whole > 0 ? [{ text: t("scene.leakage", { d: whole }) }] : []);
  }

  private labelFleet(fleet: Fleet): void {
    if (fleet.toLy === null) {
      this.overlay.setContent(fleet.caption, []);
      return;
    }
    const out = Math.round(Math.max(0, fleet.sourceDistance - fleet.toLy) * 10) / 10;
    const speed = captionSpeedC(fleet.attackType);
    this.overlay.setContent(fleet.caption, [
      { text: t("scene.fleet.inferred"), role: "key" },
      {
        text:
          speed === null
            ? t("scene.fleet.now_unknown_speed", { d: out })
            : t("scene.fleet.now", { d: out, v: speed }),
      },
      { text: t("scene.fleet.arrives", { y: fleet.arrivalYear }) },
    ]);
    fleet.caption.el.dataset["urgent"] = fleet.eta <= 2 ? "true" : "false";
    fleet.chevron.el.dataset["urgent"] = fleet.eta <= 2 ? "true" : "false";
  }

  /* ------------------------------------------------------------ events -> flashes */

  /**
   * One `perform()` result's events. Every flash is additive light that disappears by
   * itself, so dropping them (reduced effects, a full budget) hides nothing the state does
   * not also carry.
   */
  playEvents(events: readonly GameEvent[]): void {
    if (this.reduced) return;
    for (const event of events) {
      switch (event.kind) {
        case "system_discovered":
          this.flash(event.data.system, FLASH_INK, 60, 170, 1.0, 1.6, 0);
          break;
        case "response_received":
          // Their light at the star, then its arrival at home half a second later.
          this.flash(event.data.system, FLASH_WARM, 80, 220, 1.1, 2.2, 0);
          this.flash(null, FLASH_WARM, 80, 240, 1.2, 2.0, 0.5);
          break;
        case "attack_resolved":
        case "info_attack":
          this.flash(null, FLASH_THREAT, 100, 300, 1.3, 2.6, 0);
          break;
        case "attack_warning":
          this.startFleetDrawIn(event.data.system);
          this.flash(event.data.system, FLASH_THREAT, 80, 200, 1.2, 2.0, 0);
          break;
        case "genesis":
          this.flash(event.data.system, COLONY, 80, 220, 1.4, 1.8, 0);
          break;
        case "wow":
          this.spawnWowBeam();
          break;
        case "victory":
          this.flash(null, FLASH_WARM, 120, 340, 1.9, 2.2, 0);
          break;
        case "sky_change":
          this.flashSkyChange(event.data.system, event.data.change);
          break;
        default:
          break;
      }
    }
    this.host.requestRender();
  }

  /**
   * `sky_change`: new light from a studied system shows it changed. A stage advance is a
   * white flare, first activity a warm one, and a silence or an extinction the opposite of a
   * flare: a wide grey glow drawing in on the star and going out.
   */
  private flashSkyChange(system: string, change: string): void {
    switch (change) {
      case "stage_up":
        this.flash(system, FLASH_WHITE, 80, 220, 1.1, 2.4, 0);
        break;
      case "silence":
      case "extinction":
        this.flash(system, FLASH_GREY, 240, 80, 1.9, 1.3, 0);
        break;
      case "activity":
        this.flash(system, FLASH_WARM, 80, 200, 1.3, 1.8, 0);
        break;
      default:
        break;
    }
  }

  /** The `attack_warning` course drawing itself from the source star toward Earth. */
  private startFleetDrawIn(source: string): void {
    for (const fleet of this.fleets.values()) {
      if (fleet.source !== source) continue;
      fleet.drawingIn = true;
      fleet.drawStart = null;
    }
  }

  private flash(
    system: string | null,
    color: Rgb,
    fromSize: number,
    toSize: number,
    duration: number,
    peak: number,
    delay: number,
  ): void {
    if (this.flashes.length >= MAX_FLASHES) return;
    if (system !== null && !this.host.positionOf(system)) return;
    this.flashes.push({
      kind: system === null ? "flash:earth" : `flash:${system}`,
      system,
      color,
      start: null,
      delay,
      duration,
      fromSize,
      toSize,
      peak,
    });
  }

  /** The 1977 beam: Earth toward the WOW! source, three seconds, then gone. */
  private spawnWowBeam(): void {
    if (this.wowBeam) return;
    const target = this.wowDirection();
    if (!target) return;
    this.wowMesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), target.clone().normalize());
    // A third of a light-year across: a drawing width, visible at the Neighbourhood zoom.
    this.wowMesh.scale.set(0.16, target.length(), 0.16);
    this.wowMesh.material.uniforms["uOpacity"]!.value = 0;
    this.wowMesh.visible = true;
    this.wowBeam = { start: null };
  }

  /**
   * Where the beam points. The engine names the source "Wow! source (Chi Sagittarii)" and
   * lists it like any other system; if it is not listed (the player stayed silent), nothing
   * is drawn rather than a direction invented here.
   */
  private wowDirection(): Vector3 | null {
    for (const system of this.state.systems) {
      if (!system.name.startsWith("Wow! source")) continue;
      const position = this.host.positionOf(system.name);
      if (position && position.lengthSq() > 1) return position.clone();
    }
    return null;
  }

  private clearFlashes(): void {
    this.flashes = [];
    this.wowBeam = null;
    this.wowMesh.visible = false;
  }

  /* ------------------------------------------------------------ scene time -> geometry */

  /**
   * Places the whole layer for scene time `time` (a continuous generation) at wall-clock
   * `seconds`. Returns true while something still needs another frame after this one.
   * A frame in which neither `time` nor the state moved (the camera drifting) recomputes nothing.
   */
  step(time: number, seconds: number): boolean {
    const moving = this.flashes.length > 0 || this.wowBeam !== null || this.drawingIn();
    if (time === this.laidOutAt && !moving) return false;
    this.laidOutAt = time;

    for (const record of this.records) this.stepRecord(record, time);
    this.stepFronts(time);
    this.stepBeams(time);
    let busy = this.stepFleets(time, seconds);
    this.stepArks(time);
    this.stepLeakage(time);
    this.stepSelection();
    this.stepTicks();
    busy = this.stepGlows(seconds) || busy;
    busy = this.stepWowBeam(seconds) || busy;
    return busy;
  }

  private drawingIn(): boolean {
    for (const fleet of this.fleets.values()) if (fleet.drawingIn) return true;
    return false;
  }

  private stepRecord(record: SignalRecord, time: number): void {
    if (record.kind === "outgoing") {
      record.radiusLy = messageRadiusLy(record.launchGen, record.distance, time);
      record.opacity = messageFade(record.launchGen, record.distance, time);
    } else {
      record.radiusLy = replyRadiusLy(record.launchGen, record.distance, time);
      record.opacity = replyFade(record.launchGen, record.distance, time);
    }
  }

  /** Each front is a sphere at its true radius: 25 light-years for every generation since it left. */
  private stepFronts(time: number): void {
    this.circles.begin();
    for (const front of this.fronts.values()) {
      front.radiusLy = messageRadiusLy(front.sentGen, front.reachLy, time);
      front.opacity = frontOpacity(front.sentGen, front.lastArrivalGen, time);
      const mesh = front.mesh;
      const visible = mesh !== null && front.radiusLy > 0.05 && front.opacity > 0.01;
      if (mesh) mesh.visible = visible;
      if (!mesh || !visible) continue;
      mesh.scale.setScalar(front.radiusLy);
      mesh.material.uniforms["uOpacity"]!.value = front.opacity;
      this.addCircle(this.circles, front.radiusLy);
    }
    this.circles.end();
  }

  /** The great circle in the galactic plane (z = 0), so a sphere reads as a sphere. */
  private addCircle(batch: SegmentBatch, radius: number): void {
    this.a.set(radius, 0, 0);
    for (let i = 1; i <= CIRCLE_SEGMENTS; i += 1) {
      const angle = (i / CIRCLE_SEGMENTS) * Math.PI * 2;
      this.b.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
      batch.add(this.a, this.b, i === 1);
      this.a.copy(this.b);
    }
  }

  private stepBeams(time: number): void {
    this.beamSolid.begin();
    this.beamDashed.begin();
    this.activeBeam = null;
    for (const beam of this.beams.values()) {
      const star = this.host.positionOf(beam.system);
      beam.visible = star !== null && time < beam.arrivalGen;
      if (!star) continue;
      beam.progress = messageProgress(beam.sentGen, beam.distance, time);
      beam.frontLy = messageRadiusLy(beam.sentGen, beam.distance, time);
      if (!beam.visible) {
        beam.progress = 1;
        continue;
      }
      beam.tip.copy(star).multiplyScalar(beam.progress);
      // Solid as far as the light has gone, dashed where it has yet to go.
      if (beam.progress > 0) this.beamSolid.add(ORIGIN, beam.tip);
      if (beam.progress < 1) this.beamDashed.add(beam.tip, star);
      beam.bead.anchor.copy(beam.tip);
      beam.aim.anchor.copy(star);
      beam.caption.anchor.copy(beam.tip);
      this.labelBeam(beam, Math.round(beam.frontLy));
      const active = this.activeBeam;
      const selected = beam.system === this.state.selected;
      if (
        !active ||
        (selected && active.system !== this.state.selected) ||
        (active.system !== this.state.selected && (beam.sentGen > active.sentGen || (beam.sentGen === active.sentGen && beam.distance > active.distance)))
      ) {
        this.activeBeam = beam;
      }
    }
    this.beamSolid.end();
    this.beamDashed.end();
  }

  private stepFleets(time: number, seconds: number): boolean {
    this.fleetSolid.begin();
    this.fleetDashed.begin();
    let busy = false;
    for (const fleet of this.fleets.values()) {
      const source = this.host.positionOf(fleet.source);
      fleet.visible = source !== null;
      if (!source) continue;
      fleet.seen.anchor.copy(source);

      let reveal = 1;
      if (fleet.drawingIn) {
        fleet.drawStart ??= seconds;
        reveal = Math.min(1, (seconds - fleet.drawStart) / 1.0);
        if (reveal >= 1) fleet.drawingIn = false;
        busy = true;
      }

      if (fleet.toLy === null || fleet.sourceDistance <= 0) {
        // The engine has not said where it must be, so nothing is inferred here: the course
        // from its star to us is all the launch light shows.
        fleet.nowLy = fleet.sourceDistance;
        this.b.copy(source).multiplyScalar(1 - reveal);
        this.fleetDashed.add(source, this.b);
        continue;
      }
      fleet.nowLy = fleetDistanceLy(fleet.fromLy, fleet.toLy, fleet.fromGen, fleet.toGen, time);
      fleet.now.copy(source).multiplyScalar(fleet.nowLy / fleet.sourceDistance);
      fleet.chevron.anchor.copy(fleet.now);
      fleet.caption.anchor.copy(fleet.now);
      // The star it left wears the launch ring and its own caption: the fleet's goes the other way.
      fleet.caption.awayFrom = source;
      // The leg it has covered is solid, the rest of its course to us dashed.
      this.fleetSolid.add(source, fleet.now);
      this.b.copy(fleet.now).multiplyScalar(1 - reveal);
      this.fleetDashed.add(fleet.now, this.b);
    }
    this.fleetSolid.end();
    this.fleetDashed.end();
    return busy;
  }

  private stepArks(time: number): void {
    this.arkSolid.begin();
    this.arkDashed.begin();
    for (const ark of this.arks.values()) {
      const star = this.host.positionOf(ark.system);
      ark.progress = arkProgress(ark.seedGen, ark.arrivalGen, time);
      if (!star || ark.progress >= 1) continue;
      ark.at.copy(star).multiplyScalar(ark.progress);
      ark.marker.anchor.copy(ark.at);
      if (ark.progress > 0) this.arkSolid.add(ORIGIN, ark.at);
      this.arkDashed.add(ark.at, star);
    }
    this.arkSolid.end();
    this.arkDashed.end();
  }

  private stepLeakage(time: number): void {
    const ly = leakageRadiusLy(this.state.broadcastRadius, this.state.generation, time);
    this.leakageLy = ly;
    if (ly > 0) this.leakage.scale.setScalar(ly);
    this.labelLeakage();
  }

  /**
   * The outline of a sphere of `ly` light-years about Sol as this camera sees it: a circle of
   * radius R * sqrt(1 - (R/D)^2), R^2/D toward the eye, square to the line from Sol to the
   * eye. Leaves its frame in `c` (toward the eye), `d` (right) and `e` (up) and returns false
   * when the eye is inside the sphere, where there is no outline.
   */
  private outline(camera: Camera, ly: number): boolean {
    const distance = camera.position.length();
    if (ly <= 0 || distance <= ly * 1.02) return false;
    this.c.copy(camera.position).divideScalar(distance);
    this.d.setFromMatrixColumn(camera.matrixWorld, 0);
    this.e.crossVectors(this.c, this.d).normalize();
    this.d.crossVectors(this.e, this.c).normalize();
    this.outlineRadius = ly * Math.sqrt(1 - (ly / distance) ** 2);
    this.outlineDepth = (ly * ly) / distance;
    return true;
  }

  /** The point of the outline at `degrees` from the camera's right. */
  private outlinePoint(degrees: number, out: Vector3): Vector3 {
    const angle = (degrees * Math.PI) / 180;
    return out
      .copy(this.c)
      .multiplyScalar(this.outlineDepth)
      .addScaledVector(this.d, Math.cos(angle) * this.outlineRadius)
      .addScaledVector(this.e, Math.sin(angle) * this.outlineRadius);
  }

  /** Anchors a caption at the first of `angles` that is on screen; false when none is. */
  private anchorOnOutline(caption: Caption, angles: readonly number[], camera: Camera): boolean {
    for (const degrees of angles) {
      this.outlinePoint(degrees, caption.anchor);
      if (this.overlay.onScreen(caption.anchor, camera, 70)) return true;
    }
    return false;
  }

  /**
   * The reach of the telescopes, `catalog.reach_ly`: the outline of that sphere, dashed
   * because it is a limit and not something seen. Laid again whenever the camera has moved.
   */
  private layReach(camera: Camera): void {
    const ly = this.state.reachLy;
    if (ly === null || !this.outline(camera, ly)) {
      if (this.reach.segments > 0) {
        this.reach.begin();
        this.reach.end();
      }
      this.reachEye.set(Number.NaN, 0, 0);
      this.reachCaptioned = false;
      return;
    }
    this.reachCaptioned = this.anchorOnOutline(this.reachCaption, REACH_ANGLES, camera);
    if (this.reachEye.equals(camera.position) && this.reachLaidLy === ly) return;
    this.reachEye.copy(camera.position);
    this.reachLaidLy = ly;
    this.reach.begin();
    this.outlinePoint(0, this.a);
    for (let i = 1; i <= CIRCLE_SEGMENTS; i += 1) {
      this.outlinePoint((i / CIRCLE_SEGMENTS) * 360, this.b);
      this.reach.add(this.a, this.b, i === 1);
      this.a.copy(this.b);
    }
    this.reach.end();
  }

  /**
   * The leakage front is a shell like any front, and by far the largest: from inside it there
   * is no limb to see and it would only cost two full screens of fill, so it is drawn while
   * the camera is outside it, with its caption riding its outline.
   */
  private layLeakage(camera: Camera): void {
    const outside = this.leakageLy > 0 && this.outline(camera, this.leakageLy);
    this.leakage.visible = outside;
    this.leakageCaptioned = outside && this.anchorOnOutline(this.leakageCaption, LEAKAGE_ANGLES, camera);
  }

  private stepSelection(): void {
    this.selection.begin();
    const star = this.state.selected ? this.host.positionOf(this.state.selected) : null;
    if (star) this.selection.add(ORIGIN, star);
    this.selection.end();
  }

  /** Ticks every five light-years along the active beam, as far as its front has gone. */
  private stepTicks(): void {
    const beam = this.activeBeam;
    const star = beam ? this.host.positionOf(beam.system) : null;
    for (let i = 0; i < this.ticks.length; i += 1) {
      const tick = this.ticks[i]!;
      const ly = (i + 1) * TICK_STEP_LY;
      const drawn = beam !== null && star !== null && beam.distance > 0 && ly < beam.frontLy;
      if (drawn) {
        tick.anchor.copy(star).multiplyScalar(ly / beam.distance);
        tick.toward = star;
      } else {
        tick.toward = null;
      }
      if ((i + 1) % 2 === 0) {
        const note = this.tickNotes[(i + 1) / 2 - 1]!;
        if (drawn) note.anchor.copy(tick.anchor);
      }
    }
  }

  private stepGlows(seconds: number): boolean {
    let n = 0;
    const put = (position: Vector3, color: Rgb, size: number, gain: number): void => {
      if (n >= MAX_GLOWS) return;
      this.glowPosition.setXYZ(n, position.x, position.y, position.z);
      this.glowColor.setXYZ(n, color[0], color[1], color[2]);
      this.glowSize.setX(n, size);
      this.glowGain.setX(n, gain);
      n += 1;
    };

    // A colony of ours, once the engine says the world has begun to live.
    for (const ark of this.arks.values()) {
      if (ark.stage < 1) continue;
      const star = this.host.positionOf(ark.system);
      if (star) put(star, COLONY, 84 + ark.stage * 6, 1.0);
    }

    const alive: Flash[] = [];
    for (const flash of this.flashes) {
      // The map may have been asleep since its last frame: a flash begins when it is first drawn.
      flash.start ??= seconds;
      const elapsed = seconds - flash.start - flash.delay;
      if (elapsed < 0) {
        alive.push(flash);
        continue;
      }
      const p = elapsed / flash.duration;
      if (p >= 1) continue;
      const position = flash.system === null ? ORIGIN : this.host.positionOf(flash.system);
      if (!position) continue;
      // Up fast, down over the whole life: a flare, not a balloon.
      const eased = 1 - (1 - p) ** 2;
      const rise = Math.min(1, p / 0.12);
      put(position, flash.color, flash.fromSize + (flash.toSize - flash.fromSize) * eased, flash.peak * rise * (1 - p) ** 1.4);
      alive.push(flash);
    }
    this.flashes = alive;

    this.glows.geometry.setDrawRange(0, n);
    this.glows.visible = n > 0;
    if (n > 0) {
      this.glowPosition.needsUpdate = true;
      this.glowColor.needsUpdate = true;
      this.glowSize.needsUpdate = true;
      this.glowGain.needsUpdate = true;
    }
    return this.flashes.length > 0;
  }

  private stepWowBeam(seconds: number): boolean {
    const beam = this.wowBeam;
    if (!beam) return false;
    beam.start ??= seconds;
    const p = (seconds - beam.start) / 3;
    if (p >= 1) {
      this.wowBeam = null;
      this.wowMesh.visible = false;
      return false;
    }
    // The beam lights up along its length, then fades where it stands.
    const uniforms = this.wowMesh.material.uniforms;
    uniforms["uHead"]!.value = Math.min(1.05, p * 3);
    uniforms["uTime"]!.value = seconds;
    uniforms["uOpacity"]!.value = 0.8 * (1 - Math.max(0, (p - 0.6) / 0.4));
    return true;
  }

  /* ------------------------------------------------------------ overlay */

  /**
   * Once per rendered frame: lays what depends on the camera, and says which captions and
   * markers of this layer are drawn.
   */
  markOverlay(camera: Camera): void {
    this.layReach(camera);
    this.layLeakage(camera);
    this.leakageCaption.used = this.leakageCaptioned && this.leakageCaption.signature !== "";
    for (const beam of this.beams.values()) {
      if (!beam.visible) continue;
      beam.bead.used = true;
      beam.aim.used = true;
      beam.caption.used = beam.caption.signature !== "";
    }
    for (const fleet of this.fleets.values()) {
      if (!fleet.visible) continue;
      fleet.seen.used = true;
      if (fleet.toLy === null) continue;
      fleet.chevron.used = true;
      fleet.caption.used = true;
    }
    for (const ark of this.arks.values()) {
      ark.marker.used = ark.progress < 1 && this.host.positionOf(ark.system) !== null;
    }
    this.reachCaption.used = this.reachCaptioned;
    for (let i = 0; i < this.ticks.length; i += 1) {
      const tick = this.ticks[i]!;
      tick.used = tick.toward !== null;
      if ((i + 1) % 2 === 0) this.tickNotes[(i + 1) / 2 - 1]!.used = tick.used;
    }
  }

  /** The launch ring of a star that a fleet has left, so its caption can sit beside it. */
  seenMarkerOf(source: string): Marker | null {
    for (const fleet of this.fleets.values()) if (fleet.source === source) return fleet.seen;
    return null;
  }

  /** The dashed ring on the star a beam is aimed at. */
  aimMarkerOf(system: string): Marker | null {
    for (const beam of this.beams.values()) if (beam.system === system) return beam.aim;
    return null;
  }

  /* ------------------------------------------------------------ debug / teardown */

  debugSpheres(): DebugSphere[] {
    return this.records.map((r) => ({
      system: r.system,
      kind: r.kind,
      launchGen: r.launchGen,
      radiusLy: r.radiusLy,
      opacity: r.opacity,
    }));
  }

  debugFronts(): DebugFront[] {
    return [...this.fronts.values()]
      .filter((front) => front.mesh?.visible === true)
      .map((front) => ({ sentGen: front.sentGen, radiusLy: front.radiusLy, opacity: front.opacity }));
  }

  debugMessageLines(time: number): DebugMessageLine[] {
    const lines: DebugMessageLine[] = [...this.beams.values()].map((beam) => ({
      system: beam.system,
      kind: "outgoing",
      launchGen: beam.sentGen,
      arrivalGen: beam.arrivalGen,
      progress: beam.progress,
      visible: beam.visible,
      label: beam.caption.el.textContent ?? "",
    }));
    for (const system of this.state.systems) {
      if (system.next_reply_window_gen === null) continue;
      lines.push({
        system: system.name,
        kind: "reply",
        launchGen: replyLaunchGen(system.next_reply_window_gen, system.distance),
        arrivalGen: system.next_reply_window_gen,
        progress: replyProgress(system.next_reply_window_gen, system.distance, time),
        visible: false,
        label: "",
      });
    }
    return lines;
  }

  debugFleets(): DebugFleet[] {
    return [...this.fleets.values()].map((fleet) => ({
      source: fleet.source,
      attackType: fleet.attackType,
      eta: fleet.eta,
      progress: fleet.toLy === null || fleet.sourceDistance <= 0 ? 0 : 1 - fleet.nowLy / fleet.sourceDistance,
      inferredLy: fleet.toLy === null ? null : fleet.nowLy,
    }));
  }

  debugArks(): DebugArk[] {
    return [...this.arks.values()].map((ark) => ({
      system: ark.system,
      seedGen: ark.seedGen,
      arrivalGen: ark.arrivalGen,
      stage: ark.stage,
      progress: ark.progress,
      landed: ark.stage >= 1,
    }));
  }

  /** Systems whose caption says "no reply so far" this generation. */
  debugUnansweredTags(): string[] {
    const names: string[] = [];
    for (const [name, role] of this.roles) if (role.kind === "unanswered") names.push(name);
    return names;
  }

  debugLeakageLy(): number {
    return this.leakageLy;
  }

  debugFlashes(): string[] {
    const names = this.flashes.map((flash) => flash.kind);
    if (this.wowBeam) names.push("flash:wow-beam");
    return names;
  }

  /** Objects currently in the animated layer, for the performance budget. */
  objectCount(): number {
    let visible = 0;
    for (const child of this.root.children) if (child.visible) visible += 1;
    return visible;
  }

  dispose(): void {
    this.clearFlashes();
    for (const front of this.fronts.values()) this.releaseShell(front);
    this.fronts.clear();
    for (const mesh of this.frontPool) mesh.material.dispose();
    this.wowMesh.material.dispose();
    this.beams.clear();
    this.fleets.clear();
    this.arks.clear();
    for (const batch of this.batches) batch.dispose();
    this.leakage.material.dispose();
    this.glows.geometry.dispose();
    this.shellGeometry.dispose();
    this.beamGeometry.dispose();
    this.root.clear();
  }
}

/** A distance as the captions print it: one decimal up to a hundred light-years, whole beyond. */
export function distanceText(distanceLy: number): string {
  return distanceLy >= 100
    ? t("scene.star.distance_far", { d: Math.round(distanceLy) })
    : t("scene.star.distance", { d: distanceLy });
}
