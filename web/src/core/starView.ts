/** A star as the player sees it: one entry of `systems` in the view (docs/reference/web_contract.md). */
import { publicExplanationYear, publicFate } from "./letters";
import { describe, observedYear } from "./observed";
import { int, round } from "./python";
import type { Star } from "./star";
import { english, fields, templateFields } from "./textkeys";
import { allClearYears, centiLightYears, roundTripGenerations, yearOfGeneration } from "./time";

/** Below it nobody keeps watching the star, and nothing seen there explains anything. */
export const WATCHED_FROM = 20;

/** `wowSettled`: the answer of the Wow! source has come or never will. Until then its date is the one announced in 1977. */
export function starView(star: Star, index: number, now: { generation: number; wowSettled: boolean }): Record<string, unknown> {
  const year = yearOfGeneration(now.generation);
  const centi = centiLightYears(star.distance);
  const roundTrip = roundTripGenerations(centi);
  const replies = star.received_messages.map(templateFields);
  const windows = star.messages_sent
    .filter((letter) => publicFate(letter, year) === "in_flight")
    .map((letter) => letter.generation + roundTrip)
    .filter((generation) => generation > now.generation);
  return {
    index,
    name: star.name,
    distance: round(star.distance, 1),
    spectral_type: star.spectral_type,
    ra: star.ra,
    dec: star.dec,
    knowledge: int(star.knowledge),
    ...fields("description", star.knowledge > 0 ? describe(star, year) : ""),
    round_trip_generations: roundTrip,
    observed_year: observedYear(star, year),
    observations: star.observations.map((entry) => ({ ...entry })),
    messages_sent: star.messages_sent.map((letter) => ({
      text: letter.text,
      generation: letter.generation,
      arrival_gen: letter.arrival_gen,
      expected_reply_year: letter.expected_reply_year,
      // Of an unstudied star even a past date would say that somebody lived there, and died.
      explanation_year: star.knowledge >= WATCHED_FROM ? publicExplanationYear(letter, year) : null,
      fate: publicFate(letter, year),
      // By then a fleet launched on reading it has landed, whoever is there.
      all_clear_year: yearOfGeneration(letter.generation) + allClearYears(centi),
    })),
    responses: star.received_messages.map(english),
    // Only when every answer has a reference, or the two lists would not match.
    ...(replies.length > 0 && replies.every((reply) => reply.template_id) ? { response_refs: replies } : {}),
    next_reply_window_gen: (star.is_wow_source && !now.wowSettled) || windows.length === 0 ? null : Math.min(...windows),
    contacted: star.received_messages.length > 0,
    is_seeded: star.is_seeded,
  };
}
