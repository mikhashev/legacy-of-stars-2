/**
 * The messages sent to a star, and what of their fate may be told. Two fates are secrets: that
 * they will be dead when it arrives, and that they will not answer. Both are facts of a future
 * nobody on Earth has seen, so the player is shown `publicFate` only.
 */
import { round } from "./python";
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

/** A letter as a save holds it. The first versions wrote `[text, generation]`, from which the dates follow. */
export type SavedLetter = (Partial<Omit<Letter, "fate">> & { fate?: string }) | [text: string, generation: number];

export function readLetter(saved: SavedLetter, star: { distance: number; centi: number }): Letter {
  const letter = Array.isArray(saved) ? { text: saved[0], generation: saved[1] } : saved;
  const { text = "", generation = 1 } = letter;
  return {
    text,
    generation,
    arrival_gen: letter.arrival_gen ?? generation + oneWayGenerations(star.centi),
    expected_reply_year: letter.expected_reply_year ?? yearOfGeneration(generation) + 2 * round(star.distance),
    explanation_year: letter.explanation_year ?? null,
    fate: FATES.find((fate) => fate === letter.fate) ?? "in_flight",
  };
}
