/**
 * A star as seen from Earth. Light takes as many years as the star is light-years away, so what a
 * telescope shows now is the star of that many years ago, and whatever the player is told about
 * it goes through `observed`. Ported from `StarSystem` of `src/legacy_of_stars_v3.py`.
 */
import { int, round } from "./python";
import { stateOfFields, type Star } from "./star";
import { english, fields, text, type Param, type Text, type Words } from "./textkeys";
import { STAGES, hasSwanSong, stateAt, type CivState, type Stage } from "./timeline";

/** One line of a star's file: what was seen in `year`, by the light of `observed_year`. */
export interface Observation {
  year: number;
  observed_year: number;
  summary: string;
  summary_key?: string;
  summary_params?: Record<string, Param>;
  /** Whether the sky itself changed, or somebody only looked again. */
  changed: boolean;
}
/** The file shows a history, not an archive. */
const MAX_OBSERVATIONS = 30;

/** A year for display: year 0 is 1 BC. */
export const formatYear = (year: number): string => (year > 0 ? String(year) : `${1 - year} BC`);

/** The year of the light that reaches Earth in `year`. */
export const observedYear = (star: Star, year: number): number => year - round(star.distance);

/** The civilization in a year of its own. */
export const stateIn = (star: Star, year: number): CivState => (star.timeline ? stateAt(star.timeline, year) : stateOfFields(star));

/** The civilization as our telescopes show it in `year`. */
export const observed = (star: Star, year: number): CivState => stateIn(star, observedYear(star, year));

/** A death that can be seen: one not born yet, in this light, is not dead. */
const seenDead = (state: CivState): state is CivState & { died_year: number } => !state.alive && state.died_year !== null;

/** How long ago, by the light we see, a dead civilization fell silent; null while it has not. */
export function silentYears(star: Star, year: number): number | null {
  if (!star.timeline) return star.extinct_years_ago;
  const state = observed(star, year);
  return seenDead(state) ? Math.max(0, observedYear(star, year) - state.died_year) : null;
}

/** Whether the beacon of a death we can see is reaching us. */
export const hearsSwanSong = (star: Star, year: number): boolean =>
  star.timeline ? hasSwanSong(star.timeline) && seenDead(observed(star, year)) : Boolean(star.has_swan_song);

/** Brings the fields that mean "as seen from Earth this year" up to date; true when a death has just become visible. */
export function refreshObservation(star: Star, year: number): boolean {
  if (!star.timeline || !star.has_civilization) return false;
  const dead = seenDead(observed(star, year));
  const wasDead = star.is_extinct;
  star.is_extinct = dead;
  star.extinct_years_ago = dead ? silentYears(star, year) : null;
  star.has_swan_song = hearsSwanSong(star, year);
  return dead && !wasDead;
}

export type SkyChange = "silence" | "extinction" | "activity" | "stage_up";

/**
 * What a watcher would notice between two observations. Only what a telescope can see: whether
 * anyone is broadcasting, and how far along they are, never a strategy or a mood.
 */
export function skyChange(before: CivState, after: CivState, hasBeacon: boolean): SkyChange | null {
  if (before.alive && seenDead(after)) return hasBeacon ? "silence" : "extinction";
  if (!before.alive && after.alive) return "activity";
  const risen = before.alive && after.alive && before.stage && after.stage && STAGES.indexOf(after.stage) > STAGES.indexOf(before.stage);
  return risen ? "stage_up" : null;
}

/** `DIGITAL`: "digital era". */
export const stagePhrase = (stage: Stage | null): string => (stage ? `${stage.replaceAll("_", " ").toLowerCase()} era` : "unknown era");

function attitudeWords(attitude: number): [id: string, words: string] {
  if (attitude < 0.4) return ["hostile", "potentially hostile"];
  return attitude > 0.6 ? ["friendly", "seemingly friendly"] : ["cautious", "cautious"];
}

/** One line for the star's file. "Nobody there" and "nobody there yet" read the same, and have to. */
export function observationSummary(star: Star, year: number): Text {
  const nothing = text("dossier.obs.no_signals", "No artificial signals.");
  if (!star.has_civilization) return nothing;
  const state = observed(star, year);
  if (!state.alive) {
    if (!seenDead(state)) return nothing;
    const years = silentYears(star, year) ?? 0;
    return text("dossier.obs.silent", `Silent for ${years} years.`, { years });
  }
  const summary = stagePhrase(state.stage);
  const stage = state.stage ?? "UNKNOWN";
  if (star.knowledge < 40) return text("dossier.obs.stage", summary, { stage });
  const [attitude, words] = attitudeWords(state.attitude);
  return text("dossier.obs.stage_attitude", `${summary}, ${words}`, { stage, attitude });
}

/** Adds a dated line to the star's file, unless it repeats the last one. */
export function recordObservation(star: Star, year: number, changed = false, summary: Words = observationSummary(star, year)): Observation | null {
  const entry = { year, observed_year: observedYear(star, year), ...fields("summary", summary), changed } as Observation;
  const last = star.observations.at(-1);
  // By what was seen and when: a line of an old save has no reference, and is the same line.
  if (last && last.year === year && last.observed_year === entry.observed_year && last.summary === english(summary) && last.changed === changed) return null;
  star.observations = [...star.observations, entry].slice(-MAX_OBSERVATIONS);
  return entry;
}

const FULL: Record<Stage, string> = {
  PRE_RADIO: "Pre-radio civilization using primitive communication.",
  EARLY_RADIO: "Early radio-capable civilization, similar to Earth's 20th century.",
  DIGITAL: "Digital-era civilization with global communication networks.",
  INTERPLANETARY: "Interplanetary civilization spanning multiple worlds in their system.",
  INTERSTELLAR: "Advanced interstellar civilization with probes and settlements in several star systems.",
  POST_BIOLOGICAL: "Post-biological intelligence transcending physical limitations.",
};

/** What the player is told about the star in `year`; the more it was studied, the more. */
export function describe(star: Star, year: number): Text {
  const nothing = text("dossier.no_signs", "No signs of civilization detected.");
  if (!star.has_civilization) return nothing;
  const state = observed(star, year);
  const known = star.knowledge;
  if (!state.alive) {
    if (!seenDead(state)) return nothing;
    if (known < 20) return text("dossier.lifeless", "Faint signals detected. System appears lifeless.");
    const years = Math.max(0, silentYears(star, year) ?? 0);
    if (known < 60) return text("dossier.extinct", `EXTINCT CIVILIZATION detected. Silent for ~${years} years (as seen from Earth).`, { years });
    const silent = `EXTINCT: Civilization went silent ${years} years ago; automated transmissions continue.`;
    return hearsSwanSong(star, year)
      ? text("dossier.extinct_archives", `${silent} Data archives may exist.`, { years })
      : text("dossier.extinct_no_archives", `${silent} No archives detected.`, { years });
  }

  if (known < 20) return text("dossier.possible_signals", "Possible artificial signals detected.");
  const { stage } = state;
  if (stage === null) throw new Error(`${star.name}: somebody lives there at no stage at all`); // only in a damaged save
  if (known < 40) return text("dossier.stage", `Civilization detected at ${stage} stage.`, { stage });
  if (known < 60) {
    const [attitude, words] = attitudeWords(state.attitude);
    return text("dossier.attitude", `${stage} civilization. Attitude: ${words}.`, { stage, attitude });
  }
  if (known < 80) {
    const percent = int(state.attitude * 100);
    return text("dossier.attitude_percent", `${stage} civilization with ${percent}% positive attitude toward contact.`, { stage, percent });
  }
  return text("dossier.full", FULL[stage], { stage });
}
