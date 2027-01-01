/**
 * The sky as the board (look A, "Deep sky", DEMO_PLAN section 4): Sol at the origin, the real
 * catalogue around it at true positions on one linear scale, the Milky Way where it lies, and
 * over them the layer of `effects.ts` (light fronts, beams, fleets) and the DOM layer of
 * `overlay.ts` (captions and markers). This class owns the WebGL renderer, the camera, the
 * controls and the frame loop; the interface constructs it and feeds it `MapViewState`.
 *
 * How it runs:
 *
 * - **One unit is one light-year**, in galactic coordinates (`coords.ts`). A zoom level moves
 *   the camera; nothing is ever compressed.
 * - **Scene time.** `t` is a continuous generation number. A state update does not jump the
 *   map to the new generation: `t` glides there over `SCENE_TIME_MS`, and every radius and
 *   position in `effects.ts` is a function of `t` (`timeline.ts`). "Reduce effects" jumps.
 * - **Render on demand.** Nothing renders unless something changed, so a hidden or idle page
 *   costs nothing. The one thing that moves at rest is the camera's slow drift, which lets
 *   depth be read; it stops by itself on a renderer too slow to carry it.
 * - **Budget (DEMO_PLAN 5.5).** One draw call each for the sky, the generated field, the
 *   catalogue and the glows, one per light front, and one per line style: about twenty at
 *   most. The sky's generator runs once, into a cube map; all shaders compile at construction.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Clock,
  DynamicDrawUsage,
  PerspectiveCamera,
  Points,
  Scene,
  type ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { onLangChange, starName, t } from "../i18n/index";
import type { GameEvent, GenesisWorld, StarSystem, Threat, ViewState } from "../types";
import { register, reportError } from "../debug";
import { CATALOGUE } from "./catalogue";
import { type ScaleMode, ZOOM_OF_SCALE, galactic, positionForSystem } from "./coords";
import {
  type DebugArk,
  type DebugFleet,
  type DebugFront,
  type DebugMessageLine,
  type DebugSphere,
  SceneEffects,
  distanceText,
} from "./effects";
import { HomeView } from "./home/HomeView";
import { DEFAULT_SLOTS, type Rect, type Slot } from "./labels";
import { type Caption, type CaptionLine, type Marker, Overlay } from "./overlay";
import { moodFor } from "./palette";
import { COMPACT_QUERY } from "../layout";
import "./scene.css";
import { createStarMaterial } from "./shaders";
import { blackbodySrgb, physical, starScale, starSizePx } from "./spectral";
import { type Sky, type Starfield, createSky, createStarfield } from "./starfield";
import { LY_PER_GENERATION, easeInOut } from "./timeline";
import { documentLookTokens } from "./tokens";

/** What the map needs out of the store; a subset of `ViewState` plus the view toggles. */
export interface MapViewState {
  /** `ViewState.generation`: the generation scene time glides to. */
  generation: number;
  systems: StarSystem[];
  threats: Threat[];
  /** `ViewState.status.broadcast_radius`, in light-years. */
  broadcastRadius: number;
  /** `ViewState.genesis.worlds`. */
  genesisWorlds: GenesisWorld[];
  selected: string | null;
  /** The zoom level, by the store's name for it: see `coords.ZOOM_OF_SCALE`. */
  scale: ScaleMode;
  /** "Reduce effects": no glide, no camera drift, no flashes. */
  reduced: boolean;
  /** `ViewState.catalog.reach_ly`: how far the telescopes resolve a new star. `null` hides
   *  the reach circle (the whole catalogue is already in range). */
  reachLy: number | null;
  /**
   * The whole state the members above were taken from, so the scene can read a fact it
   * does not have a member for (the year, the demo block) without the interface changing.
   */
  view?: ViewState;
}

export interface StarMapOptions {
  /** A star was clicked, or empty space was (null). */
  onSelect(name: string | null): void;
  /** The pointer moved onto or off a star. */
  onHover?(name: string | null): void;
  /** Frame time stayed over budget: the map is asking for "Reduce effects" to be switched on. */
  onAutoReduce?(): void;
}

/** The read-only view of the scene `window.__losMap` exposes in dev and `?debug=1` builds. */
export interface MapDebug {
  map: StarMap;
  /** Continuous generation the scene is drawn at. */
  sceneTime(): number;
  /** The generation it is gliding towards. */
  targetGeneration(): number;
  /** True while the glide is still running. */
  animating(): boolean;
  /** Distinct scene-time values sampled since the glide began, oldest first. */
  samples(): number[];
  /** Our transmissions and the reply windows as the timeline has them (radius, fade). */
  spheres(): DebugSphere[];
  /** Beams in flight, with their progress and caption; reply windows are listed, never drawn. */
  messageLines(): DebugMessageLine[];
  /** Systems one of our transmissions has reached. */
  messageRings(): string[];
  fleets(): DebugFleet[];
  /** Genesis arks in flight or landed (the colony glow is `stage >= 1`, i.e. `landed`). */
  arks(): DebugArk[];
  /** The leakage front in light-years at the current scene time. */
  leakageLy(): number;
  /** Names of the flashes still playing. */
  flashes(): string[];
  /** Systems whose caption says "no reply so far" this generation. */
  unansweredTags(): string[];
  /** The reach circle's radius in light-years, or null while hidden. */
  reachLy(): number | null;
  /** Objects in the animated layer, for the performance budget. */
  objectCount(): number;
  /** Rolling mean frame time in milliseconds while the map was rendering. */
  frameMs(): number;
  reduced(): boolean;
  /** The light fronts now drawn, each at its true radius. */
  fronts(): DebugFront[];
  /** True position in light-years (galactic Cartesian) of a drawn star, or null. */
  positionOf(name: string): { x: number; y: number; z: number } | null;
  /** True while the camera is drifting at rest. */
  drifting(): boolean;
  /** The zoom level now shown. */
  zoom(): ZoomLevel;
}

/** The zoom levels of the one board (DEMO_PLAN 4.1). */
export type ZoomLevel = "neighbourhood" | "reach" | "home";

declare global {
  interface Window {
    /** Set by `StarMap` in non-production builds and whenever the URL carries `?debug=1`. */
    __losMap?: MapDebug;
  }
}

/* ---------------------------------------------------------------- the view (DEMO_PLAN 4.6) */

const CAMERA_FOV = 24;
/**
 * The default view, as unit vectors in galactic coordinates. It is the reference frame's:
 * the line of sight runs about three degrees from the galactic centre, so the bulge of the
 * Milky Way is the backdrop because that is where it is.
 */
const HOME_FORWARD = new Vector3(0.9984008138, 0.0453812411, -0.033709908);
const HOME_UP = new Vector3(-0.021146801, 0.8528199585, 0.5217767063);
const HOME_RIGHT = new Vector3(0.0524273569, -0.5202294315, 0.8524158087);
/** Camera distance of the Neighbourhood, in light-years: about 45 across the height of the view. */
const NEIGHBOURHOOD_DISTANCE = 168;
/** Half-width, in light-years, a narrow window must still show around Sol at that zoom. */
const NEIGHBOURHOOD_MIN_HALF_WIDTH = 42;
/** The catalogue ends at 159 light-years; the Reach shows all of it. */
const REACH_RADIUS = 165;
/** Sol sits left of centre and a little high, where the dossier column leaves it room. */
const HOME_SHIFT_RIGHT = 6.5;
const HOME_SHIFT_UP = -1.5;
const FLIGHT_MS = 900;
/**
 * The Home view (DEMO_PLAN 3.5). Zooming in to within `HOME_ENTER_LY` of the target, nearer
 * than the nearest star is to the Sun, opens it and brings the Sun to the middle; zooming
 * back out past `HOME_LEAVE_LY` closes it.
 */
const HOME_ENTER_LY = 15.5;
const HOME_LEAVE_LY = 21;
const HOME_VIEW_DISTANCE = 12;
const MIN_CAMERA_DISTANCE = 10;

/** How long the map takes to glide from one generation to the next. */
const SCENE_TIME_MS = 1500;
/** A star joining the target list comes up to full light over this long. */
const DISCOVERY_FADE_MS = 1000;
/** Light of a star that is not on the target list (4.6). */
const UNLISTED_GAIN = 0.62;

/** The drift at rest: about a degree and a half over forty seconds, there and back. */
const DRIFT_AMPLITUDE = (0.75 * Math.PI) / 180;
const DRIFT_PERIOD_S = 80;
const DRIFT_DELAY_MS = 1200;

/** Frame time (ms) above which the map is considered to be struggling. */
const SLOW_FRAME_MS = 33;
/** How long it must stay there before something is given up. */
const SLOW_FRAME_WINDOW_MS = 2000;
/** How many scene-time samples the debug hook keeps per glide. */
const MAX_TIME_SAMPLES = 240;
/** Click slop: a pointer that moved further than this was a drag, not a click. */
const CLICK_SLOP_PX = 4;
/** A finger covers more than a cursor and never lands quite still. */
const TOUCH_SLOP_PX = 10;
const TOUCH_PICK_RADIUS_PX = 28;
/** Pick radius around the pointer, in CSS pixels. */
const PICK_RADIUS_PX = 18;
/** Stars the engine lists that the catalogue file does not hold (the WOW! source, a content pack). */
const EXTRA_STARS = 24;
/** How often, at most, the rectangles of the interface are read again. */
const REGION_REFRESH_MS = 250;
const REGION_SELECTOR =
  '[data-testid="region-status"], [data-testid="region-dossier"], [data-testid="region-ribbon"], [data-testid="hint"]';

/** Within this many light-years a star's caption is at its brightest (4.2). */
const NEAR_LY = 12;

const SELECTED_SLOTS: readonly Slot[] = ["l", "tl", "bl", "r", "tr", "br"];
const SOURCE_SLOTS: readonly Slot[] = ["l", "bl", "tl", "r", "br", "tr"];
const TARGET_SLOTS: readonly Slot[] = ["b", "bl", "br", "l", "r", "t", "tl", "tr"];
const SOL_SLOTS: readonly Slot[] = ["br", "r", "b", "tr", "bl"];

interface StarEntry {
  /** The engine's name for a listed system, the catalogue's otherwise; Sol is "Earth". */
  name: string;
  /** Index of its point in the catalogue draw call. */
  index: number;
  position: Vector3;
  distance: number;
  /** On the programme's target list: in `ViewState.systems[]`. */
  system: StarSystem | null;
  caption: Caption | null;
  /** The ring it wears while a selected front has passed it. */
  inside: Marker | null;
  /** `performance.now()` when the `system_discovered` fade-in started, or null. */
  fadeStart: number | null;
  /** Screen position this frame. */
  sx: number;
  sy: number;
  onScreen: boolean;
}

interface Flight {
  fromCamera: Vector3;
  toCamera: Vector3;
  fromTarget: Vector3;
  toTarget: Vector3;
  start: number;
}

/**
 * Whether to publish `window.__losMap`. The URL flag is what the Playwright specs use: they
 * run against a production build, where `import.meta.env` would otherwise switch the hook off.
 */
function debugEnabled(): boolean {
  if (import.meta.env.MODE !== "production") return true;
  try {
    return new URLSearchParams(window.location.search).get("debug") === "1";
  } catch {
    return false;
  }
}

/** The interface's scale factor (DEMO_PLAN 4.3): height / 1080, clamped to 0.75 to 2. */
function referenceUnit(): number {
  // The compact layout sets its type for a hand-held screen, whatever its height (styles/ui.css).
  if (window.matchMedia(COMPACT_QUERY).matches) return 1;
  return Math.min(2, Math.max(0.75, window.innerHeight / 1080));
}

/** Stars are drawn a little smaller than the type on a hand-held screen, or they run together. */
function starUnit(): number {
  return window.matchMedia(COMPACT_QUERY).matches ? 0.8 : referenceUnit();
}

/* ---------------------------------------------------------------- the map */

export class StarMap {
  private readonly host: HTMLElement;
  private readonly options: StarMapOptions;

  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera: PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly overlay: Overlay;

  /** The generated field's material: its points are at infinity and never change size. */
  private readonly starMaterial: ShaderMaterial;
  /** The catalogue's and the flashes': the same program, sized by the zoom (see `starScale`). */
  private readonly catalogueMaterial: ShaderMaterial;
  private readonly sky: Sky;
  private readonly field: Starfield;
  private readonly stars: Points<BufferGeometry, ShaderMaterial>;
  private readonly starPosition: BufferAttribute;
  private readonly starColor: BufferAttribute;
  private readonly starSize: BufferAttribute;
  private readonly starGain: BufferAttribute;
  /** The layer of things in flight: fronts, beams, fleets, arks, flashes. */
  private readonly effects: SceneEffects;

  private readonly entries = new Map<string, StarEntry>();
  private readonly sol: StarEntry;
  /** The entries on the target list, Sol first: the stars that can carry a caption. */
  private listed: StarEntry[] = [];
  private starCount = 0;
  private readonly reticle: Marker;
  private readonly homeView: HomeView;
  private homeActive = false;
  /** The star the Home view is open around: the Sun, unless another was asked for. */
  private homeStar: StarEntry;
  /**
   * Screen x, y and core half-width of the stars this frame: the listed ones in `listed`
   * order, then the rest on screen.
   */
  private readonly starPoints = new Float32Array((1 + CATALOGUE.length + EXTRA_STARS) * 3);
  private starPointCount = 0;
  private regions: Rect[] = [];
  private regionsReadAt = 0;

  private scale: ScaleMode = "compressed";
  /** The generation of the last state applied (scene time glides towards it). */
  private stateGeneration = 1;
  private view: MapViewState | null = null;
  private selected: string | null = null;
  private hovered: string | null = null;

  private dirty = true;
  private raf = 0;
  private started = false;
  private flight: Flight | null = null;
  private disposed = false;

  /* -------------------------------------------------------------- scene time */

  private readonly clock = new Clock();
  /** Continuous generation the scene is drawn at. */
  private sceneTime = 1;
  private timeFrom = 1;
  private timeTo = 1;
  private timeStart = 0;
  private timeAnimating = false;
  /** False until the first `update()`, which seats scene time without animating. */
  private hasState = false;
  private timeSamples: number[] = [];

  private reduced = false;
  /** Frames rendered so far; `__los.ready` waits for the first. */
  private framesDrawn = 0;
  private unregister: () => void = () => {};
  private unsubscribeLang: () => void = () => {};
  /** Rolling mean frame time, in milliseconds, over rendered frames. */
  private frameMs = 16;
  private lastFrameAt = 0;
  private slowSince = 0;
  private autoReduced = false;

  /* -------------------------------------------------------------- drift */

  /** `performance.now()` since which nothing but the drift has moved, or 0. */
  private restSince = 0;
  /** Milliseconds the camera has spent drifting: the drift's own clock, so a pause is not a jump. */
  private driftClock = 0;
  /** `performance.now()` of the last drifting frame, or 0 after a pause. */
  private driftAt = 0;
  private driftAngle = 0;
  /** The system's "reduce motion" setting: the drift respects it without being asked. */
  private readonly stillness = window.matchMedia("(prefers-reduced-motion: reduce)");
  private driftSlowSince = 0;
  /** Set once the renderer has shown it cannot carry a continuous frame; the drift stays off. */
  private driftGivenUp = false;
  private driftedThisFrame = false;

  private readonly resizeObserver: ResizeObserver;
  private pointerDown: { x: number; y: number } | null = null;

  private viewWidth = 1;
  private viewHeight = 1;
  private unit = 1;
  private readonly offset = new Vector3();

  constructor(host: HTMLElement, options: StarMapOptions) {
    this.host = host;
    this.options = options;
    if (getComputedStyle(host).position === "static") host.style.position = "relative";

    this.renderer = new WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x020308, 1);
    this.renderer.domElement.classList.add("scene-canvas", "star-map-canvas");
    this.renderer.domElement.dataset["testid"] = "scene-canvas";
    host.appendChild(this.renderer.domElement);
    this.overlay = new Overlay(host);

    this.camera = new PerspectiveCamera(CAMERA_FOV, 1, 1, 20000);
    // Before the controls exist: they take their idea of "up" from the camera once.
    this.camera.up.copy(HOME_UP);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.5;
    this.controls.minDistance = MIN_CAMERA_DISTANCE;
    this.controls.maxDistance = 2600;
    this.controls.addEventListener("change", this.requestRender);

    this.unit = referenceUnit();
    this.starMaterial = createStarMaterial(starUnit() * this.renderer.getPixelRatio());
    this.catalogueMaterial = createStarMaterial(starUnit() * this.renderer.getPixelRatio());
    this.sky = createSky(this.renderer);
    this.field = createStarfield(this.starMaterial);

    const capacity = 1 + CATALOGUE.length + EXTRA_STARS;
    const geometry = new BufferGeometry();
    this.starPosition = new BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage);
    this.starColor = new BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage);
    this.starSize = new BufferAttribute(new Float32Array(capacity), 1).setUsage(DynamicDrawUsage);
    this.starGain = new BufferAttribute(new Float32Array(capacity), 1).setUsage(DynamicDrawUsage);
    geometry.setAttribute("position", this.starPosition);
    geometry.setAttribute("aColor", this.starColor);
    geometry.setAttribute("aSize", this.starSize);
    geometry.setAttribute("aGain", this.starGain);
    this.stars = new Points(geometry, this.catalogueMaterial);
    this.stars.name = "catalogue";
    this.stars.frustumCulled = false;

    this.sol = this.addStar("Earth", 0, 0, 0, "G2V");
    this.homeStar = this.sol;
    for (const star of CATALOGUE) {
      const p = galactic(star.ra, star.dec, star.distance);
      this.addStar(star.name, p.x, p.y, p.z, star.spectral_type).distance = star.distance;
    }
    this.syncStarBuffers();

    this.reticle = this.overlay.marker("reticle", "scene-reticle");
    this.reticle.reserve = 24;
    this.homeView = new HomeView(this.overlay.layer);
    this.homeView.onChange = this.requestRender;
    this.homeView.onBack = () => this.returnToStars();

    this.effects = new SceneEffects(
      {
        positionOf: (name) => this.positionOf(name),
        overlay: this.overlay,
        requestRender: this.requestRender,
      },
      this.catalogueMaterial,
      documentLookTokens(),
    );
    this.scene.add(this.sky.mesh, this.field, this.stars, this.effects.root);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
    this.home();
    this.started = true;

    this.renderer.domElement.addEventListener("pointerdown", this.onPointerDown);
    this.renderer.domElement.addEventListener("pointerup", this.onPointerUp);
    this.renderer.domElement.addEventListener("pointermove", this.onPointerMove);
    this.renderer.domElement.addEventListener("pointerleave", this.onPointerLeave);
    this.renderer.domElement.addEventListener("webglcontextlost", this.onContextLost);
    this.overlay.layer.addEventListener("wheel", this.onCaptionWheel, { passive: false });

    this.unsubscribeLang = onLangChange(() => this.relabel());
    // A caption measured before its face arrived has the fallback's width.
    void document.fonts?.ready.then(() => {
      if (this.disposed) return;
      this.overlay.invalidateSizes();
      this.homeView.invalidate();
      this.requestRender();
    });

    // Every program the map will ever use, compiled now and not at the first handover.
    this.renderer.compile(this.scene, this.camera);

    if (debugEnabled()) window.__losMap = this.debug();
    this.unregister = register("scene", {
      info: () => this.renderInfo(),
      // At rest: the state the store last sent has been drawn and nothing is in motion
      // but the drift, which never ends and so cannot be waited for.
      ready: () => this.hasState && this.framesDrawn > 0 && !this.dirty && !this.timeAnimating && !this.flight,
    });

    this.raf = requestAnimationFrame(this.tick);
  }

  /** The counters `window.__los.info()` reports for the scene (DEMO_PLAN 5.4 and 5.5). */
  private renderInfo(): Record<string, unknown> {
    const info = this.renderer.info;
    const gl = this.renderer.getContext();
    const unmasked = gl.getExtension("WEBGL_debug_renderer_info");
    return {
      // Of the last frame drawn: an idle map draws nothing, so these do not fall to zero.
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      points: info.render.points,
      programs: info.programs?.length ?? 0,
      textures: info.memory.textures,
      frameMs: Math.round(this.frameMs * 100) / 100,
      gpu: String(gl.getParameter(unmasked ? unmasked.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
      framesDrawn: this.framesDrawn,
      geometries: info.memory.geometries,
      objects: this.effects.objectCount(),
      stars: this.starCount,
      listedStars: this.listed.length,
      captions: this.overlay.placed,
      fronts: this.effects.debugFronts().length,
      zoom: this.zoomLevel(),
      drifting: this.drifting(),
    };
  }

  /** The `window.__losMap` view; built once and handed out in dev/`?debug=1` builds only. */
  private debug(): MapDebug {
    return {
      map: this,
      sceneTime: () => this.sceneTime,
      targetGeneration: () => this.timeTo,
      animating: () => this.timeAnimating,
      samples: () => [...this.timeSamples],
      spheres: () => this.effects.debugSpheres(),
      messageLines: () => this.effects.debugMessageLines(this.sceneTime),
      messageRings: () => this.deliveredSystems(),
      fleets: () => this.effects.debugFleets(),
      arks: () => this.effects.debugArks(),
      leakageLy: () => this.effects.debugLeakageLy(),
      flashes: () => this.effects.debugFlashes(),
      unansweredTags: () => this.effects.debugUnansweredTags(),
      reachLy: () => this.view?.reachLy ?? null,
      objectCount: () => this.effects.objectCount(),
      frameMs: () => this.frameMs,
      reduced: () => this.reduced,
      fronts: () => this.effects.debugFronts(),
      positionOf: (name) => {
        const p = this.positionOf(name);
        return p ? { x: p.x, y: p.y, z: p.z } : null;
      },
      drifting: () => this.drifting(),
      zoom: () => this.zoomLevel(),
    };
  }

  /* ------------------------------------------------------------ stars */

  private addStar(name: string, x: number, y: number, z: number, spectralType: string | null): StarEntry {
    const entry: StarEntry = {
      name,
      index: this.starCount,
      position: new Vector3(x, y, z),
      distance: 0,
      system: null,
      caption: null,
      inside: null,
      fadeStart: null,
      sx: 0,
      sy: 0,
      onScreen: false,
    };
    this.starCount += 1;
    this.entries.set(name, entry);
    this.paintStar(entry, spectralType);
    return entry;
  }

  /** True colour from temperature, size from luminosity (DEMO_PLAN 4.2 and 4.6). */
  private paintStar(entry: StarEntry, spectralType: string | null): void {
    const phys = physical(spectralType);
    const [r, g, b] = blackbodySrgb(phys.teff);
    this.starColor.setXYZ(entry.index, r, g, b);
    this.starSize.setX(entry.index, starSizePx(phys.logL));
  }

  private syncStarBuffers(): void {
    for (const entry of this.entries.values()) {
      this.starPosition.setXYZ(entry.index, entry.position.x, entry.position.y, entry.position.z);
      this.starGain.setX(entry.index, this.gainOf(entry, performance.now()));
    }
    this.starPosition.needsUpdate = true;
    this.starColor.needsUpdate = true;
    this.starSize.needsUpdate = true;
    this.starGain.needsUpdate = true;
    this.applyDrawRange();
  }

  /** Every star on the board; in the Home view only the one it is open around. */
  private applyDrawRange(): void {
    if (this.homeActive) this.stars.geometry.setDrawRange(this.homeStar.index, 1);
    else this.stars.geometry.setDrawRange(0, this.starCount);
  }

  /**
   * Half the width, in reference pixels, of the bright middle of a star's image: what a
   * caption beside it must stay off. A tenth of the point size, which is where the halo has
   * fallen to the sky's own level.
   */
  private coreOf(entry: StarEntry): number {
    return Math.max(3, this.starSize.getX(entry.index) * 0.1);
  }

  private gainOf(entry: StarEntry, now: number): number {
    if (entry === this.sol) return 1;
    if (!entry.system) return entry.index < 1 + CATALOGUE.length ? UNLISTED_GAIN : 0;
    if (entry.fadeStart === null) return 1;
    const k = Math.min(1, (now - entry.fadeStart) / DISCOVERY_FADE_MS);
    return UNLISTED_GAIN + (1 - UNLISTED_GAIN) * k;
  }

  /** True position, in light-years, of a star the map draws; `effects.ts` asks by name. */
  private positionOf(name: string): Vector3 | null {
    return this.entries.get(name)?.position ?? null;
  }

  private syncSystems(systems: readonly StarSystem[]): void {
    const seen = new Set<string>();
    for (const system of systems) {
      seen.add(system.name);
      let entry = this.entries.get(system.name);
      if (!entry) {
        if (this.starCount >= this.starPosition.count) {
          reportError(`scene: no room to draw "${system.name}" (${this.starCount} stars)`);
          continue;
        }
        entry = this.addStar(system.name, 0, 0, 0, system.spectral_type);
      }
      // The engine's coordinates are the ones drawn, also for a star the catalogue file holds.
      const p = positionForSystem(system);
      entry.position.set(p.x, p.y, p.z);
      entry.distance = system.distance;
      entry.system = system;
      this.paintStar(entry, system.spectral_type);
    }
    for (const entry of this.entries.values()) {
      if (entry === this.sol || seen.has(entry.name)) continue;
      entry.system = null;
      entry.fadeStart = null;
    }
    this.listed = [this.sol];
    for (const entry of this.entries.values()) if (entry.system) this.listed.push(entry);
    // Nearest first: the order captions are placed in (4.5).
    this.listed.sort((a, b) => a.distance - b.distance);
    this.syncStarBuffers();
  }

  /* ------------------------------------------------------------ captions */

  private captionOf(entry: StarEntry): Caption {
    if (entry.caption) return entry.caption;
    const isSol = entry === this.sol;
    const caption = this.overlay.caption(
      `star:${entry.name}`,
      isSol ? "scene-star scene-sol star-label star-label-earth" : "scene-star star-label star-label-system",
    );
    caption.el.dataset["testid"] = "star-label";
    caption.el.dataset["star"] = entry.name;
    if (!isSol) {
      const name = entry.name;
      caption.el.addEventListener("click", (event) => {
        event.stopPropagation();
        this.options.onSelect(name);
      });
      caption.el.addEventListener("pointerenter", () => this.setHovered(name));
      caption.el.addEventListener("pointerleave", () => this.setHovered(null));
    } else {
      caption.el.addEventListener("click", (event) => {
        event.stopPropagation();
        this.openSystem(null);
      });
    }
    entry.caption = caption;
    return caption;
  }

  /** Rewrites every star's caption: after a state change, a selection, a hover, a language change. */
  private relabelStars(): void {
    const keep = new Set<string>(["reticle"]);
    for (const entry of this.listed) {
      const caption = this.captionOf(entry);
      keep.add(caption.key);
      if (entry === this.sol) {
        this.overlay.setContent(caption, [{ text: t("scene.sol"), role: "name" }]);
        caption.priority = 100;
        caption.gap = 12;
        caption.slots = SOL_SLOTS;
        caption.el.title = t("scene.sol.open");
        continue;
      }
      const system = entry.system;
      if (!system) continue;
      const selected = entry.name === this.selected;
      const hovered = entry.name === this.hovered;
      const role = this.effects.roleOf(entry.name);
      const shown = starName(entry.name);
      const distance = distanceText(system.distance);
      const lines: CaptionLine[] = [{ text: shown.text, role: "name", verbatim: shown.verbatim }];

      if (selected) lines.push({ text: t("scene.star.seen_as_of", { distance, y: system.observed_year }) });
      if (role?.kind === "source") {
        lines.push({
          text:
            role.launchYear === null
              ? t("scene.fleet.seen_undated")
              : t("scene.fleet.seen", { y: role.launchYear }),
          testid: "fleet-seen",
          source: entry.name,
        });
      } else if (role?.kind === "target" && !selected) {
        lines.push({
          text: role.arrivalYear === null ? distance : t("scene.target.reached", { distance, y: role.arrivalYear }),
        });
      } else if (role?.kind === "unanswered" && !selected) {
        lines.push({ text: t("scene.star.no_reply", { distance }) });
      } else if (!selected) {
        lines.push({ text: distance });
      }
      this.overlay.setContent(caption, lines);
      // The short unit of the line above, in words, one gesture away.
      caption.el.title = t("glossary.light_year.text");

      const data = caption.el.dataset;
      const featured = selected || role?.kind === "source" || role?.kind === "target";
      const tier = system.distance <= NEAR_LY ? "near" : system.distance <= LY_PER_GENERATION ? "mid" : "far";
      this.setData(caption, "tier", featured ? null : tier);
      // A selected star is captioned as the selection, in ink; only a threat keeps its colour.
      this.setData(caption, "role", role?.kind === "source" ? "threat" : role?.kind === "target" && !selected ? "ours" : null);
      this.setData(caption, "selected", selected ? "true" : null);
      this.setData(caption, "hovered", hovered ? "true" : null);
      data["mood"] = moodFor(system.knowledge, system.description);
      data["seeded"] = system.is_seeded ? "true" : "false";
      data["contacted"] = system.contacted ? "true" : "false";

      caption.order = system.distance;
      if (selected) {
        caption.priority = 95;
        caption.gap = 34;
        caption.slots = SELECTED_SLOTS;
        caption.marker = this.reticle;
        caption.keepsClose = false;
      } else if (role?.kind === "source") {
        caption.priority = 88;
        caption.gap = 30;
        caption.slots = SOURCE_SLOTS;
        caption.marker = this.effects.seenMarkerOf(entry.name);
        caption.keepsClose = false;
      } else if (role?.kind === "target") {
        caption.priority = 84;
        caption.gap = 22;
        caption.slots = TARGET_SLOTS;
        caption.marker = this.effects.aimMarkerOf(entry.name);
        caption.keepsClose = false;
      } else {
        caption.priority = hovered ? 50 : 10;
        caption.gap = 11;
        caption.slots = DEFAULT_SLOTS;
        caption.marker = null;
        caption.keepsClose = true;
      }
    }
    this.overlay.prune((key) => keep.has(key) || !key.startsWith("star:"));
    for (const entry of this.entries.values()) {
      if (entry.caption && !keep.has(entry.caption.key)) entry.caption = null;
    }
  }

  /** Sets or removes a data attribute, and re-measures the caption when its styling changed. */
  private setData(caption: Caption, name: string, value: string | null): void {
    const current = caption.el.dataset[name] ?? null;
    if (current === value) return;
    if (value === null) delete caption.el.dataset[name];
    else caption.el.dataset[name] = value;
    caption.stale = true;
  }

  /** Everything the map writes, written again: the language changed. */
  private relabel(): void {
    this.relabelStars();
    this.effects.relabel();
    this.homeView.relabel();
    this.overlay.invalidateSizes();
    this.requestRender();
  }

  /** Systems one of our transmissions has reached, by the generation the state describes. */
  private deliveredSystems(): string[] {
    const names: string[] = [];
    for (const system of this.view?.systems ?? []) {
      if (system.messages_sent.some((message) => message.arrival_gen <= this.stateGeneration)) names.push(system.name);
    }
    return names;
  }

  /* ------------------------------------------------------------ public API */

  /** Applies a new game state to the scene. */
  update(view: MapViewState): void {
    if (this.disposed) return;
    const scaleChanged = view.scale !== this.scale;
    this.view = view;
    this.stateGeneration = view.generation;
    this.scale = view.scale;

    this.syncSystems(view.systems);
    this.setReduced(view.reduced);
    this.setGeneration(view.generation);
    const chosen = view.selected !== this.selected ? view.selected : null;
    this.selected = view.selected;
    if (this.homeActive) this.homeView.setSubject(this.homeName(), view.view?.year ?? 0);
    this.effects.applyState({
      generation: view.generation,
      year: view.view?.year ?? null,
      systems: view.systems,
      threats: view.threats,
      broadcastRadius: view.broadcastRadius,
      genesisWorlds: view.genesisWorlds,
      reachLy: view.reachLy,
      selected: view.selected,
    });
    this.relabelStars();
    this.regionsReadAt = 0;
    if (scaleChanged && this.started) this.home();
    // A star chosen from a list while another system is open: the map goes to the star.
    else if (this.homeActive && chosen !== null && chosen !== this.homeStar.name) this.focus(chosen);
    this.requestRender();
  }

  /**
   * The events of one `perform()` call, in order. Every one of them is decoration: the map
   * would still be correct without them, which is why "Reduce effects" can drop them whole.
   */
  playEvents(events: readonly GameEvent[]): void {
    if (this.disposed || events.length === 0) return;
    if (!this.reduced) {
      for (const event of events) {
        if (event.kind !== "system_discovered") continue;
        const entry = this.entries.get(event.data.system);
        if (entry) entry.fadeStart = performance.now();
      }
    }
    this.effects.playEvents(events);
    this.requestRender();
  }

  /** "Reduce effects": no glide, no drift, no flashes; everything the state says is still drawn. */
  setReduced(reduced: boolean): void {
    if (this.reduced === reduced) return;
    this.reduced = reduced;
    this.overlay.layer.dataset["reduced"] = reduced ? "true" : "false";
    this.effects.setReduced(reduced);
    this.requestRender();
  }

  /**
   * Starts the glide of scene time towards `generation`. The first state to arrive seats the
   * clock outright - there is nothing to animate from when the map has just opened.
   */
  private setGeneration(generation: number): void {
    if (!this.hasState || this.reduced) {
      this.hasState = true;
      this.sceneTime = generation;
      this.timeFrom = generation;
      this.timeTo = generation;
      this.timeAnimating = false;
      return;
    }
    if (generation === this.timeTo) return;
    this.timeFrom = this.sceneTime;
    this.timeTo = generation;
    this.timeStart = performance.now();
    this.timeAnimating = true;
    this.timeSamples = [];
    this.requestRender();
  }

  /** Marks one system (or nothing) as selected; the caller owns the actual selection state. */
  select(name: string | null): void {
    if (this.selected === name) return;
    this.selected = name;
    if (this.view) this.update({ ...this.view, selected: name });
  }

  /** Flies the camera to a system, keeping the current viewing direction. */
  focus(name: string | null): void {
    const entry = name ? this.entries.get(name) : null;
    if (!entry) return;
    this.leaveHome();
    const target = entry.position.clone();
    const offset = this.camera.position.clone().sub(this.controls.target);
    // Never so near that the flight would open the Home view around another star.
    offset.setLength(Math.max(HOME_LEAVE_LY + 3, Math.min(offset.length(), 60)));
    this.startFlight(target.clone().add(offset), target);
  }

  /** Returns the camera to the default view of the zoom level in force. */
  home(): void {
    this.leaveHome();
    const target = new Vector3()
      .addScaledVector(HOME_RIGHT, this.scale === "true" ? 0 : HOME_SHIFT_RIGHT)
      .addScaledVector(HOME_UP, this.scale === "true" ? 0 : HOME_SHIFT_UP);
    const position = target.clone().addScaledVector(HOME_FORWARD, -this.homeDistance());
    if (!this.started) {
      // Called from the constructor: place the camera outright, no animation.
      this.camera.position.copy(position);
      this.controls.target.copy(target);
      this.controls.update();
      return;
    }
    this.startFlight(position, target);
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /** The zoom level now shown. */
  zoomLevel(): ZoomLevel {
    return this.homeActive ? "home" : ZOOM_OF_SCALE[this.scale];
  }

  /**
   * Goes to a zoom level. The Neighbourhood and the Reach are the store's two scales, so the
   * map can only return to the one in force; the Home view is the map's own and opens here
   * or by zooming in.
   */
  zoomTo(level: ZoomLevel): void {
    if (level === "home") this.openSystem(null);
    else this.home();
  }

  /** The star whose system is open, `null` for the Sun's; `undefined` when the stars are shown. */
  openedSystem(): string | null | undefined {
    return this.homeActive ? this.homeName() : undefined;
  }

  /** Opens the system of a star (`null`: the Solar System) at the second zoom level. */
  openSystem(name: string | null): void {
    const entry = name === null ? this.sol : this.entries.get(name);
    if (entry) this.enterHome(entry);
  }

  /** Back to the board: to the default view from the Sun, to the star itself from another. */
  returnToStars(): void {
    if (this.homeStar === this.sol) this.home();
    else this.focus(this.homeStar.name);
  }

  private homeName(): string | null {
    return this.homeStar === this.sol ? null : this.homeStar.name;
  }

  /**
   * The part of the view the interface leaves free, in the layer's pixels: the view less a
   * column on the right or left and a strip along the bottom, when a region is one.
   */
  private freeArea(): Rect {
    const free = { x: 0, y: 0, w: this.viewWidth, h: this.viewHeight };
    for (const region of this.regions) {
      const tall = region.h > this.viewHeight * 0.5;
      const wide = region.w > this.viewWidth * 0.5;
      if (wide && region.y > this.viewHeight * 0.5) free.h = Math.min(free.h, region.y - free.y);
      else if (tall && region.x > this.viewWidth * 0.5) free.w = Math.min(free.w, region.x - free.x);
      else if (tall && region.x + region.w < this.viewWidth * 0.5) {
        free.w -= region.x + region.w - free.x;
        free.x = region.x + region.w;
      }
    }
    return free;
  }

  /** Opens the Home view around `star` and flies it to the middle of the free part of the view. */
  private enterHome(star: StarEntry): void {
    if (this.homeActive && this.homeStar === star) return;
    this.homeActive = true;
    this.homeStar = star;
    this.setHovered(null);
    this.homeView.setSubject(this.homeName(), this.view?.view?.year ?? 0);
    this.homeView.setVisible(true);
    // The drawing is in astronomical units on its own scale: the stars and the light in
    // flight, which are in light-years, are not drawn through it. Its own star stays.
    this.applyDrawRange();
    this.effects.root.visible = false;
    this.regionsReadAt = 0;
    this.readRegions(performance.now());
    const free = this.freeArea();
    const lyPerPixel = (2 * HOME_VIEW_DISTANCE * Math.tan((CAMERA_FOV * Math.PI) / 360)) / this.viewHeight;
    const dx = (free.x + free.w / 2 - this.viewWidth / 2) * lyPerPixel;
    const dy = (free.y + free.h / 2 - this.viewHeight / 2) * lyPerPixel;
    this.camera.updateMatrixWorld();
    const right = new Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    const back = new Vector3().setFromMatrixColumn(this.camera.matrixWorld, 2);
    // The middle of the screen looks at `target`; the star is then dx to the right of it and
    // dy below.
    const target = star.position.clone().addScaledVector(right, -dx).addScaledVector(up, dy);
    this.startFlight(target.clone().addScaledVector(back, HOME_VIEW_DISTANCE), target);
  }

  private leaveHome(): void {
    if (!this.homeActive) return;
    this.homeActive = false;
    this.homeView.setVisible(false);
    this.homeView.select(null);
    this.applyDrawRange();
    this.effects.root.visible = true;
    this.requestRender();
  }

  /** The star the camera is closing in on: the selected one if it is nearer than the Sun. */
  private starAhead(): StarEntry {
    const chosen = this.selected === null ? undefined : this.entries.get(this.selected);
    if (!chosen) return this.sol;
    const at = this.controls.target;
    return chosen.position.distanceTo(at) < this.sol.position.distanceTo(at) ? chosen : this.sol;
  }

  /** Zooming in past the nearest star opens the Home view; zooming back out closes it. */
  private stepZoomLevel(distance: number): void {
    if (this.flight || this.pointerDown || !this.hasState) return;
    if (!this.homeActive && distance < HOME_ENTER_LY) this.enterHome(this.starAhead());
    else if (this.homeActive && distance > HOME_LEAVE_LY) this.leaveHome();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unregister();
    this.unsubscribeLang();
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();

    this.overlay.layer.removeEventListener("wheel", this.onCaptionWheel);
    this.renderer.domElement.removeEventListener("pointerdown", this.onPointerDown);
    this.renderer.domElement.removeEventListener("pointerup", this.onPointerUp);
    this.renderer.domElement.removeEventListener("pointermove", this.onPointerMove);
    this.renderer.domElement.removeEventListener("pointerleave", this.onPointerLeave);
    this.renderer.domElement.removeEventListener("webglcontextlost", this.onContextLost);
    this.controls.removeEventListener("change", this.requestRender);
    this.controls.dispose();

    this.effects.dispose();
    this.homeView.dispose();
    this.overlay.dispose();
    this.entries.clear();
    this.listed = [];
    this.stars.geometry.dispose();
    this.field.geometry.dispose();
    this.sky.dispose();
    this.starMaterial.dispose();
    this.catalogueMaterial.dispose();
    if (window.__losMap?.map === this) delete window.__losMap;

    this.scene.clear();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /* ------------------------------------------------------------ interaction */

  private setHovered(name: string | null): void {
    if (this.hovered === name) return;
    this.hovered = name;
    this.relabelStars();
    this.options.onHover?.(name);
    this.requestRender();
  }

  /** A caption takes the pointer but not the wheel: the camera controls hear the canvas only. */
  private readonly onCaptionWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.renderer.domElement.dispatchEvent(new WheelEvent("wheel", event));
  };

  private readonly onPointerDown = (event: PointerEvent): void => {
    this.pointerDown = { x: event.clientX, y: event.clientY };
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    const start = this.pointerDown;
    this.pointerDown = null;
    if (!start) return;
    const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
    if (moved > (event.pointerType === "touch" ? TOUCH_SLOP_PX : CLICK_SLOP_PX)) return; // that was an orbit drag
    if (this.homeActive) {
      // Empty sky in the Home view: the body selection is dropped, the star's is not touched.
      this.homeView.select(null);
      return;
    }
    const picked = this.pick(event, true);
    // The Sun is not a target of the programme: a click on it opens the Solar System.
    if (picked === this.sol.name) this.openSystem(null);
    else this.options.onSelect(picked);
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (event.pointerType === "touch") return; // a finger does not hover
    if (this.pointerDown || this.homeActive) return; // dragging the camera, or no stars to hover
    this.setHovered(this.pick(event, false));
  };

  private readonly onPointerLeave = (): void => {
    this.setHovered(null);
  };

  private readonly onContextLost = (): void => {
    reportError("scene: the WebGL context was lost");
  };

  /**
   * Screen-space picking among the listed stars: the nearest one within `PICK_RADIUS_PX`.
   * Two stars can share a pixel (Proxima and Alpha Centauri are a sixth of a light-year
   * apart), so a click on the star already selected moves on to the next one under the pointer.
   */
  private pick(event: PointerEvent, cycle: boolean): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;

    const reach = event.pointerType === "touch" ? TOUCH_PICK_RADIUS_PX : PICK_RADIUS_PX;
    let best: StarEntry | null = null;
    let bestDistance = reach;
    let next: StarEntry | null = null;
    let nextDistance = reach;
    let selectedDistance = Number.POSITIVE_INFINITY;
    for (const entry of this.listed) {
      if (!entry.onScreen) continue;
      const d = Math.hypot(entry.sx - px, entry.sy - py);
      if (d >= reach) continue;
      if (entry.name === this.selected) selectedDistance = d;
      if (d < bestDistance) {
        bestDistance = d;
        best = entry;
      }
    }
    if (!cycle || !Number.isFinite(selectedDistance)) return best?.name ?? null;
    // The nearest candidate that is farther from the pointer than the selected one; when the
    // selected one is the farthest, the cycle starts again at the nearest.
    for (const entry of this.listed) {
      if (entry === this.sol || !entry.onScreen || entry.name === this.selected) continue;
      const d = Math.hypot(entry.sx - px, entry.sy - py);
      if (d >= reach || d < selectedDistance) continue;
      if (d < nextDistance) {
        nextDistance = d;
        next = entry;
      }
    }
    return (next ?? best)?.name ?? null;
  }

  /* ------------------------------------------------------------ camera / loop */

  /** Camera distance of the zoom level in force, for the current aspect ratio. */
  private homeDistance(): number {
    const tan = Math.tan((CAMERA_FOV * Math.PI) / 360);
    const aspect = Math.max(0.2, this.camera.aspect);
    if (this.scale === "true") return (REACH_RADIUS * 1.06) / (tan * Math.min(1, aspect));
    return Math.max(NEIGHBOURHOOD_DISTANCE, NEIGHBOURHOOD_MIN_HALF_WIDTH / (tan * aspect));
  }

  private startFlight(toCamera: Vector3, toTarget: Vector3): void {
    // A flight seats the camera exactly, so the swing starts again from the middle.
    this.driftClock = 0;
    this.driftAngle = 0;
    this.flight = {
      fromCamera: this.camera.position.clone(),
      toCamera,
      fromTarget: this.controls.target.clone(),
      toTarget,
      start: performance.now(),
    };
    this.requestRender();
  }

  private stepFlight(now: number): void {
    const flight = this.flight;
    if (!flight) return;
    const p = Math.min(1, (now - flight.start) / FLIGHT_MS);
    const eased = easeInOut(p);
    this.camera.position.lerpVectors(flight.fromCamera, flight.toCamera, eased);
    this.controls.target.lerpVectors(flight.fromTarget, flight.toTarget, eased);
    if (p >= 1) this.flight = null;
    this.dirty = true;
  }

  private drifting(): boolean {
    return (
      !this.reduced &&
      !this.driftGivenUp &&
      this.hasState &&
      !this.flight &&
      !this.timeAnimating &&
      !this.pointerDown &&
      !this.stillness.matches
    );
  }

  /**
   * The drift at rest (DEMO_PLAN 4.1): the camera swings about a degree and a half around
   * its target and back, so that near stars move against far ones and depth can be read.
   */
  private stepDrift(now: number): void {
    this.driftedThisFrame = false;
    if (!this.drifting()) {
      this.restSince = 0;
      this.driftAt = 0;
      return;
    }
    if (this.restSince === 0) {
      this.restSince = now;
      return;
    }
    if (now - this.restSince < DRIFT_DELAY_MS) return;
    // A long frame is not a long swing: the clock takes at most a tenth of a second from it.
    if (this.driftAt !== 0) this.driftClock += Math.min(100, now - this.driftAt);
    this.driftAt = now;
    const wanted = DRIFT_AMPLITUDE * Math.sin((2 * Math.PI * this.driftClock) / (DRIFT_PERIOD_S * 1000));
    const delta = wanted - this.driftAngle;
    this.driftAngle = wanted;
    this.offset.copy(this.camera.position).sub(this.controls.target).applyAxisAngle(this.camera.up, delta);
    this.camera.position.copy(this.controls.target).add(this.offset);
    this.driftedThisFrame = true;
  }

  private resize(): void {
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    this.viewWidth = width;
    this.viewHeight = height;
    this.unit = referenceUnit();
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.starMaterial.uniforms["uPixelScale"]!.value = starUnit() * this.renderer.getPixelRatio();
    this.overlay.layer.dataset["compact"] = this.unit < 0.9 ? "true" : "false";
    this.overlay.invalidateSizes();
    this.homeView.invalidate();
    this.regionsReadAt = 0;
    this.requestRender();
  }

  /** Marks the scene as needing one more frame; the loop is idle until this is called. */
  readonly requestRender = (): void => {
    this.dirty = true;
  };

  /**
   * The rectangles of the interface's three regions and of a hint while one is up, in the
   * layer's pixels, so no caption goes under them. Found by their test ids: the scene knows
   * nothing else of the interface.
   */
  private readRegions(now: number): void {
    if (now - this.regionsReadAt < REGION_REFRESH_MS) return;
    this.regionsReadAt = now;
    const origin = this.overlay.layer.getBoundingClientRect();
    const found = document.querySelectorAll(REGION_SELECTOR);
    let n = 0;
    for (const element of found) {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      // A tab of the compact layout covers the whole map: there is nothing to keep clear of.
      if (box.width >= origin.width && box.height >= origin.height) continue;
      const rect = this.regions[n] ?? (this.regions[n] = { x: 0, y: 0, w: 0, h: 0 });
      rect.x = box.left - origin.left;
      rect.y = box.top - origin.top;
      rect.w = box.width;
      rect.h = box.height;
      n += 1;
    }
    this.regions.length = n;
  }

  /** Projects the listed stars and says which captions and markers are drawn this frame. */
  private markOverlay(): void {
    this.overlay.beginFrame();
    if (this.homeActive) {
      // The Home view is a drawing on its own scale: no caption of the light-year board is
      // drawn through it. It stays centred on the star the scene draws.
      const sun = this.overlay.project(this.homeStar.position, this.camera);
      this.homeView.layout(sun.x, sun.y, this.freeArea(), this.viewWidth, this.viewHeight, this.unit, this.regions);
      this.starPointCount = 0;
      for (const entry of this.listed) entry.onScreen = false;
      return;
    }
    const edge = 30 * this.unit;
    let n = 0;
    for (const entry of this.listed) {
      const at = this.overlay.project(entry.position, this.camera);
      entry.sx = at.x;
      entry.sy = at.y;
      entry.onScreen =
        at.visible && at.x >= edge && at.y >= edge && at.x <= this.viewWidth - edge && at.y <= this.viewHeight - edge;
      this.starPoints[n * 3] = at.visible ? at.x : -1e6;
      this.starPoints[n * 3 + 1] = at.visible ? at.y : -1e6;
      this.starPoints[n * 3 + 2] = this.coreOf(entry);
      const caption = entry.caption;
      if (caption) {
        caption.anchor.copy(entry.position);
        caption.star = n;
        caption.used = entry.onScreen;
      }
      n += 1;
    }
    // The rest of the catalogue has no captions of its own, but an ordinary caption keeps
    // off those stars too: a plate over a star nobody named would still hide a star.
    for (const entry of this.entries.values()) {
      if (entry.system || entry === this.sol) continue;
      const at = this.overlay.project(entry.position, this.camera);
      if (!at.visible || at.x < 0 || at.y < 0 || at.x > this.viewWidth || at.y > this.viewHeight) continue;
      this.starPoints[n * 3] = at.x;
      this.starPoints[n * 3 + 1] = at.y;
      this.starPoints[n * 3 + 2] = this.coreOf(entry);
      n += 1;
    }
    this.starPointCount = n;
    // The stars a selected front has already passed wear a ring: the one cue of depth that
    // does not depend on reading the sphere's outline.
    const frontLy = this.effects.selectedFrontLy();
    for (const entry of this.listed) {
      if (entry === this.sol) continue;
      const passed = frontLy !== null && entry.onScreen && entry.distance < frontLy;
      if (!passed && !entry.inside) continue;
      entry.inside ??= this.overlay.marker(`inside:${entry.name}`, "scene-inside");
      entry.inside.anchor.copy(entry.position);
      entry.inside.used = passed;
    }
    const selected = this.selected ? this.entries.get(this.selected) : undefined;
    if (selected?.system) {
      this.reticle.anchor.copy(selected.position);
      this.reticle.used = true;
    }
    this.effects.markOverlay(this.camera);
  }

  /**
   * Moves scene time towards the generation the state asked for. Returns true while the glide
   * is still running (and for the one frame that lands on the target).
   */
  private stepSceneTime(now: number): boolean {
    if (!this.timeAnimating) return false;
    const p = Math.min(1, (now - this.timeStart) / SCENE_TIME_MS);
    this.sceneTime = this.timeFrom + (this.timeTo - this.timeFrom) * easeInOut(p);
    if (this.timeSamples.length < MAX_TIME_SAMPLES) this.timeSamples.push(this.sceneTime);
    if (p >= 1) {
      this.sceneTime = this.timeTo;
      this.timeAnimating = false;
    }
    return true;
  }

  private stepDiscoveryFades(now: number): boolean {
    let fading = false;
    for (const entry of this.listed) {
      if (entry.fadeStart === null) continue;
      const k = Math.min(1, (now - entry.fadeStart) / DISCOVERY_FADE_MS);
      this.starGain.setX(entry.index, this.gainOf(entry, now));
      if (entry.caption) entry.caption.el.style.opacity = k >= 1 ? "" : String(k);
      if (k >= 1) entry.fadeStart = null;
      fading = true;
    }
    if (fading) this.starGain.needsUpdate = true;
    return fading;
  }

  /**
   * Frame time over consecutively rendered frames only (two frames a minute apart are not a
   * 60-second frame). A renderer that cannot carry the drift loses the drift, silently: it is
   * a luxury. One that cannot carry a glide or a camera flight asks the store for "Reduce
   * effects", once, so a player who turns it back off is left alone.
   */
  private measureFrame(now: number, driftOnly: boolean): void {
    if (this.lastFrameAt > 0) {
      const dt = now - this.lastFrameAt;
      if (dt > 0 && dt < 250) this.frameMs = this.frameMs * 0.8 + dt * 0.2;
    }
    this.lastFrameAt = now;
    const slow = this.frameMs > SLOW_FRAME_MS;

    if (driftOnly) {
      this.slowSince = 0;
      if (!slow) this.driftSlowSince = 0;
      else if (this.driftSlowSince === 0) this.driftSlowSince = now;
      else if (now - this.driftSlowSince >= SLOW_FRAME_WINDOW_MS) this.driftGivenUp = true;
      return;
    }
    this.driftSlowSince = 0;
    if (!slow || this.reduced) {
      this.slowSince = 0;
      return;
    }
    if (this.slowSince === 0) {
      this.slowSince = now;
      return;
    }
    if (now - this.slowSince >= SLOW_FRAME_WINDOW_MS && !this.autoReduced) {
      this.autoReduced = true;
      this.slowSince = 0;
      this.options.onAutoReduce?.();
    }
  }

  private readonly tick = (now: number): void => {
    this.raf = requestAnimationFrame(this.tick);
    if (this.flight) this.stepFlight(now);

    // "Busy" means something will look different next frame, so the loop must keep going;
    // everything else only redraws when `dirty` says the state or the camera moved.
    let busy = this.stepSceneTime(now);
    if (this.stepDiscoveryFades(now)) busy = true;
    const asked = this.dirty || busy;
    this.stepDrift(now);
    // Damping: the controls keep turning for a few frames after the pointer lets go, and
    // say so through their change event.
    this.controls.update();
    if (!asked && !this.dirty && !this.driftedThisFrame) {
      this.lastFrameAt = 0;
      return;
    }
    // This frame answers everything asked for so far; a request made while it is being
    // built (a zoom level changing under it) is for the next one.
    this.dirty = false;

    const seconds = this.clock.getElapsedTime();
    if (this.effects.step(this.sceneTime, seconds)) busy = true;

    const distance = this.offset.copy(this.camera.position).sub(this.controls.target).length();
    this.stepZoomLevel(distance);
    this.catalogueMaterial.uniforms["uPixelScale"]!.value = starUnit() * this.renderer.getPixelRatio() * starScale(distance, NEIGHBOURHOOD_DISTANCE);
    this.effects.setPixelScale(this.unit, NEIGHBOURHOOD_DISTANCE / Math.max(1, distance));
    this.camera.updateMatrixWorld();
    this.readRegions(now);
    this.markOverlay();

    if (busy) this.dirty = true;
    this.renderer.render(this.scene, this.camera);
    this.framesDrawn += 1;
    this.overlay.layout(this.camera, this.viewWidth, this.viewHeight, this.unit, this.regions, this.starPoints, this.starPointCount);
    this.measureFrame(now, !asked && !busy);
    // What the canvas actually shows right now, as opposed to what the store has asked for.
    this.renderer.domElement.dataset["scale"] = this.scale;
    this.renderer.domElement.dataset["zoom"] = this.zoomLevel();
  };
}
