/**
 * Effective temperature and luminosity by spectral type, and the colour a blackbody of that
 * temperature has on an sRGB display. Pure functions: no Three.js, no DOM.
 *
 * The table is Eric Mamajek's "A Modern Mean Dwarf Stellar Color and Effective Temperature
 * Sequence", version 2022.04.16
 * (https://www.pas.rochester.edu/~emamajek/EEM_dwarf_UBVIJHK_colors_Teff.txt, opened
 * 2027-01-01; the author asks that Pecaut & Mamajek 2013, ApJS 208, 9 be cited). Only the
 * temperature and luminosity columns of the main-sequence rows are used. Giants, subgiants
 * and white dwarfs are not in it: their offsets below are drawing parameters, not data.
 */

/** Spectral class letter, subclass, effective temperature in kelvin, log10 of luminosity in suns. */
export type DwarfRow = readonly [letter: string, subclass: number, teff: number, logL: number];

export const DWARF_SEQUENCE: readonly DwarfRow[] = [
  ["O", 3.0, 44900, 5.82],
  ["O", 4.0, 42900, 5.65],
  ["O", 5.0, 41400, 5.54],
  ["O", 5.5, 40500, 5.44],
  ["O", 6.0, 39500, 5.36],
  ["O", 6.5, 38300, 5.27],
  ["O", 7.0, 37100, 5.18],
  ["O", 7.5, 36100, 5.09],
  ["O", 8.0, 35100, 4.99],
  ["O", 8.5, 34300, 4.91],
  ["O", 9.0, 33300, 4.82],
  ["O", 9.5, 31900, 4.72],
  ["B", 0.0, 31400, 4.65],
  ["B", 0.5, 29000, 4.43],
  ["B", 1.0, 26000, 4.13],
  ["B", 1.5, 24500, 3.91],
  ["B", 2.0, 20600, 3.43],
  ["B", 2.5, 18500, 3.2],
  ["B", 3.0, 17000, 2.99],
  ["B", 4.0, 16400, 2.89],
  ["B", 5.0, 15700, 2.77],
  ["B", 6.0, 14500, 2.57],
  ["B", 7.0, 14000, 2.48],
  ["B", 8.0, 12300, 2.19],
  ["B", 9.0, 10700, 1.86],
  ["B", 9.5, 10400, 1.8],
  ["A", 0.0, 9700, 1.58],
  ["A", 1.0, 9300, 1.49],
  ["A", 2.0, 8800, 1.38],
  ["A", 3.0, 8600, 1.23],
  ["A", 4.0, 8250, 1.13],
  ["A", 5.0, 8100, 1.09],
  ["A", 6.0, 7910, 1.05],
  ["A", 7.0, 7760, 1.0],
  ["A", 8.0, 7590, 0.96],
  ["A", 9.0, 7400, 0.92],
  ["F", 0.0, 7220, 0.86],
  ["F", 1.0, 7020, 0.79],
  ["F", 2.0, 6820, 0.71],
  ["F", 3.0, 6750, 0.67],
  ["F", 4.0, 6670, 0.62],
  ["F", 5.0, 6550, 0.56],
  ["F", 6.0, 6350, 0.43],
  ["F", 7.0, 6280, 0.39],
  ["F", 8.0, 6180, 0.29],
  ["F", 9.0, 6050, 0.22],
  ["F", 9.5, 5990, 0.18],
  ["G", 0.0, 5930, 0.13],
  ["G", 1.0, 5860, 0.08],
  ["G", 2.0, 5770, 0.01],
  ["G", 3.0, 5720, -0.01],
  ["G", 4.0, 5680, -0.04],
  ["G", 5.0, 5660, -0.05],
  ["G", 6.0, 5600, -0.1],
  ["G", 7.0, 5550, -0.13],
  ["G", 8.0, 5480, -0.17],
  ["G", 9.0, 5380, -0.26],
  ["K", 0.0, 5270, -0.34],
  ["K", 1.0, 5170, -0.39],
  ["K", 2.0, 5100, -0.43],
  ["K", 3.0, 4830, -0.55],
  ["K", 4.0, 4600, -0.69],
  ["K", 5.0, 4440, -0.76],
  ["K", 6.0, 4300, -0.86],
  ["K", 7.0, 4100, -1.0],
  ["K", 8.0, 3990, -1.06],
  ["K", 9.0, 3930, -1.1],
  ["M", 0.0, 3850, -1.16],
  ["M", 0.5, 3770, -1.27],
  ["M", 1.0, 3660, -1.39],
  ["M", 1.5, 3620, -1.44],
  ["M", 2.0, 3560, -1.54],
  ["M", 2.5, 3470, -1.64],
  ["M", 3.0, 3430, -1.79],
  ["M", 3.5, 3270, -2.03],
  ["M", 4.0, 3210, -2.14],
  ["M", 4.5, 3110, -2.4],
  ["M", 5.0, 3060, -2.52],
  ["M", 5.5, 2930, -2.79],
  ["M", 6.0, 2810, -2.98],
  ["M", 6.5, 2740, -3.1],
  ["M", 7.0, 2680, -3.19],
  ["M", 7.5, 2630, -3.24],
  ["M", 8.0, 2570, -3.28],
  ["M", 8.5, 2420, -3.47],
  ["M", 9.0, 2380, -3.52],
  ["M", 9.5, 2350, -3.57]
];

const ORDER = "OBAFGKM";

/** Luminosity class as far as the drawing cares: dwarf, subgiant, giant or white dwarf. */
export type DrawnLuminosity = "V" | "IV" | "III" | "wd";

export interface Physical {
  /** Effective temperature in kelvin. */
  teff: number;
  /** log10 of the luminosity in suns. */
  logL: number;
  /** Harvard letter, `D` for a white dwarf, `?` when the type string says nothing usable. */
  letter: string;
  lum: DrawnLuminosity;
}

/** What an unreadable type is drawn as: a dim orange dwarf, the commonest thing in the sky. */
const UNKNOWN: Physical = { teff: 5000, logL: -1, letter: "?", lum: "V" };

function sequenceKey(letter: string, subclass: number): number {
  return ORDER.indexOf(letter) * 10 + subclass;
}

/**
 * Effective temperature and log luminosity for a spectral type string from the catalogue
 * ("M5.5V", "G8.5 V", "K0III", "DZ8", "G2V? (candidate ...)"). A missing subclass counts as 5.
 */
export function physical(spectralType: string | null | undefined): Physical {
  const token = (spectralType ?? "").trim().split(/[\s(?]/, 1)[0] ?? "";
  // White dwarfs: the digit is 50,400 K / Teff. The luminosity is a drawing size only.
  const wd = /^D[A-Z]*(\d+(?:\.\d+)?)/.exec(token);
  if (wd) return { teff: 50400 / Number(wd[1]), logL: -3.7, letter: "D", lum: "wd" };
  // "IV" and "VI" before the bare numerals, or "F5IV-V" would read as class I.
  const match = /^([OBAFGKM])(\d+(?:\.\d+)?)?(IV|VI|I{1,3}|V)?/.exec(token);
  if (!match) return UNKNOWN;
  const letter = match[1] ?? "?";
  const subclass = match[2] === undefined ? 5 : Number(match[2]);
  const yerkes = match[3] ?? "V";
  const key = sequenceKey(letter, subclass);

  let below = DWARF_SEQUENCE[0]!;
  let above = DWARF_SEQUENCE[DWARF_SEQUENCE.length - 1]!;
  for (const row of DWARF_SEQUENCE) {
    const k = sequenceKey(row[0], row[1]);
    if (k <= key) below = row;
    if (k >= key) {
      above = row;
      break;
    }
  }
  const kb = sequenceKey(below[0], below[1]);
  const ka = sequenceKey(above[0], above[1]);
  const f = ka === kb ? 0 : (key - kb) / (ka - kb);
  let teff = below[2] + (above[2] - below[2]) * f;
  let logL = below[3] + (above[3] - below[3]) * f;
  let lum: DrawnLuminosity = "V";
  // Cooler and far brighter than a dwarf of the same class. Drawing parameters until a
  // catalogue gives real values (DEMO_PLAN 4.2).
  if (yerkes === "III" || yerkes === "II" || yerkes === "I") {
    teff -= 350;
    logL = 1.9;
    lum = "III";
  } else if (yerkes === "IV") {
    logL += 0.45;
    lum = "IV";
  }
  return { teff, logL, letter, lum };
}

function lobe(wavelength: number, centre: number, below: number, above: number): number {
  const t = (wavelength - centre) / (wavelength < centre ? below : above);
  return Math.exp(-0.5 * t * t);
}

/**
 * CIE 1931 2-degree colour matching functions, the analytic fit of Wyman, Sloan and Shirley
 * (2013). The coefficients are the look concept's (`web/concepts/shared.js`), validated there
 * against Mitchell Charity's blackbody colours at seven temperatures.
 */
function colourMatching(nm: number): [number, number, number] {
  return [
    1.056 * lobe(nm, 599.8, 37.9, 31.0) + 0.362 * lobe(nm, 442.0, 16.0, 26.7) - 0.065 * lobe(nm, 501.1, 20.4, 26.2),
    0.821 * lobe(nm, 568.8, 46.9, 40.5) + 0.286 * lobe(nm, 530.9, 16.3, 31.1),
    1.217 * lobe(nm, 437.0, 11.8, 36.0) + 0.681 * lobe(nm, 459.0, 26.0, 13.8),
  ];
}

/**
 * sRGB colour of a blackbody at `kelvin`, each channel 0 to 1 and the brightest at 1:
 * Planck's law through the CIE observer, no saturation added. Real M dwarfs depart from a
 * blackbody (molecular bands), so theirs is approximate.
 */
export function blackbodySrgb(kelvin: number): [number, number, number] {
  let X = 0;
  let Y = 0;
  let Z = 0;
  for (let nm = 380; nm <= 780; nm += 5) {
    const m = nm * 1e-9;
    const planck = 1 / (m ** 5 * (Math.exp(0.014387769 / (m * kelvin)) - 1));
    const [x, y, z] = colourMatching(nm);
    X += planck * x;
    Y += planck * y;
    Z += planck * z;
  }
  const r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z;
  const g = -0.9689 * X + 1.8758 * Y + 0.0415 * Z;
  const b = 0.0557 * X - 0.204 * Y + 1.057 * Z;
  const peak = Math.max(r, g, b);
  const encode = (channel: number): number => {
    const v = Math.max(0, channel / peak);
    return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  };
  return [encode(r), encode(g), encode(b)];
}

/** Catalogue point size in reference pixels (DEMO_PLAN 4.6): 30 to 120 by log luminosity. */
export function starSizePx(logL: number): number {
  const clamped = Math.min(2.4, Math.max(-3.6, logL));
  return 30 + 15 * (clamped + 3.6);
}

/**
 * How large the catalogue's star images are drawn from a camera distance, against their size
 * from the reference distance (the Neighbourhood, DEMO_PLAN 4.6), where it is 1. A star's
 * image is an exposure, not a disc: drawn at one size from every distance, the whole catalogue
 * seen from the Reach would run into one blot. The square root of the zoom, held between 0.4
 * and 1.2.
 */
export function starScale(cameraDistanceLy: number, referenceDistanceLy: number): number {
  return Math.min(1.2, Math.max(0.4, Math.sqrt(referenceDistanceLy / Math.max(1, cameraDistanceLy))));
}
