/**
 * Sky coordinates -> scene coordinates. Pure functions only: no Three.js, no DOM, so
 * `tests/unit/scene/coords.test.ts` can exercise them directly.
 *
 * The engine hands out `ra`/`dec` in J2000 degrees and `distance` in light-years
 * (docs/reference/web_contract.md 6). The scene is galactic Cartesian, one unit per
 * light-year, x towards the galactic centre and z towards the north galactic pole, so the
 * Milky Way lies in the plane z = 0 and its bulge along +x. There is one linear scale in
 * every direction (DEMO_PLAN 4.1): a zoom level moves the camera, it never bends a distance.
 */

const DEG = Math.PI / 180;

/**
 * Equatorial J2000 -> galactic rotation (the Hipparcos convention). Checked in the unit test:
 * the galactic centre (RA 266.405, Dec -28.936) maps to (1, 0, 0) and the north galactic pole
 * (RA 192.859, Dec +27.128) to (0, 0, 1).
 */
const EQ_TO_GAL: readonly (readonly [number, number, number])[] = [
  [-0.0548755604, -0.8734370902, -0.4838350155],
  [0.4941094279, -0.44482963, 0.7469822445],
  [-0.867666149, -0.1980763734, 0.4559837762],
];

/**
 * Which view of the one linear scale the map shows. The names are the store's and predate
 * the look: `compressed` is the Neighbourhood (about 45 light-years across the view) and
 * `true` is the Reach (the whole catalogue). Neither compresses anything.
 */
export type ScaleMode = "compressed" | "true";

/** The zoom levels of DEMO_PLAN 4.1, by the store's name for each. */
export const ZOOM_OF_SCALE: Readonly<Record<ScaleMode, "neighbourhood" | "reach">> = {
  compressed: "neighbourhood",
  true: "reach",
};

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Unit vector, in galactic Cartesian coordinates, of a J2000 direction. */
export function direction(raDeg: number, decDeg: number): Vec3 {
  const ra = raDeg * DEG;
  const dec = decDeg * DEG;
  const e: [number, number, number] = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
  const [gx, gy, gz] = EQ_TO_GAL.map((row) => row[0] * e[0] + row[1] * e[1] + row[2] * e[2]) as [number, number, number];
  return { x: gx, y: gy, z: gz };
}

/** Galactic Cartesian position in light-years of a star at (ra, dec, distance). */
export function galactic(raDeg: number, decDeg: number, distanceLy: number): Vec3 {
  const unit = direction(raDeg, decDeg);
  const d = Math.max(0, distanceLy);
  return { x: unit.x * d, y: unit.y * d, z: unit.z * d };
}

/** FNV-1a, 32-bit: a small deterministic hash so a name always yields the same sky position. */
function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * A stand-in direction for a system the engine gave no `ra`/`dec` for (synthetic systems in
 * a future content pack; every star in `data/star_catalog.json` has real coordinates). The
 * result is deterministic per name and spread evenly over the sphere, so such a star does
 * not drift between renders or between sessions.
 */
export function fallbackDirection(name: string): { ra: number; dec: number } {
  const a = hash32(name);
  const b = hash32(`${name}#dec`);
  const ra = (a / 0x100000000) * 360;
  // asin of a uniform value in [-1, 1] gives declinations uniform over the sphere's area,
  // instead of piling up at the poles.
  const dec = (Math.asin((b / 0x100000000) * 2 - 1) / DEG);
  return { ra, dec };
}

/** What `positionForSystem` needs off a `ViewState.systems[]` entry. */
export interface SystemPoint {
  name: string;
  ra: number | null;
  dec: number | null;
  distance: number;
}

/** True position of a system, falling back to a name-derived direction when ra/dec are null. */
export function positionForSystem(system: SystemPoint): Vec3 {
  const { ra, dec } =
    system.ra !== null && system.dec !== null
      ? { ra: system.ra, dec: system.dec }
      : fallbackDirection(system.name);
  return galactic(ra, dec, system.distance);
}
