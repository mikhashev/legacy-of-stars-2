/** A star in a save, both ways. Old saves lack much of it: what each version added is named here. */
import { readLetter } from "./letters";
import type { Observation } from "./observed";
import { SaveError, Saved, isObject, pair, words } from "./saved";
import type { Star } from "./star";
import { english, ref, type Ref } from "./textkeys";
import { centiLightYears } from "./time";
import { NOBODY, STAGES, timeline, type CivEvent, type CivState, type Timeline } from "./timeline";

export interface SavedStar extends Omit<Star, "pending_responses" | "received_messages"> {
  pending_responses: [text: string, generation: number][];
  received_messages: string[];
  /** The reference of each answer, in the same order. */
  pending_response_refs: (Ref | null)[];
  received_refs: (Ref | null)[];
}

function readState(saved: Saved): CivState {
  const alive = saved.flag("alive");
  const stage = saved.ifAny("stage", (name) => saved.oneOf(name, STAGES));
  if (alive && stage === null) throw saved.damaged("stage");
  return {
    alive,
    stage,
    strategy: saved.orNull("strategy", saved.text),
    attitude: saved.number("attitude", 0),
    civ_type: saved.orNull("civ_type", saved.text),
    deception: saved.number("deception", 0),
    died_year: saved.orNull("died_year", saved.number),
  };
}

function readEvent(item: unknown, where: string): CivEvent {
  const saved = new Saved(item, where);
  const year = saved.whole("year");
  const kind = saved.text("kind");
  switch (kind) {
    case "stage":
      return { year, kind, value: saved.oneOf("value", STAGES) };
    case "strategy":
      return { year, kind, value: saved.text("value") };
    case "attitude":
      return { year, kind, value: saved.float("value") };
    case "extinct":
      return { year, kind, value: { has_swan_song: saved.object("value")?.flag("has_swan_song") ?? false } };
    default:
      return { year, kind, value: saved.raw("value") ?? null } as unknown as CivEvent; // `stateAt` passes it over
  }
}

/** Null for a save older than histories. */
export function readTimeline(star: Saved): Timeline | null {
  const saved = star.object("timeline");
  if (!saved) return null;
  const initial = saved.raw("initial") === undefined ? NOBODY : readState(saved.nested("initial"));
  return timeline(saved.whole("origin_year", 0), initial, saved.list("events", readEvent));
}

const readObservation = (item: unknown, where: string): Observation => {
  if (!isObject(item)) throw new SaveError(where, item);
  return { ...item } as unknown as Observation;
};

/** Throws `SaveError` for what is no star. */
export function readStar(star: unknown, where = "star"): Star {
  const saved = new Saved(star, where);
  const distance = saved.float("distance");
  let centi: number;
  try {
    centi = centiLightYears(distance);
  } catch {
    throw saved.damaged("distance"); // finer than hundredths, in which travel is counted
  }
  const references = { pending: saved.list("pending_response_refs", (item) => item), received: saved.list("received_refs", (item) => item) };
  const stage = saved.ifAny("civilization_stage", (name) => saved.oneOf(name, STAGES));
  const history = readTimeline(saved);
  // Without a history these fields are all there is to say of somebody alive.
  if (!history && saved.flag("has_civilization") && !saved.flag("is_extinct") && stage === null) throw saved.damaged("civilization_stage");
  return {
    name: saved.text("name"),
    distance,
    spectral_type: saved.orNull("spectral_type", saved.text),
    ra: saved.orNull("ra", saved.number),
    dec: saved.orNull("dec", saved.number),
    has_civilization: saved.flag("has_civilization"),
    civilization_age: saved.number("civilization_age", 0),
    civilization_stage: stage,
    civilization_attitude: saved.number("civilization_attitude", 0),
    civilization_type: saved.orNull("civilization_type", saved.text),
    true_strategy: saved.orNull("true_strategy", saved.text),
    deception_level: saved.number("deception_level", 0),
    timeline: history,
    is_extinct: saved.flag("is_extinct"),
    extinct_years_ago: saved.orNull("extinct_years_ago", saved.number),
    has_swan_song: saved.flag("has_swan_song"),
    knowledge: saved.number("knowledge", 0),
    observations: saved.list("observations", readObservation),
    messages_sent: saved.flag("messages_sent") ? saved.list("messages_sent", (item, at) => readLetter(item, { distance, centi }, at)) : [],
    pending_responses: saved.list("pending_responses", (item, at, index) => {
      const answer = pair(item, at);
      if (typeof answer[1] !== "number") throw new SaveError(`${at}[1]`, answer[1]);
      return [words(`${at}[0]`, answer[0], references.pending[index]), answer[1]];
    }),
    received_messages: saved.list("received_messages", (item, at, index) => words(at, item, references.received[index])),
    is_seeded: saved.flag("is_seeded"),
    has_detected_earth: saved.flag("has_detected_earth"),
    is_wow_source: saved.flag("is_wow_source"),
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
