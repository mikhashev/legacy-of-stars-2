/** A star in a save, both ways. Old saves lack much of it: what each version added is named here. */
import { readLetter, type SavedLetter } from "./letters";
import type { Observation } from "./observed";
import type { Star } from "./star";
import { english, ref, restore, type Ref } from "./textkeys";
import { centiLightYears } from "./time";
import { NOBODY, STAGES, timeline, type CivEvent, type CivState, type Stage, type Timeline } from "./timeline";

type SavedState = { [field in keyof CivState]?: CivState[field] };
interface SavedTimeline {
  origin_year?: number;
  initial?: SavedState;
  events?: readonly CivEvent[];
}

export interface SavedStar extends Omit<Star, "timeline" | "messages_sent" | "pending_responses" | "received_messages"> {
  timeline: Timeline | null;
  messages_sent: SavedLetter[];
  pending_responses: [text: string, generation: number][];
  received_messages: string[];
  /** The reference of each answer, in the same order. */
  pending_response_refs: (Ref | null)[];
  received_refs: (Ref | null)[];
}

function knownStage(stage: Stage | null | undefined): Stage | null {
  if (!stage) return null;
  if (!STAGES.includes(stage)) throw new RangeError(`no such stage: ${String(stage)}`);
  return stage;
}

/** Null for a save older than histories. */
export function readTimeline(saved: SavedTimeline | null | undefined): Timeline | null {
  if (!saved || Object.keys(saved).length === 0) return null;
  const initial = { ...NOBODY, ...saved.initial };
  return timeline(saved.origin_year ?? 0, { ...initial, stage: knownStage(initial.stage) }, saved.events ?? []);
}

export function readStar(saved: Partial<SavedStar>): Star {
  const { name, distance } = saved;
  if (typeof name !== "string" || typeof distance !== "number") throw new TypeError("a star without a name or a distance");
  const place = { distance, centi: centiLightYears(distance) };
  return {
    name,
    distance,
    spectral_type: saved.spectral_type ?? null,
    ra: saved.ra ?? null,
    dec: saved.dec ?? null,
    has_civilization: saved.has_civilization ?? false,
    civilization_age: saved.civilization_age ?? 0,
    civilization_stage: knownStage(saved.civilization_stage),
    civilization_attitude: saved.civilization_attitude ?? 0,
    civilization_type: saved.civilization_type ?? null,
    true_strategy: saved.true_strategy ?? null,
    deception_level: saved.deception_level ?? 0,
    timeline: readTimeline(saved.timeline),
    is_extinct: saved.is_extinct ?? false,
    extinct_years_ago: saved.extinct_years_ago ?? null,
    has_swan_song: saved.has_swan_song ?? false,
    knowledge: saved.knowledge ?? 0,
    observations: (saved.observations ?? []).map((entry): Observation => ({ ...entry })),
    messages_sent: (saved.messages_sent ?? []).map((letter) => readLetter(letter, place)),
    pending_responses: (saved.pending_responses ?? []).map(([words, generation], at) => [restore(words, saved.pending_response_refs?.[at]), generation]),
    received_messages: (saved.received_messages ?? []).map((words, at) => restore(words, saved.received_refs?.[at])),
    is_seeded: saved.is_seeded ?? false,
    has_detected_earth: saved.has_detected_earth ?? false,
    is_wow_source: saved.is_wow_source ?? false,
  };
}

export function writeStar(star: Star): SavedStar {
  return {
    ...star,
    observations: star.observations.map((entry) => ({ ...entry })),
    messages_sent: star.messages_sent.map((letter) => ({ ...letter })),
    pending_responses: star.pending_responses.map(([words, generation]) => [english(words), generation]),
    received_messages: star.received_messages.map(english),
    pending_response_refs: star.pending_responses.map(([words]) => ref(words)),
    received_refs: star.received_messages.map(ref),
  };
}
