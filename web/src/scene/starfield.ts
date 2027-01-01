/**
 * The backdrop of look A (DEMO_PLAN 4.6): the diffuse Milky Way where it lies, and 26,000
 * faint field stars thickening toward the galactic plane.
 *
 * Both are generated. No point here is a catalogue star and no caption ever points at one;
 * the credits say "backdrop generated" until a real bright-star catalogue with a verified
 * licence replaces the field. Everything is seeded, so the sky is the same on every run.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CubeCamera,
  LinearFilter,
  Mesh,
  Points,
  RGBAFormat,
  Scene,
  type ShaderMaterial,
  SphereGeometry,
  UnsignedByteType,
  WebGLCubeRenderTarget,
  type WebGLRenderer,
} from "three";
import { createSkyBakeMaterial, createSkyMaterial } from "./shaders";

export type Starfield = Points<BufferGeometry, ShaderMaterial>;

/** The backdrop shell and the cube map it shows; `dispose()` frees both. */
export interface Sky {
  mesh: Mesh<SphereGeometry, ShaderMaterial>;
  dispose(): void;
}

/** Radius the field stars sit at: far beyond the catalogue, inside the camera's far plane. */
export const FIELD_RADIUS = 8000;
/** The shell behind them. */
export const SKY_RADIUS = 9000;
export const FIELD_STAR_COUNT = 26000;
/** Share of the field concentrated to the galactic plane. */
const BAND_SHARE = 0.62;
/** Edge of one cube face in texels: about a tenth of a degree, finer than the dust lanes. */
const SKY_FACE = 1024;

/** Mulberry32: a tiny deterministic generator, so the backdrop is identical on every run. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * One `Points` object of generated field stars in galactic coordinates (the plane is z = 0,
 * the centre is +x). Sizes are reference pixels; `material` is the shared star material.
 */
export function createStarfield(material: ShaderMaterial, count = FIELD_STAR_COUNT, seed = 1977): Starfield {
  const random = mulberry32(seed);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const gains = new Float32Array(count);

  for (let i = 0; i < count; i += 1) {
    const inBand = random() < BAND_SHARE;
    // A third of the band's stars crowd toward the centre: the bulge.
    const l = inBand && random() < 0.35 ? (random() + random() + random() - 1.5) * 1.1 : random() * Math.PI * 2;
    const b = inBand ? (random() + random() + random() - 1.5) * 0.24 : Math.asin(random() * 2 - 1);
    positions[i * 3] = Math.cos(b) * Math.cos(l) * FIELD_RADIUS;
    positions[i * 3 + 1] = Math.cos(b) * Math.sin(l) * FIELD_RADIUS;
    positions[i * 3 + 2] = Math.sin(b) * FIELD_RADIUS;

    const kelvin = 3200 + random() ** 2 * 6500;
    const warm = Math.min(1, Math.max(0, (6500 - kelvin) / 3300));
    colors[i * 3] = 1;
    colors[i * 3 + 1] = 0.96 - 0.22 * warm;
    colors[i * 3 + 2] = 0.98 - 0.52 * warm;

    // Steep: nearly all of the field is faint, a few points carry the eye.
    const magnitude = random() ** 7;
    sizes[i] = 5 + magnitude * 12;
    gains[i] = 0.07 + magnitude * 0.85 + random() * 0.08;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("aColor", new BufferAttribute(colors, 3));
  geometry.setAttribute("aSize", new BufferAttribute(sizes, 1));
  geometry.setAttribute("aGain", new BufferAttribute(gains, 1));

  const points: Starfield = new Points(geometry, material);
  points.name = "field-stars";
  points.renderOrder = -1;
  points.frustumCulled = false;
  return points;
}

/**
 * The diffuse sky. The generator costs five octaves of noise a pixel, so it is drawn once
 * into a cube map here and looked up from then on: the backdrop is one texture read a pixel
 * on every later frame, whatever the camera does.
 */
export function createSky(renderer: WebGLRenderer): Sky {
  const target = new WebGLCubeRenderTarget(SKY_FACE, {
    format: RGBAFormat,
    type: UnsignedByteType,
    generateMipmaps: false,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: false,
  });
  const bakeScene = new Scene();
  const bakeGeometry = new SphereGeometry(10, 48, 32);
  const bakeMaterial = createSkyBakeMaterial();
  bakeScene.add(new Mesh(bakeGeometry, bakeMaterial));
  const cubeCamera = new CubeCamera(0.1, 100, target);
  // The cube camera names its faces in a left-handed frame and mirrors x to do it; the
  // lookup below uses the same direction it was drawn with, so the mirror cancels out.
  cubeCamera.update(renderer, bakeScene);
  bakeGeometry.dispose();
  bakeMaterial.dispose();

  const mesh = new Mesh(new SphereGeometry(SKY_RADIUS, 48, 32), createSkyMaterial(target.texture));
  mesh.name = "sky";
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  return {
    mesh,
    dispose: () => {
      mesh.geometry.dispose();
      mesh.material.dispose();
      target.dispose();
    },
  };
}
