/**
 * Talking to the stars. A message is read by whoever is there when it arrives, which Earth cannot
 * know; so what the player is told on sending is one sentence, whoever they are, unless today's
 * light already shows that nobody can answer.
 */
import { launchOnReading, revealLaunches } from "./launches";
import { ONE_AP, announceEvidence, atMost100, director, emit, noActionPoints, noteAction, starNotFound, techLevel, yearNow, type Game } from "./game";
import { effectiveSkill } from "./director";
import { noteNews } from "./interest";
import type { Letter } from "./letters";
import { formatYear, observed, observedYear, recordObservation, stateIn } from "./observed";
import { first, fixed, int, length, round, strip } from "./python";
import { habitability, newStar, setDecidingTimeline, type Star } from "./star";
import { WATCHED_FROM } from "./starView";
import { takeNearest, unlistedStar } from "./sky";
import { join, templateFields, text, type Text, type Words } from "./textkeys";
import { centiLightYears, launchSeenYears, oneWayGenerations, roundTripGenerations, yearOfGeneration } from "./time";
import { STAGES, type CivState } from "./timeline";
import { WOW_RESPONSE_GENERATION } from "./wow";
import { WORLDS } from "./worlds";

/** At most `count` characters of a letter, the cut marked. */
export const excerpt = (letter: string, count: number, kept = count): string => (length(letter) > count ? `${first(letter, kept)}...` : letter);

/** Somebody is there who can be addressed with what we know. */
const canAnswer = (game: Game, { alive, stage }: CivState): boolean =>
  alive && stage !== null && stage !== "PRE_RADIO" && (stage !== "POST_BIOLOGICAL" || game.flags.can_contact_post_biological);

/** What every star gets that today's light has not ruled out: it must never say which way it will go. */
function awaitReply(system: string, answerGen: number): Text {
  const year = yearOfGeneration(answerGen);
  const words = `Message sent to ${system}. If anyone answers, the reply arrives around Generation ${answerGen} (year ${year}).`;
  return text("message.send.sent", words, { system, generation: answerGen, year });
}

/** The answer in the words of whoever read the letter. */
function composeReply(game: Game, star: Star, strategy: string, letter: string, them: CivState): Words {
  const said = strip(letter).replaceAll("\n", " ");
  const context = {
    system: star.name,
    earth_excerpt: excerpt(said, 80, 77) || "...",
    tech_tier: techLevel(game) - 1,
    stage: them.stage!.toLowerCase().replaceAll("_", " ").replace(/\b[a-z]/g, (letter) => letter.toUpperCase()),
    year: yearNow(game),
    distance: fixed(star.distance, 1),
    director: director(game).name,
  };
  return game.writer.compose({ kind: "reply", intent: strategy, voice: them.civ_type, context });
}

/** Whether a friendly or cautious reader answers, by how well the letter was written. */
function answers(game: Game, them: CivState): boolean {
  const quality = game.state.message_quality * (0.5 + effectiveSkill(director(game), "diplomacy"));
  const bonus = game.flags.has_laser_sails ? 0.1 : 0;
  const chance =
    them.strategy === "LR" ? Math.min(0.85, 0.3 + quality * 0.2 + 0.1 * STAGES.indexOf(them.stage!) + bonus) : Math.min(0.95, 0.7 + quality * 0.2 + bonus);
  return game.stream.chance(chance);
}

/** A bait is sent before the fleet only by those who hide what they are. */
const BAIT_FROM = 0.6;

export function sendMessage(game: Game, system: string, letter: string): void {
  const { state, stats } = game;
  if (state.action_points < 1) {
    game.message = noActionPoints();
    return;
  }
  const star = game.stars.get(system);
  if (!star) {
    game.message = starNotFound(system);
    return;
  }
  const year = yearNow(game);
  const seen = observed(star, year);
  const watched = star.knowledge >= WATCHED_FROM;
  // The refusal is free, so it says only what a studied star already shows.
  if (watched && seen.alive && seen.stage === "POST_BIOLOGICAL" && !game.flags.can_contact_post_biological) {
    const words = `${system}: the structured signals from this system follow no protocol we can address. Research Post-Biological Transition to attempt contact.`;
    game.message = text("message.send.post_biological", words, { system });
    return;
  }

  const lightYears = round(star.distance);
  const centi = centiLightYears(star.distance);
  const them = stateIn(star, year + lightYears);
  const entry: Letter = {
    text: letter,
    generation: state.generation,
    arrival_gen: state.generation + oneWayGenerations(centi),
    expected_reply_year: year + 2 * lightYears,
    explanation_year: null,
    fate: "in_flight",
  };
  star.messages_sent.push(entry);
  stats.messages_sent += 1;
  const settle = (fate: "nobody" | "died_in_flight" | "silent", explanation: number | null = null): void => {
    entry.fate = fate;
    entry.explanation_year = explanation;
    stats[`messages_${fate}`] += 1;
  };
  state.action_points -= 1;
  noteAction(game, "send_message", text("log.send_message", `Sent message to ${system}`, { system }), ONE_AP);

  if (star.is_wow_source && game.wow.outcome === null) {
    const generation = WOW_RESPONSE_GENERATION;
    const words = `Message sent toward ${system} (1,800 LY). It arrives in 72 generations; any answer comes with the response window in Generation ${generation}.`;
    game.message = text("message.send.sent_wow", words, { system, generation });
    return;
  }

  const answerGen = state.generation + roundTripGenerations(centi);
  game.message = awaitReply(system, answerGen);

  if (!canAnswer(game, them)) {
    if (watched && !canAnswer(game, seen)) {
      settle("nobody", year);
      game.message =
        star.has_civilization && star.is_extinct
          ? text("message.send.sent_extinct", `Message sent to ${system}. No response detected.`, { system })
          : text("message.send.sent_nobody", `Message sent to ${system}, but no response capability detected.`, { system });
    } else if (!them.alive && them.died_year !== null) settle("died_in_flight", them.died_year + lightYears);
    else settle("silent");
    return;
  }

  const { strategy } = them;
  const hostile = strategy === "LA" || strategy === "LBA";
  const reply = (): void => void star.pending_responses.push([composeReply(game, star, strategy!, letter, them), answerGen]);
  if (hostile && star.has_detected_earth)
    settle("silent"); // its fleet is on its way already
  else if (strategy === "LBA" && them.deception > BAIT_FROM) {
    launchOnReading(game, star, answerGen, them.stage, "trap");
    reply();
  } else if (hostile) {
    settle("silent");
    launchOnReading(game, star, answerGen, them.stage, "message");
  } else if ((strategy === "LR" || strategy === "LB") && answers(game, them)) reply();
  else settle("silent");
}

/** Answers whose light is here, and the fleets some of them were hiding. */
export function deliverReplies(game: Game): void {
  for (const star of game.stars.values()) {
    const arrived = star.pending_responses.filter(([, generation]) => generation <= game.state.generation);
    for (const answer of arrived) {
      star.pending_responses.splice(star.pending_responses.indexOf(answer), 1);
      hear(game, star, answer[0]);
    }
  }
  revealLaunches(game);
}

function hear(game: Game, star: Star, reply: Words): void {
  const { state, stats } = game;
  const system = star.name;
  star.received_messages.push(reply);
  const open = star.messages_sent.find((letter) => letter.fate === "in_flight");
  if (open) {
    open.fate = "replied";
    stats.messages_replied += 1;
  }
  noteNews(game);
  let knowledge = 10 * techLevel(game);
  if (director(game).traits.includes("Visionary")) knowledge = int(knowledge * 1.1);
  star.knowledge = atMost100(star.knowledge + knowledge);
  state.knowledge_base = atMost100(state.knowledge_base + 5);
  state.public_support = atMost100(state.public_support + 5);
  stats.responses_received += 1;

  const replies = star.received_messages.length;
  const words = `📨 RESPONSE RECEIVED FROM ${system.toUpperCase()}\n"${reply}"\n\nKnowledge of ${system} +${knowledge}%, public support +5%.`;
  const facts = { system, text: reply, first: replies === 1, knowledge_gain: knowledge, ...templateFields(reply) };
  emit(game, "response_received", text("event.response_received", words, { system, reply, knowledge, support: 5 }), facts);
  // Later answers of the same civilization prove nothing new.
  if (replies === 1) announceEvidence(game, "cooperation_evidence", 2, text("fermi.reason.first_response", `first response from ${system}`, { system }));
  if (replies === 2) announceEvidence(game, "cooperation_evidence", 1, text("fermi.reason.second_response", `second response from ${system}`, { system }));
}

// ---------------------------------------------------------------------------------- a star studied

/** Knowledge at which the star's file has something new to tell. */
const NEWS_LEVELS = [20, 40, 60, 80];

export function focusResearch(game: Game, system: string): void {
  const { state } = game;
  if (state.action_points < 1) {
    game.message = noActionPoints();
    return;
  }
  const star = game.stars.get(system);
  if (!star) {
    game.message = starNotFound(system);
    return;
  }
  state.action_points -= 1;
  noteAction(game, "focus_research", text("log.focus_research", `Focused research on ${system}`, { system }), ONE_AP);

  const science = effectiveSkill(director(game), "science");
  const gain = 10 * science + (game.technologies.get("deep_space_listening")?.researched ? 2 : 0);
  const before = star.knowledge;
  star.knowledge = atMost100(star.knowledge + gain);
  state.research_points += 5 * science;

  const year = observedYear(star, yearNow(game));
  recordObservation(star, yearNow(game));
  const points = int(gain);
  const lines = [
    text("message.focus.done", `Research focused on ${system}. Knowledge increased by ${points} points.`, { system, points }),
    text("message.focus.light", `The light we studied left ${system} in ${formatYear(year)}.`, { system, year }),
  ];
  const crossed = (level: number): boolean => before < level && level <= star.knowledge;
  if (NEWS_LEVELS.some(crossed)) noteNews(game);
  if (crossed(WATCHED_FROM) && star.has_civilization) {
    state.public_support = atMost100(state.public_support + 20);
    state.research_points += 50;
    const words = `*** MAJOR DISCOVERY: Civilization Detected at ${system}! (+20 Support, +50 RP) ***`;
    lines.push(text("message.focus.discovery", words, { system, support: 20, rp: 50 }));
  }
  game.message = join(lines);
}

// ---------------------------------------------------------------------------------- our equals

const MIRROR_TYPES = ["biological_pure", "digital_ascended", "hybrid_integrated"] as const;
const HUMAN_AGE = 100;

/** Equals of ours, at the nearest star in reach where they could live, or at one no catalogue has. */
function findEquals(game: Game): Star {
  const { stream } = game;
  // Whoever has sent us something already is no news.
  let entry = takeNearest(game, (found) => habitability(found.spectral_type ?? null) > 0 && !unlistedStar(game, found).has_detected_earth);
  if (!entry) {
    let n = 1;
    while (game.stars.has(`Technosignature TS-${n}`)) n += 1;
    entry = { name: `Technosignature TS-${n}`, distance: round(stream.uniform(18, 30), 1) };
  }
  const star = newStar(entry, stream, game.civ_seed_base, WORLDS[game.world]);
  star.has_civilization = true;
  star.is_extinct = star.has_swan_song = false;
  star.civilization_age = HUMAN_AGE;
  star.civilization_stage = STAGES[Math.max(1, Math.min(5, techLevel(game)))]!;
  star.civilization_type = stream.choice(MIRROR_TYPES);
  star.deception_level = 0.2;
  star.knowledge = 50;
  game.stars.set(star.name, star);
  game.stats.systems_discovered += 1;
  return star;
}

/** We write to our equals. Whether they are friends is settled here and hidden until light has been there and back. */
export function contactEquals(game: Game): Text {
  const { state } = game;
  const star = findEquals(game);
  const friendly = game.stream.chance(0.5);
  star.true_strategy = friendly ? "LB" : "LA";
  star.civilization_attitude = friendly ? 0.8 : 0.2;
  const year = yearNow(game);
  const centi = centiLightYears(star.distance);
  setDecidingTimeline(star, year - HUMAN_AGE, year + round(star.distance), year + launchSeenYears(2 * centi));
  const answer = game.writer.compose({ kind: "special", intent: friendly ? "mirror_friendly" : "mirror_hostile", context: { system: star.name, year } });
  const generation = state.generation + roundTripGenerations(centi);
  if (friendly) star.pending_responses.push([answer, generation]);
  else launchOnReading(game, star, generation, star.civilization_stage, "message", { attack_type: "mirror_fleet", news: answer });
  // The same words and the same lift either way.
  state.public_support = atMost100(state.public_support + 10);
  const shown = fixed(star.distance, 1);
  const words =
    `A technosignature at ${shown} light-years has been catalogued as ${star.name}. ` +
    `Our message is on its way; their reply, if it comes, arrives around Generation ${generation}. Public support +10%.`;
  return text("message.mirror.sent", words, { system: star.name, distance: Number(shown), generation, support: 10 });
}
