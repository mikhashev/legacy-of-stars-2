/**
 * What the public makes of the search. It wants news: every generation without any costs support,
 * more with each in a row; enthusiasm wears off by itself; a talk helps, and less each time.
 */
import { effectiveSkill } from "./director";
import { ONE_AP, atMost100, director, emit, noActionPoints, noteAction, type Game } from "./game";
import { int, round } from "./python";
import { join, text } from "./textkeys";
import { yearOfGeneration } from "./time";

/** In full until the first of these generations, gone from the second: the integration crisis takes over. */
const FADES = [20, 30] as const;
const QUIET_LOSS = 3;
const QUIET_LOSS_MAX = 9;
/** The share of what stands above 50 that goes each generation. */
const FADE_SHARE = 0.2;
/** Each talk in a row brings this share of the one before. */
const REPEAT_SHARE = 0.5;
const REPEATS_COUNTED = 3;
/** A promise of discoveries: what it adds to a talk, how many and by when, and the price of breaking it. */
const PLEDGE = { gain: 15, news: 2, generations: 2, loss: 25 };

/** How hard these rules press in a generation, from 1 to 0. */
export function interestForce(generation: number): number {
  const [full, gone] = FADES;
  if (generation <= full) return 1;
  return generation >= gone ? 0 : (gone - generation) / (gone - full);
}

/** Support lost at the end of `generation`, the n-th in a row without news. */
const quietLoss = (inARow: number, generation: number): number => round(interestForce(generation) * Math.min(QUIET_LOSS_MAX, QUIET_LOSS * inARow));
const fadeLoss = (game: Game, generation: number): number => interestForce(generation) * FADE_SHARE * Math.max(0, game.state.public_support - 50);

/** Something the public can be shown: a study that says more, a change in the sky, an answer, an archive. */
export function noteNews(game: Game): void {
  const { state } = game;
  state.news_this_generation += 1;
  if (state.pledge_due_gen === null) return;
  state.pledge_found += 1;
  if (state.pledge_found === PLEDGE.news) emit(game, "bonus", text("event.pledge.kept", "The promise to Earth is kept: the discoveries were made in time."));
}

/** The generation before the one just begun is judged: what its silence and a broken promise cost. */
export function judgeGeneration(game: Game): number {
  const { state } = game;
  state.quiet_generations = state.news_this_generation > 0 ? 0 : state.quiet_generations + 1;
  state.news_this_generation = 0;
  if (state.talks_this_generation === 0) state.talks_in_a_row = 0;
  state.talks_this_generation = 0;
  const ended = state.generation - 1;
  const faded = fadeLoss(game, ended);
  let loss = quietLoss(state.quiet_generations, ended);
  if (loss > 0) emit(game, "crisis", text("event.crisis.no_news", `Another generation without a discovery: public support -${loss}%.`, { support: -loss }));
  // Due in generation n: the generations before it were there to keep it.
  if (state.pledge_due_gen !== null && state.generation >= state.pledge_due_gen) {
    state.pledge_due_gen = null;
    if (state.pledge_found < PLEDGE.news) {
      loss += PLEDGE.loss;
      const words = `The discoveries promised to Earth were not made in time: public support -${PLEDGE.loss}%.`;
      emit(game, "crisis", text("event.crisis.pledge_broken", words, { support: -PLEDGE.loss }));
    }
  }
  return loss + faded;
}

/** Points a talk brings under this director. */
function outreachGain(game: Game, pledge: boolean): number {
  const { generation, talks_in_a_row } = game.state;
  let gain = 10 + 20 * effectiveSkill(director(game), "administration");
  if (pledge) gain += PLEDGE.gain;
  const weaker = 1 - REPEAT_SHARE ** Math.min(talks_in_a_row, REPEATS_COUNTED);
  return gain * (1 - interestForce(generation) * weaker);
}
/** As much of it as fits below 100. */
export const supportGain = (game: Game, pledge = false): number => int(Math.min(outreachGain(game, pledge), Math.max(0, 100 - game.state.public_support)));

/** What a promise made now would bring and cost; null while one is open. */
export function pledgeTerms(game: Game): Record<string, number> | null {
  if (game.state.pledge_due_gen !== null) return null;
  return { support_gain: supportGain(game, true), loss: PLEDGE.loss, needed: PLEDGE.news, year: yearOfGeneration(game.state.generation + PLEDGE.generations) };
}

/** What will move public support at the end of this generation. */
export function interestView(game: Game): Record<string, unknown> {
  const { state } = game;
  const due = state.pledge_due_gen;
  return {
    news: state.news_this_generation > 0,
    quiet_generations: state.quiet_generations,
    quiet_loss: quietLoss(state.quiet_generations + 1, state.generation),
    fade_loss: round(fadeLoss(game, state.generation), 1),
    talks_in_a_row: state.talks_in_a_row,
    pledge: due === null ? null : { year: yearOfGeneration(due), found: state.pledge_found, needed: PLEDGE.news },
  };
}

/** A talk with the public, with or without a promise of discoveries. */
export function publicOutreach(game: Game, pledge: boolean): void {
  const { state } = game;
  if (pledge && state.pledge_due_gen !== null) {
    game.message = text("message.outreach.pledge_open", "Discoveries are already promised; the time of that promise must run out first.");
    return;
  }
  if (state.action_points < 1) {
    game.message = noActionPoints();
    return;
  }
  state.action_points -= 1;
  noteAction(game, "public_outreach", text("log.public_outreach", "Ran a public outreach campaign"), ONE_AP);

  const gain = outreachGain(game, pledge);
  state.talks_this_generation += 1;
  state.talks_in_a_row += 1;
  state.public_support = atMost100(state.public_support + gain);
  const points = int(gain);
  if (effectiveSkill(director(game), "administration") > 0.7) {
    state.funding = atMost100(state.funding + 5);
    game.message = text("message.outreach.funded", `Successful public outreach campaign! Public support increased by ${points} points. Funding also increased.`, { points });
  } else {
    game.message = text("message.outreach.done", `Public outreach campaign completed. Public support increased by ${points} points.`, { points });
  }
  if (!pledge) return;
  state.pledge_due_gen = state.generation + PLEDGE.generations;
  state.pledge_found = 0;
  const year = yearOfGeneration(state.pledge_due_gen);
  game.message = join([game.message, text("message.outreach.pledged", `Promised: ${PLEDGE.news} discoveries before ${year}.`, { count: PLEDGE.news, year })]);
}
