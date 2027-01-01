/**
 * The look's numbers as the scene needs them: the colours and the line widths and opacities
 * of `styles/tokens.css` (DEMO_PLAN 4.2 and 4.4), read once from the document. The fallbacks
 * are the look bible's own values, for a page that has not loaded the tokens (a unit test).
 */

export interface LineToken {
  /** Width in reference pixels (1080p). */
  width: number;
  opacity: number;
}

export interface LookTokens {
  ours: number;
  threat: number;
  beam: LineToken;
  beamBeyond: LineToken;
  fleetTravelled: LineToken;
  fleetCourse: LineToken;
  solSelected: LineToken;
  frontCircle: LineToken;
}

export const LOOK_DEFAULTS: LookTokens = {
  ours: 0x9fd4ff,
  threat: 0xff6a48,
  beam: { width: 1.6, opacity: 0.85 },
  beamBeyond: { width: 1.1, opacity: 0.42 },
  fleetTravelled: { width: 2, opacity: 0.95 },
  fleetCourse: { width: 1.1, opacity: 0.5 },
  solSelected: { width: 0.9, opacity: 0.3 },
  frontCircle: { width: 0.9, opacity: 0.22 },
};

/** "#9fd4ff" -> 0x9fd4ff; anything else is the fallback. */
export function parseHexColor(text: string, fallback: number): number {
  const match = /^#([0-9a-f]{6})$/i.exec(text.trim());
  return match ? Number.parseInt(match[1]!, 16) : fallback;
}

export function parseNumber(text: string, fallback: number): number {
  const value = Number.parseFloat(text);
  return Number.isFinite(value) ? value : fallback;
}

/** Reads the tokens through `read` (a custom property name -> its text, "" when unset). */
export function lookTokens(read: (name: string) => string): LookTokens {
  const line = (name: string, fallback: LineToken): LineToken => ({
    width: parseNumber(read(`--line-${name}`), fallback.width),
    opacity: parseNumber(read(`--line-${name}-alpha`), fallback.opacity),
  });
  return {
    ours: parseHexColor(read("--ours"), LOOK_DEFAULTS.ours),
    threat: parseHexColor(read("--threat"), LOOK_DEFAULTS.threat),
    beam: line("beam", LOOK_DEFAULTS.beam),
    beamBeyond: line("beam-beyond", LOOK_DEFAULTS.beamBeyond),
    fleetTravelled: line("fleet-travelled", LOOK_DEFAULTS.fleetTravelled),
    fleetCourse: line("fleet-course", LOOK_DEFAULTS.fleetCourse),
    solSelected: line("sol-selected", LOOK_DEFAULTS.solSelected),
    frontCircle: line("front-circle", LOOK_DEFAULTS.frontCircle),
  };
}

/** The tokens of the page the map is on. */
export function documentLookTokens(): LookTokens {
  const style = getComputedStyle(document.documentElement);
  return lookTokens((name) => style.getPropertyValue(name));
}
