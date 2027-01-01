/**
 * Every custom `ShaderMaterial` of the map, in one place (look A, DEMO_PLAN 4.6):
 *
 * | factory | drawn by | used for |
 * |---|---|---|
 * | `createStarMaterial` | `starfield.ts`, `StarMap`, `effects.ts` | catalogue stars, the generated field, flashes and colony glows: one point-spread function |
 * | `createSkyBakeMaterial` | `starfield.ts` | the diffuse Milky Way, drawn once into a cube map |
 * | `createSkyMaterial` | `starfield.ts` | that cube map on the backdrop shell, every frame |
 * | `createShellMaterial` | `effects.ts` | a light front: a sphere seen as a shell |
 * | `createBeamMaterial` | `effects.ts` | the 1977 beam towards Sagittarius |
 *
 * The shaders write display colours directly, as the look concept does: star colours arrive
 * already sRGB-encoded (`spectral.blackbodySrgb`), so nothing here converts a colour space.
 * Three.js caches programs by source, so every material from one factory shares one program
 * and all of them compile when the map is built, never during a handover.
 */
import {
  AdditiveBlending,
  BackSide,
  Color,
  type CubeTexture,
  DoubleSide,
  FrontSide,
  ShaderMaterial,
} from "three";

/* ---------------------------------------------------------------- stars */

const STAR_VERTEX = /* glsl */ `
attribute float aSize;
attribute vec3 aColor;
attribute float aGain;
uniform float uPixelScale;
varying vec3 vColor;
varying float vGain;
varying float vSize;
void main() {
  vColor = aColor;
  vGain = aGain;
  vSize = aSize;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uPixelScale;
}
`;

/**
 * A point-spread function: a hot core, a wide faint halo, and on the brighter stars the four
 * diffraction spikes of a reflector's secondary-mirror vanes. `vSize` is in reference pixels
 * (1080p), so the profile is the same at every window size and pixel ratio.
 */
const STAR_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vGain;
varying float vSize;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  float px = r * vSize * 0.5;
  float sig = 0.75 + vSize * 0.030;
  float core = exp(-px * px / (2.0 * sig * sig));
  float halo = 0.16 / (1.0 + px * px / (sig * sig * 5.0)) * smoothstep(1.0, 0.1, r);
  float big = smoothstep(48.0, 96.0, vSize);
  float spikes = (exp(-abs(p.y) * vSize * 0.55) * exp(-abs(p.x) * 3.4) + exp(-abs(p.x) * vSize * 0.55) * exp(-abs(p.y) * 3.4)) * 0.5 * big;
  vec3 col = mix(vColor, vec3(1.0), core * 0.55) * (core * 1.2 + halo + spikes) * vGain;
  gl_FragColor = vec4(col, 1.0);
}
`;

/** `pixelScale` is the reference-pixel factor times the device pixel ratio. */
export function createStarMaterial(pixelScale: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uPixelScale: { value: pixelScale } },
    vertexShader: STAR_VERTEX,
    fragmentShader: STAR_FRAGMENT,
    blending: AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    transparent: true,
  });
}

/* ---------------------------------------------------------------- the diffuse sky */

const DIRECTION_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/**
 * The Milky Way as diffuse light: brightest along galactic latitude zero and toward the
 * centre (+x), broken by dust lanes. Generated, not a photograph, and the credits say so.
 */
const SKY_BAKE_FRAGMENT = /* glsl */ `
varying vec3 vDir;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
void main() {
  vec3 d = normalize(vDir);
  float b = asin(d.z);
  float l = atan(d.y, d.x);
  float band = exp(-pow(b / 0.16, 2.0));
  float bulge = exp(-pow(l / 0.55, 2.0)) * exp(-pow(b / 0.22, 2.0));
  float dust = smoothstep(0.38, 0.62, fbm(d * 7.0 + 3.1)) * exp(-pow(b / 0.07, 2.0));
  float cloud = 0.55 + 0.9 * fbm(d * 3.2);
  float light = (band * 0.55 + bulge * 0.9) * cloud * (1.0 - 0.78 * dust);
  vec3 warm = vec3(0.95, 0.84, 0.70), cool = vec3(0.62, 0.72, 0.95);
  vec3 col = mix(cool, warm, clamp(bulge * 1.4 + 0.25, 0.0, 1.0)) * light * 0.16;
  col += vec3(0.010, 0.012, 0.020);
  gl_FragColor = vec4(col, 1.0);
}
`;

/** The generator itself: five octaves of noise a pixel, so it runs once, into a cube map. */
export function createSkyBakeMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: DIRECTION_VERTEX,
    fragmentShader: SKY_BAKE_FRAGMENT,
    side: BackSide,
    depthWrite: false,
    depthTest: false,
  });
}

const SKY_FRAGMENT = /* glsl */ `
uniform samplerCube uSky;
varying vec3 vDir;
void main() {
  gl_FragColor = vec4(textureCube(uSky, normalize(vDir)).rgb, 1.0);
}
`;

/** One texture lookup a pixel: what the backdrop costs on every frame after the first. */
export function createSkyMaterial(sky: CubeTexture): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uSky: { value: sky } },
    vertexShader: DIRECTION_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    side: BackSide,
    depthWrite: false,
    depthTest: false,
  });
}

/* ---------------------------------------------------------------- light fronts */

const SHELL_VERTEX = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

/**
 * A sphere of light seen from outside: almost nothing face-on, bright where the line of
 * sight runs along the shell. No fill gradient, so it never reads as a planet with an
 * atmosphere (DEMO_PLAN 4.6).
 */
const SHELL_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec3 vN;
varying vec3 vV;
void main() {
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float limb = pow(f, 9.0) * 0.30 + smoothstep(0.988, 0.999, f) * 0.9 + f * 0.014;
  gl_FragColor = vec4(uColor * limb * uOpacity, 1.0);
}
`;

/**
 * `outsideOnly` is for a shell that is only ever drawn while the camera is outside it: one
 * face is then enough, at half the fill cost, and `opacity` says how bright that one face is.
 */
export function createShellMaterial(color: number, opacity = 1, outsideOnly = false): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uColor: { value: new Color(color) }, uOpacity: { value: opacity } },
    vertexShader: SHELL_VERTEX,
    fragmentShader: SHELL_FRAGMENT,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    // The camera can be inside a front when it has flown to a star, so both faces draw.
    side: outsideOnly ? FrontSide : DoubleSide,
  });
}

/* ---------------------------------------------------------------- beam */

const BEAM_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/**
 * A cylinder that lights up from its base outwards: `uHead` (0..1) is how far along the beam
 * the leading edge has travelled, with a shimmer running up the shaft behind it.
 */
const BEAM_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform float uHead;
varying vec2 vUv;
void main() {
  float head = smoothstep(uHead, uHead - 0.3, vUv.y);
  float tail = 1.0 - smoothstep(0.8, 1.0, vUv.y);
  float shimmer = 0.7 + 0.3 * sin(vUv.y * 42.0 - uTime * 7.0);
  float alpha = uOpacity * head * tail * shimmer;
  if (alpha <= 0.002) discard;
  gl_FragColor = vec4(uColor * (0.6 + 0.8 * shimmer), alpha);
}
`;

export function createBeamMaterial(color: number, opacity = 0.7): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color(color) },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
      uHead: { value: 0 },
    },
    vertexShader: BEAM_VERTEX,
    fragmentShader: BEAM_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: AdditiveBlending,
    side: DoubleSide,
  });
}
