/**
 * The three classes of silence (docs/plans/civilization_timelines_plan.md §8): what a sent
 * message's `fate` means, spelled out in one line instead of an undifferentiated "no reply".
 * Pure: `fate` and `explanation_year` are read straight off `SentMessage`
 * (docs/reference/web_contract.md 6); nothing here decides them, and nothing here is a
 * sentence. Each function returns a catalogue key with its parameters, so the same line is
 * drawn in every language.
 */
import type { Observation, SentMessage, TextRef } from "./types";

/** The line for a sent message's fate. Silence is never called emptiness (DEMO_PLAN 5.9). */
export function messageFateRef(message: Pick<SentMessage, "fate" | "expected_reply_year">): TextRef {
  const expected = message.expected_reply_year;
  switch (message.fate) {
    case "replied":
      return { key: "fate.replied" };
    case "nobody":
      return { key: "fate.nobody" };
    case "unanswered":
      return expected === undefined ? { key: "fate.unanswered_undated" } : { key: "fate.unanswered", params: { year: expected } };
    case "in_flight":
    default:
      return expected === undefined ? { key: "fate.in_flight_undated" } : { key: "fate.in_flight", params: { year: expected } };
  }
}

/**
 * "Explained by the light of {year}": only for a silence that might otherwise look
 * unexplained. "nobody" is already known at once and "replied" speaks for itself.
 */
export function explanationRef(message: Pick<SentMessage, "fate" | "explanation_year">): TextRef | null {
  if (message.fate !== "unanswered" && message.fate !== "in_flight") return null;
  if (message.explanation_year === undefined || message.explanation_year === null) return null;
  return { key: "fate.explained", params: { year: message.explanation_year } };
}

/** The most recent entry of `observations[]` (oldest first), or null when there is none yet. */
export function lastObservation(observations: readonly Observation[]): Observation | null {
  return observations.length > 0 ? (observations[observations.length - 1] ?? null) : null;
}

/**
 * The most recent entry that recorded an actual sky change, or null when the sky has never
 * changed for this system. `observations[]` also holds routine research checks (Focus Research
 * records one every time, whether or not anything moved) - `lastObservation` above would happily
 * return one of those, which is how "last change seen" ended up showing the date of a research
 * click with nothing behind it (finding 2). This is the one the "last change seen" line - the
 * map card and the system picker - must read; its `.year` is the Earth-frame year to show, never
 * `.observed_year`, which is the far side's own year when the change happened.
 */
export function lastChangeObservation(observations: readonly Observation[]): Observation | null {
  for (let i = observations.length - 1; i >= 0; i -= 1) {
    const entry = observations[i];
    if (entry?.changed) return entry;
  }
  return null;
}

/**
 * The dossier line for a message still in flight (docs/plans/civilization_timelines_plan.md
 * §8): the year our signal lands (`expected_reply_year - distance`, half the round trip the
 * engine already stored) and how many years past what we last saw of them they will be when
 * they read it. `null` for anything but an in-flight message: a resolved one has nothing
 * left to count down.
 */
export function inFlightHintRef(
  message: Pick<SentMessage, "fate" | "expected_reply_year">,
  distanceLy: number,
  observedYear: number,
): TextRef | null {
  if (message.fate !== "in_flight" || message.expected_reply_year === undefined) return null;
  const receiptYear = message.expected_reply_year - Math.round(distanceLy);
  const years = Math.max(0, Math.round(receiptYear - observedYear));
  return { key: "fate.in_flight_hint", params: { years } };
}
