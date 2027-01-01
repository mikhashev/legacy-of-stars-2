/**
 * The messages sent to a star, and what of their fate may be told. Two fates are secrets: that
 * they will be dead when it arrives, and that they will not answer. Both are facts of a future
 * nobody on Earth has seen, so the player is shown `publicFate` only.
 */
import { round } from "./python";
import { Saved, pair } from "./saved";
import { oneWayGenerations, yearOfGeneration } from "./time";

const FATES = ["in_flight", "replied", "nobody", "died_in_flight", "silent"] as const;
export type Fate = (typeof FATES)[number];
export type PublicFate = "in_flight" | "replied" | "nobody" | "unanswered";

export interface Letter {
  text: string;
  /** Sent in, arrives in. */
  generation: number;
  arrival_gen: number;
  /** When an answer would be here. */
  expected_reply_year: number;
  /** When an observation explains the silence: their death seen, or known before sending. Null while an answer may come. */
  explanation_year: number | null;
  fate: Fate;
}

/** A silence and an answer on its way cannot be told apart before the answer is due, and are not. */
export function publicFate(letter: Letter, year: number): PublicFate {
  if (letter.fate === "replied" || letter.fate === "nobody") return letter.fate;
  return year >= letter.expected_reply_year ? "unanswered" : "in_flight";
}

/** The year of the explanation once it has come: a date still ahead would be the secret itself. */
export const publicExplanationYear = (letter: Letter, year: number): number | null =>
  letter.explanation_year !== null && year >= letter.explanation_year ? letter.explanation_year : null;

/** A letter of a save. The first versions wrote `[text, generation]`, from which the dates follow. */
export function readLetter(item: unknown, star: { distance: number; centi: number }, where = "letter"): Letter {
  const old = Array.isArray(item) ? pair(item, where) : null;
  const saved = new Saved(old ? { text: old[0], generation: old[1] } : item, where);
  const sent = saved.whole("generation", 1);
  return {
    text: saved.text("text", ""),
    generation: sent,
    arrival_gen: saved.whole("arrival_gen", sent + oneWayGenerations(star.centi)),
    expected_reply_year: saved.whole("expected_reply_year", yearOfGeneration(sent) + 2 * round(star.distance)),
    explanation_year: saved.orNull("explanation_year", saved.whole),
    fate: FATES.find((fate) => fate === saved.raw("fate")) ?? "in_flight",
  };
}
