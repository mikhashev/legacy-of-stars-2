/**
 * Where a civilization stands on the two scales of `core/scales.ts`: how small the things are it
 * can build from, and how much power it has. For showing only: no rule of the game reads this.
 *
 * Measured: humanity's power in 1977, 2002 and 2024 (Our World in Data, primary energy with the
 * substitution method: 80,382, 122,203 and 175,605 TWh a year), and that single atoms have been
 * moved one by one since 1990 (Eigler & Schweizer, Nature 344, 524). Every other figure here is
 * the game's own convention, and the note under the rows says so. That no
 * stage goes beyond type 1.5 is a convention too: the surveys rule out only neighbours with about
 * the power of a star, type 2 (Suazo et al. 2022, arXiv:2201.11123). Early radio has the power
 * humanity had in 1950, 100.7 EJ a year (as cited by Gurses 2026, arXiv:2609.35237).
 */
import { kardashevType, typePower } from "../core/scales";
import type { StarSystem, ViewState } from "../types";

export interface Standing {
  /** Barrow's rung it builds on, 1 to 7, and whether it has begun on the next. */
  rung: number;
  next: boolean;
  /** Kardashev's type in hundredths. */
  type: number;
  /** How many times its power is below (`less`) or above (`more`) what a whole planet has; two figures. */
  planet: { than: "less" | "same" | "more"; times: number };
}

export const RUNGS = 7;
export const TYPES = 3;

function standing(rung: number, next: boolean, watts: bigint): Standing {
  const ratio = Number(watts) / Number(typePower(10));
  const times = Number((ratio < 1 ? 1 / ratio : ratio).toPrecision(2));
  return { rung, next, type: kardashevType(watts), planet: { than: times === 1 ? "same" : ratio < 1 ? "less" : "more", times } };
}

/** Humanity's power by the year, in watts. */
const MEASURED: readonly (readonly [from: number, watts: number])[] = [
  [2027, 20e12],
  [2002, 14e12],
  [-Infinity, 9e12],
];

/** What our power comes to with fusion engines, in tenths of a type. More waits for the Solar System to be settled. */
const WITH_FUSION = 8;

export function earthStanding(view: Pick<ViewState, "year" | "technologies">): Standing {
  const has = (id: string) => view.technologies.researched.includes(id);
  const watts = has("fusion_propulsion") ? typePower(WITH_FUSION) : BigInt(MEASURED.find(([from]) => view.year >= from)![1]);
  return has("nano_ecological_swarm") ? standing(4, has("fusion_propulsion"), watts) : standing(3, view.year >= 1990, watts);
}

/** By the stage its light shows: the rung, whether it has begun on the next, the power in watts. */
const BY_STAGE: Readonly<Record<string, readonly [rung: number, next: boolean, watts: bigint]>> = {
  PRE_RADIO: [1, false, typePower(5)],
  EARLY_RADIO: [3, false, BigInt(32e11)],
  DIGITAL: [3, true, typePower(7)],
  INTERPLANETARY: [4, true, typePower(10)],
  INTERSTELLAR: [5, false, typePower(12)],
  POST_BIOLOGICAL: [6, false, typePower(15)],
};

/** The descriptions of a star that name the stage of somebody alive there. */
const NAMES_A_STAGE = ["dossier.stage", "dossier.attitude", "dossier.attitude_percent", "dossier.full"];

/** Null unless the dossier already says what stage they are at: this adds no knowledge of its own. */
export function neighbourStanding(system: Pick<StarSystem, "description_key" | "description_params">): Standing | null {
  if (!NAMES_A_STAGE.includes(system.description_key ?? "")) return null;
  const known = BY_STAGE[String(system.description_params?.stage)];
  return known ? standing(known[0], known[1], known[2]) : null;
}
