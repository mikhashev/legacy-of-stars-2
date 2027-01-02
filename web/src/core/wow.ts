/**
 * The burst of 15 August 1977 and our answer to it. Its source, as best anyone can place it, is
 * 1,800 light-years away, so what comes back comes in Generation 145: words, a weapon made of
 * words, or nothing.
 */
import { announceEvidence, atMost100, emit, unlockAchievement, type Game } from "./game";
import { sufferInformationAttack } from "./launches";
import { stateIn } from "./observed";
import { first, length, round, strip } from "./python";
import { PyRandom } from "./random";
import { Saved } from "./saved";
import { observe } from "./sky";
import { clearCivilization, newStar, rollCivilization, rollProfile, stateOfFields, type Star } from "./star";
import { english, ref, text, type Words } from "./textkeys";
import { START_YEAR, centiLightYears, oneWayGenerations, roundTripGenerations, yearOfGeneration } from "./time";
import { HORIZON_YEARS, rollTimeline } from "./timeline";
import { WORLDS } from "./worlds";

/** Earth's answer where the player wrote none. */
export const STANDARD_REPLY = text(
  "wow.standard_reply",
  "Greetings from Earth. We are humanity, a civilization of 4 billion individuals on the " +
    "third planet of a yellow star. We seek knowledge and friendship among the stars. This " +
    "message was sent in response to your signal of August 15, 1977. We await your reply with hope.",
);

/** The Chi Sagittarii region; of Sun-like stars there this one is named most often, and its distance is disputed. */
const SOURCE = { name: "Wow! source (Chi Sagittarii)", distance: 1800, spectral_type: "G2V? (candidate 2MASS 19281982-2640123)", ra: 292.08, dec: -26.67 };
const CENTI = centiLightYears(SOURCE.distance);
/** Our answer leaves in Generation 1. */
export const WOW_ARRIVAL_GENERATION = 1 + oneWayGenerations(CENTI);
export const WOW_RESPONSE_GENERATION = 1 + roundTripGenerations(CENTI);

export interface Wow {
  decided: boolean;
  wow_replied: boolean;
  wow_reply_message: Words;
  /** The share of an attack's damage that silence averts. */
  attack_damage_reduction: number;
  /** Null until the answer could be here. */
  outcome: string | null;
  /** The source, once it is a star of the game. */
  wow_source_name: string | null;
}
export const noWow = (): Wow => ({ decided: false, wow_replied: false, wow_reply_message: "", attack_damage_reduction: 0, outcome: null, wow_source_name: null });

export function replyToWow(game: Game, letter: string): void {
  const { wow, state } = game;
  wow.decided = wow.wow_replied = true;
  wow.wow_reply_message = strip(letter) || STANDARD_REPLY;
  wow.wow_source_name = source(game).name;
  state.research_points += 100;
  state.public_support = atMost100(state.public_support + 10);
}

export function staySilent(game: Game): void {
  game.wow.decided = true;
  game.wow.wow_replied = false;
  game.wow.attack_damage_reduction = 0.15;
  unlockAchievement(game, "Silent Wisdom");
}

const SENT_IN = START_YEAR - SOURCE.distance;
const EMISSION_ATTEMPTS = 64;

/** Somebody with a radio was alive there when the burst left. */
function couldSend(star: Star): boolean {
  const { alive, stage } = stateIn(star, SENT_IN);
  return alive && stage !== null && stage !== "PRE_RADIO";
}

/**
 * The source as a star of the game. Half the time nobody lives there and the burst was natural;
 * otherwise its people are rolled as any others, on the one condition that they could have sent it.
 */
function source(game: Game): Star {
  const known = game.stars.get(SOURCE.name);
  if (known) {
    known.is_wow_source = true;
    return known;
  }
  const { stream, civ_seed_base: base } = game;
  const world = WORLDS[game.world];
  const star = newStar(SOURCE, stream, base, world);
  star.has_civilization = stream.chance(0.5);
  if (star.has_civilization) {
    rollCivilization(star, stream, base, world);
    const salt = `wow_emission:${base}`;
    for (let attempt = 1; attempt <= EMISSION_ATTEMPTS && !couldSend(star); attempt += 1) rollProfile(star, new PyRandom(`${salt}:${attempt}`), base, world);
    if (!couldSend(star)) writeSender(star, `${salt}:fallback`);
  } else clearCivilization(star);
  star.is_wow_source = true;
  game.stars.set(star.name, star);
  observe(game, star);
  return star;
}

/** When no roll gave one: a young radio civilization that was there, and whose future is as open as any. */
function writeSender(star: Star, salt: string): void {
  const origin = SENT_IN - 100;
  clearCivilization(star);
  Object.assign(star, {
    has_civilization: true,
    civilization_age: START_YEAR - origin,
    civilization_stage: "EARLY_RADIO",
    civilization_type: "biological_pure",
    civilization_attitude: 0.5,
    true_strategy: "LB",
  } satisfies Partial<Star>);
  star.timeline = rollTimeline(new PyRandom(salt), origin, stateOfFields(star), START_YEAR + HORIZON_YEARS, SENT_IN + 1);
}

/** Where our answer of 1977 is going, and the two dates that follow from the distance alone; null once it is known, or was never sent. */
export function replyDates({ wow_replied, outcome, wow_source_name }: Wow): { source: string | null; arrival_year: number | null; expected_reply_year: number | null } {
  if (!wow_replied || outcome !== null || wow_source_name === null) return { source: null, arrival_year: null, expected_reply_year: null };
  return { source: wow_source_name, arrival_year: yearOfGeneration(WOW_ARRIVAL_GENERATION), expected_reply_year: yearOfGeneration(WOW_RESPONSE_GENERATION) };
}

// ---------------------------------------------------------------------------------- Generation 145

const LINE = "=".repeat(70);

export function answerWow(game: Game): void {
  const { wow } = game;
  if (!wow.wow_replied || wow.outcome !== null || game.state.generation !== WOW_RESPONSE_GENERATION) return;
  const star = source(game);
  wow.wow_source_name = star.name;
  // As they are when our answer arrives: eighteen centuries change a listener, or end them.
  const { alive, strategy } = stateIn(star, START_YEAR + round(star.distance));
  if (star.has_civilization && alive && (strategy === "LB" || strategy === "LR")) friendly(game, star);
  else if (star.has_civilization && alive && (strategy === "LA" || strategy === "LBA")) hostile(game, star);
  else silence(game);
}

function silence(game: Game): void {
  game.wow.outcome = "silence";
  const words = `
${LINE}
⭐ GENERATION ${WOW_RESPONSE_GENERATION} - THE WOW! SIGNAL ⭐
${LINE}

It has been 3,600 years since humanity sent the reply.
144 generations have passed since August 15, 1977.

The response window has arrived.

...

Silence.

No reply. No attack. Nothing.

Perhaps they were listening but chose not to answer.
Perhaps the signal was natural after all.
Perhaps they witnessed our rise and chose distance.
Perhaps they are extinct.

The galaxy keeps its secrets.

Achievement Unlocked: "The Long Wait"
${LINE}
`;
  emit(game, "wow", text("event.wow.silence", words));
  unlockAchievement(game, "The Long Wait");
}

function friendly(game: Game, star: Star): void {
  const { wow, state } = game;
  wow.outcome = "friendly";
  const sent = english(wow.wow_reply_message);
  const excerpt = length(sent) > 100 ? `${first(sent, 100)}...` : sent;
  const system = star.name;
  const reply = game.writer.compose({ kind: "wow_reply", context: { system, original_excerpt: excerpt } });
  state.public_support = 100;
  state.knowledge_base = atMost100(state.knowledge_base + 50);
  const words = `
${LINE}
⭐⭐⭐ GENERATION ${WOW_RESPONSE_GENERATION} - FIRST CONTACT ⭐⭐⭐
${LINE}

3,600 years after we replied to the WOW! Signal...
144 generations of human history...

In 1977, Earth sent: "${excerpt}"

Today, we received this response from ${system}:

"${reply}"

Humanity's patience across the centuries has been rewarded.
Our ancestors' bold decision in 1977 has borne fruit.

Public Support: 100%
Knowledge: +50%

Achievement Unlocked: "The WOW! Response" (ULTRA RARE)
${LINE}
`;
  emit(game, "wow", text("event.wow.friendly", words, { excerpt, standard: ref(wow.wow_reply_message) !== null, system, reply }));
  unlockAchievement(game, "The WOW! Response");
}

function hostile(game: Game, star: Star): void {
  const { state } = game;
  game.wow.outcome = "hostile";
  const system = star.name;
  const words = `
${LINE}
⚠️⚠️⚠️ GENERATION ${WOW_RESPONSE_GENERATION} - THE ANSWER FROM THE WOW! SOURCE ⚠️⚠️⚠️
${LINE}

August 15, 1977: We replied to the WOW! Signal.
72 generations for our message to reach ${system}.
72 generations for their answer to reach us.

Their answer was not words.

It is a transmission built to be understood, and to do damage in the
understanding: designs that fail in ways we cannot predict, arguments that
corrode, a promise shaped exactly like the one we wanted to hear.

Their weapons, if they exist, are another matter. At a tenth of light speed
they would need eighteen thousand years to cross the same distance. Nobody
alive today, and nobody alive for seven hundred generations, will see them.

But someone will have to be ready.

This is the price of breaking the Great Silence.
This is the lesson of the Dark Forest.

Achievement Unlocked: "The WOW! Reckoning"
${LINE}
`;
  emit(game, "wow", text("event.wow.hostile", words, { system }));
  unlockAchievement(game, "The WOW! Reckoning");
  star.has_detected_earth = true; // no second weapon from there, whatever we send
  sufferInformationAttack(game, system);
  if (state.game_over) return;
  state.public_support = Math.max(0, state.public_support - 20);
  state.funding = Math.max(0, state.funding - 10);
  announceEvidence(game, "dark_forest_evidence", 2, text("fermi.reason.wow_weapon", `the WOW! source answered with a weapon (${system})`, { system }));
}

// ---------------------------------------------------------------------------------- the save

export const writeWow = (wow: Wow): Record<string, unknown> => ({ ...wow, wow_reply_message: english(wow.wow_reply_message) });

/** After the stars are read. A game older than the source as a star gets it now, if the answer is still to come. */
export function readWow(game: Game, data: unknown, where = "wow"): Wow {
  const saved = new Saved(data, where);
  const sent = saved.text("wow_reply_message", "");
  const name = saved.ifAny("wow_source_name", saved.text) ?? SOURCE.name;
  const wow: Wow = {
    decided: saved.flag("decided"),
    wow_replied: saved.flag("wow_replied"),
    // A save holds the words alone.
    wow_reply_message: sent === STANDARD_REPLY.english ? STANDARD_REPLY : sent,
    attack_damage_reduction: saved.float("attack_damage_reduction", 0),
    outcome: saved.orNull("outcome", saved.text),
    wow_source_name: game.stars.has(name) ? name : null,
  };
  if (wow.wow_replied && wow.outcome === null && wow.wow_source_name === null) wow.wow_source_name = source(game).name;
  return wow;
}
